// YS engine · spider: the robot spider as a creature in a YS.World.
// Body = rigid particle cluster; 8 legs x 3 particles; soft "tendon" constraints whose rest lengths
// come from an animated target pose each substep (gait, flail, curled ball). Includes muscle tone,
// stun on hard impacts, self-righting with a kick-flip, wander steering, airtime tracking, and (opt-in) climbing:
// up walls, over crates and back down.
(function (YS) {
  const { v3, add, sub, mul, dot, cross, len, norm } = YS.math;
  const LEG_Z = [0.55, 0.25, -0.03, -0.3], LEG_YAW = [0.85, 0.3, -0.25, -0.8];
  const FLIP_W = 7, FLIP_V = 7, TENDON_K = 0.22;
  const BALL_R = 0.85; // the ball build's forcefield radius (YS.spiderShape.BALL.r draws to it)
  // leg shape (jumping spider: short and stocky): each joint's rest spot as [out along the leg's direction, up] from its hip
  const LEG = { knee: [0.6, 0.45], ankle: [1.15, 0.05], foot: [1.35, -0.6] };
  // vision / obstacle avoidance tuning. Measured: walks ~1.5 u/s, turns ~0.55 rad/s at turn=1 (~0.9 at 1.6 on the spot),
  // feet reach ~1.6 ahead of / ~1.85 beside the body centre, which stands ~0.68 above the ground (re-measure after changing LEG).
  const VIS_RANGE = 7, VIS_HALF = 1.35, VIS_RAYS = 11, BODY_H = 0.68;
  const REACH_FWD = 1.6, REACH_SIDE = 1.85, CORRIDOR = 1.7, AVOID_START = 3.2, AVOID_STOP = 3.8;
  // climbing (opt.climb): the boxes as one distance field whose inside corners are rounded (CLIMB_K), so the body rolls
  // from floor to wall to ceiling; outside corners round themselves, since the body rides off the surface (as in the
  // climb game). Clinging (feet down, awake, within CLING_D of a surface), gravity turns into a pull toward the surface.
  // On level ground the legs walk it as usual. Where the surface under any of it tilts (RIDE_IN / RIDE_OUT: the normal's
  // height), in corners, up walls and over edges, the body rides the field instead: kept at standing height (RIDE_H, a
  // touch under the legs' own, so the feet press on), stood up along the normal (RIDE_TURN per second, at most RIDE_SPIN
  // rad/s), moved by the gait (CLIMB_V x stride x frequency) and turned by it (YAW rad/s), while the legs keep stepping
  // and gripping. It only takes hold with feet down and slower than RIDE_CATCH (a throw flies on past). A launch lets go
  // for UNSTICK seconds, so hops, boops and throws still fly.
  const CLIMB_K = 2.5, CLING_D = 1.6, RIDE_H = 0.6, RIDE_IN = 0.93, RIDE_OUT = 0.97, RIDE_TURN = 12, RIDE_SPIN = 5, CLIMB_V = 3, YAW = 0.6, UNSTICK = 0.3, RIDE_CATCH = 6;
  // a climber that tries to walk or turn on level ground but gets nowhere (in STALL_T seconds, moves under STALL_D and
  // turns under STALL_A rad: legs dangling off a block, wedged in a gap) rides for RESCUE seconds, which works anywhere
  const STALL_T = 1, STALL_D = 0.2, STALL_A = 0.25, RESCUE = 1.5;
  const Y = [0, 1, 0];

  // signed distance from p to a box, and which way is out (as in the climb game's sdf.js)
  function boxDist(b, p) {
    const q = [0, 0, 0], sg = [1, 1, 1];
    let m = -Infinity, ax = 0, o2 = 0;
    for (let a = 0; a < 3; a++) {
      const v = p[a] - (b.min[a] + b.max[a]) / 2;
      sg[a] = v < 0 ? -1 : 1; q[a] = Math.abs(v) - (b.max[a] - b.min[a]) / 2;
      if (q[a] > m) { m = q[a]; ax = a; }
      if (q[a] > 0) o2 += q[a] * q[a];
    }
    if (m <= 0) { const n = [0, 0, 0]; n[ax] = sg[ax]; return { d: m, n }; }
    const l = Math.sqrt(o2);
    return { d: l, n: [0, 1, 2].map(a => Math.max(0, q[a]) * sg[a] / l) };
  }
  // the surface nearest p over the boxes that keep(box) accepts: {d, n}, inside corners rounded by k (smooth minimum)
  YS.boxSurface = function (boxes, p, k, keep) {
    let d = Infinity, g = Y;
    for (const b of boxes) {
      if (keep && !keep(b)) continue;
      const e = boxDist(b, p);
      if (e.d > d + k) continue;
      if (d > e.d + k) { d = e.d; g = e.n; continue; }
      const kk = k * Math.max(0, Math.min(1, 1 - dot(g, e.n) / (len(g) || 1))); // flush surfaces meet without a bump
      if (kk < 1e-4) { if (e.d < d) { d = e.d; g = e.n; } continue; }
      const h = Math.max(0, Math.min(1, 0.5 + 0.5 * (d - e.d) / kk));
      d = d + (e.d - d) * h - kk * h * (1 - h); g = add(g, mul(sub(e.n, g), h));
    }
    return { d, n: len(g) > 1e-4 ? norm(g) : Y };
  };

  // ray (o + t*d, t in [0,range]) vs axis-aligned box slab test; returns hit distance or Infinity
  function rayBox(o, d, range, b) {
    let lo = 0, hi = range;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(d[a]) < 1e-9) { if (o[a] < b.min[a] || o[a] > b.max[a]) return Infinity; continue; }
      let t0 = (b.min[a] - o[a]) / d[a], t1 = (b.max[a] - o[a]) / d[a];
      if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; }
      if (t0 > lo) lo = t0; if (t1 < hi) hi = t1;
      if (lo > hi) return Infinity;
    }
    return lo >= 0 ? lo : Infinity;
  }
  YS.rayBox = rayBox;
  // casts a fan of rays from the spider's eye point into a forward cone; returns per-ray hit distance (or range)
  function visionCone(boxes, o, fwd, right, range, halfAngle, rays, kinds) {
    const out = [];
    for (let i = 0; i < rays; i++) {
      const t = rays === 1 ? 0 : (i / (rays - 1)) * 2 - 1, ang = t * halfAngle;
      const c = Math.cos(ang), s = Math.sin(ang);
      const d = norm(add(mul(fwd, c), mul(right, s)));
      let best = range;
      for (const b of boxes) {
        if (kinds && !kinds.has(b.kind)) continue;
        const hit = rayBox(o, d, range, b);
        if (hit < best) best = hit;
      }
      out.push({ ang, dist: best });
    }
    return out;
  }

  YS.Spider = function (w, opt = {}) {
    // scale: a smaller (or bigger) spider. Its whole build, gait and reach shrink with it; YS.spiderParts draws it to match.
    const SC = opt.scale || 1, sv = (x, y, z) => v3(x * SC, y * SC, z * SC);
    const rest = [], idx = [], legs = [], T = [], C = [];
    const S = { w, legs, T, C, rest, idx, scale: SC };
    const part = (loc, mass_w, r, fr) => { rest.push(loc); const i = w.addParticle(loc, { w: mass_w, r: r * SC, fr, owner: S }); idx.push(i); return i; };
    // build 'ball' (golf): the spider wadded up inside a round forcefield (see S.ball below), drawn by
    // YS.spiderParts({ ball: true }); otherwise the jumping spider's long body (the BACK particle sits inside the abdomen)
    const ballBuild = opt.build === 'ball', bodyFr = ballBuild ? 0.55 : 0.4;
    const B = ballBuild ? [[0, 0.5, 0, 0.35], [0, -0.5, 0, 0.35], [0, 0, 0.55, 0.35], [0, 0, -0.55, 0.35]]
      : [[0, 0.35, 0, 0.25], [0, -0.3, 0, 0.25], [0, 0.02, 0.83, 0.25], [0, 0.04, -1.5, 0.4]];
    const [TOP, BOT, FRONT, BACK] = B.map(([x, y, z, r]) => part(sv(x, y, z), 1, r, bodyFr));
    const hips = [];
    // (the ball's hips are where the wadded-up carapace has them: YS.spiderShape.wadPoint)
    const hipAt = (x, z) => ballBuild && YS.spiderShape ? YS.spiderShape.wadPoint([x, 0, z]) : [x, 0, z];
    for (let l = 0; l < 8; l++) hips.push(part(sv(...hipAt((l < 4 ? 1 : -1) * 0.5, LEG_Z[l % 4])), 1, 0.15, bodyFr));
    const body = idx.slice(); // body particle indices
    const R = i => rest[idx.indexOf(i)];
    for (let l = 0; l < 8; l++) {
      const s = l < 4 ? 1 : -1, k = l % 4, h = R(hips[l]), d = v3(s * Math.cos(LEG_YAW[k]), 0, Math.sin(LEG_YAW[k]));
      const at = ([o, y]) => add(add(h, mul(d, o * SC)), v3(0, y * SC, 0));
      const knee = part(at(LEG.knee), 4, 0.09, 0.5), ankle = part(at(LEG.ankle), 4, 0.09, 0.5), foot = part(at(LEG.foot), 4, 0.08, 0.92);
      legs.push({ hip: hips[l], knee, ankle, foot, side: s, k, dir: d });
    }
    const legParts = idx.filter(i => !body.includes(i));
    // the ball build rolls inside an invisible, perfectly round forcefield (YS.World addBall), so it rolls like a golf
    // ball whatever the wadded-up spider inside looks like
    if (ballBuild) S.ball = w.addBall(idx, { r: BALL_R * SC, fr: bodyFr, roll: 6, drag: 1, rep: BOT }); // roll, drag: tuned on golf's clubs
    const restDist = (a, b) => len(sub(R(a), R(b)));
    for (let i = 0; i < body.length; i++) for (let j = i + 1; j < body.length; j++) C.push(w.addConstraint(body[i], body[j], { L: restDist(body[i], body[j]) }));
    legs.forEach((g, l) => {
      [[g.hip, g.knee], [g.knee, g.ankle], [g.ankle, g.foot]].forEach(([a, b]) => C.push(w.addConstraint(a, b, { L: restDist(a, b) })));
      const nb = hips[l % 4 < 3 ? l + 1 : l - 1];
      [g.knee, g.ankle, g.foot].forEach(a => [g.hip, nb, TOP, BOT].forEach(b => T.push(w.addConstraint(a, b, { L: restDist(a, b), k: TENDON_K }))));
    });

    // ---- poses (local, body-centred). Targets are per particle; tendon lengths follow them ----
    const restLocal = {}; idx.forEach((i, n) => restLocal[i] = rest[n]);
    const tuck = Object.assign({}, restLocal); // curled ball: legs wrap the body (even over, odd under); snug round golf's little wad
    const TW = ballBuild ? [0.72, 0.68] : [0.95, 0.8];
    legs.forEach(g => {
      const segs = [g.knee, g.ankle, g.foot], z0 = restLocal[g.hip][2], dir = g.k % 2 === 0 ? 1 : -1;
      let prev = restLocal[g.hip], th = 0;
      segs.forEach((pi, j) => {
        const L = len(sub(restLocal[pi], restLocal[j ? segs[j - 1] : g.hip])), z = z0 * (1 - 0.14 * (j + 1));
        let pt = prev;
        for (let it = 0; it < 600; it++) { th += 0.01; pt = [g.side * TW[0] * SC * Math.cos(th), dir * TW[1] * SC * Math.sin(th), z]; if (len(sub(pt, prev)) >= L) break; }
        tuck[pi] = pt; prev = pt;
      });
    });
    const tgt = Object.assign({}, restLocal);

    const st = S.st = {
      pose: opt.pose || 'stand',   // 'stand' | 'ball' | 'flail'
      walk: opt.walk ?? true, tone: 1, stun: 0, turn: 0, wander: 0, invT: 0, inverted: false, flips: 0,
      air: 0, maxH: 0, startH: 0, lastYeet: null, best: 0, contacts: 0, bodyContact: false,
      home: opt.home || null, target: null, look: null, fwd: 1, avoidDir: 0, groundY: opt.groundY || 0,       // {x, z, r, soft}: wander steering keeps it inside
      gaitFreq: 1.6, stride: 0.32 * SC, lift: 0.38 * SC,
    };
    S.TOP = TOP; S.BOT = BOT; S.FRONT = FRONT; S.BACK = BACK; S.hips = hips; S.body = body; S.legParts = legParts;
    S.restLocal = restLocal; // the standing pose, body-local (x = right, y = up, z = forward), for poseHook
    S.held = () => w.grabbed >= 0 && idx.includes(w.grabbed);
    S.avoidKinds = opt.avoidKinds ? new Set(opt.avoidKinds) : new Set(['rim', 'crate']);
    // climb: true (every box) or a list of box kinds it walks up, over and down; null: it only walks on the ground
    S.climbKinds = opt.climb ? (opt.climb === true ? 'all' : new Set(opt.climb)) : null;
    const climbs = b => S.climbKinds === 'all' || b.kind === 'floor' || S.climbKinds.has(b.kind);
    st.surf = { d: 0, n: Y }; st.cling = st.riding = false; st.unstick = 0;
    // the surface under the spider ({d: from the body's centre, n: out}), over the boxes it can climb
    // (k: how much inside corners are rounded; 0 for the plain nearest surface)
    S.surface = (p = S.frame().o, k = CLIMB_K * SC) => YS.boxSurface(w.boxes, p, k, climbs);
    // which way is up for the spider: the surface it clings to, else the sky
    S.up = () => st.cling ? st.surf.n : Y;

    // ---- queries (pass render positions R to use interpolated state) ----
    S.frameOf = pp => {
      const o = mul(add(pp[TOP], pp[BOT]), 0.5), z = norm(sub(pp[FRONT], pp[BACK]));
      const x = norm(cross(sub(pp[TOP], pp[BOT]), z)), y = cross(z, x);
      return { o, x, y, z };
    };
    const live = () => { const a = []; for (const i of idx) a[i] = w.P[i].p; return a; };
    S.frame = () => S.frameOf(live());
    S.centroid = pp => { pp = pp || live(); let c = [0, 0, 0]; for (const i of body) c = add(c, pp[i]); return mul(c, 1 / body.length); };
    S.velocity = () => { let v = [0, 0, 0]; for (const i of body) v = add(v, sub(w.P[i].p, w.P[i].q)); return mul(v, 1 / (body.length * w.DT)); };

    // ---- actions ----
    S.place = (pos, yaw = 0, curled = false) => {
      const c = Math.cos(yaw), s = Math.sin(yaw), src = curled ? tuck : restLocal;
      for (const i of idx) {
        const r = src[i], pt = w.P[i];
        pt.p = [pos[0] + r[0] * c + r[2] * s, pos[1] + r[1], pos[2] - r[0] * s + r[2] * c]; pt.q = pt.p.slice(); pt.w = pt.w0;
      }
      if (S.held()) { w.grabbed = -1; w.gT = w.gT0 = null; }
      st.stun = 0; st.tone = 1; st.air = 0; w.resetInterp();
    };
    // launch the whole body: linear velocity V, angular velocity W (rad/s), random leg jiggle
    S.launch = (V, W = [0, 0, 0], jiggle = 0) => {
      if (S.climbKinds) { st.unstick = UNSTICK; st.cling = st.riding = false; }
      const c = S.centroid();
      w.setVelocity(idx, (i, pt) => {
        let v = add(V, cross(W, sub(pt.p, c)));
        if (jiggle && !body.includes(i)) v = add(v, [(Math.random() - .5) * jiggle, (Math.random() - .5) * jiggle, (Math.random() - .5) * jiggle]);
        return v;
      });
    };
    // walk to a point on the ground; onArrive fires once when it gets there. A climbing spider can be sent onto things:
    // y is the spot's height (on top of a box, up a wall), and it walks there over whatever is in the way
    S.goTo = (x, z, onArrive, r = 0.7, y) => { st.target = { x, z, r, onArrive, y }; st.walk = true; };
    // face a point (null to stop); it turns on the spot and stands still once facing it
    S.lookAt = p => { st.look = p ? p.slice() : null; if (!p) { st.walk = false; st.fwd = 1; st.turn = 0; } };
    // where food goes: just in front of the chelicerae, under the face (YS.spiderShape.MOUTH)
    S.mouth = pp => { const f = pp ? S.frameOf(pp) : S.frame(), m = YS.spiderShape ? YS.spiderShape.MOUTH : [0, -0.22, 1.02]; return add(f.o, add(mul(f.z, m[2] * SC), mul(f.y, m[1] * SC))); };
    S.yeet = () => {
      const spin = (Math.random() - 0.5) * 8;
      S.launch([(Math.random() - 0.5) * 6, 16 + Math.random() * 6, (Math.random() - 0.5) * 6], [0, spin, 0]);
    };

    // ---- hooks ----
    function updatePose() {
      if (st.pose === 'ball') { for (const td of T) td.L = len(sub(tuck[td.a], restLocal[td.b])); return; }
      const held = S.held() || st.pose === 'flail' || (st.inverted && st.tone > 0.5);
      const freq = held ? 4.5 : st.gaitFreq, walk = held ? 1 : (st.walk && st.tone > 0.7 ? 1 : 0);
      legs.forEach((g, l) => {
        const grp = (l + (l < 4 ? 0 : 1)) % 2;
        const u = ((w.t * freq + grp * 0.5 + (held ? l * 0.13 : 0)) % 1) * Math.PI * 2;
        let sPos, lift;
        if (u < Math.PI) { sPos = 1 - 2 * u / Math.PI; lift = 0; } else { sPos = -Math.cos(u - Math.PI); lift = Math.sin(u - Math.PI); }
        const f = restLocal[g.foot], tang = v3(f[2], 0, -f[0]);
        const stride = add(mul(v3(0, 0, 1), st.stride * st.fwd), mul(norm(tang), st.stride * st.turn));
        const off = mul(stride, sPos * walk * (held ? 1.6 : 1)), up = (held ? 0.5 * SC : st.lift) * lift * walk;
        tgt[g.foot] = add(add(restLocal[g.foot], off), v3(0, up, 0));
        tgt[g.ankle] = add(add(restLocal[g.ankle], mul(off, 0.8)), v3(0, up * 0.9, 0));
        tgt[g.knee] = add(add(restLocal[g.knee], mul(off, 0.35)), v3(0, up * 0.6, 0));
      });
      if (S.poseHook) S.poseHook(tgt, restLocal); // a game can bend the legs further (emotes: wave, clap, bow...)
      for (const td of T) td.L = len(sub(tgt[td.a], restLocal[td.b]));
    }
    w.on('pre', () => {
      const f = S.frame();
      if (S.climbKinds) {
        st.surf = S.surface(f.o);
        if (st.unstick > 0) st.unstick -= w.DT;
        st.cling = st.pose === 'stand' && !S.held() && st.tone > 0.5 && st.air < 0.25 && !(st.unstick > 0) && st.surf.d < CLING_D * SC;
      }
      st.inverted = dot(f.y, S.up()) < 0.1 && st.air < 0.35;
      updatePose();
    });
    // turn v about the unit axis ax by angle a, around point o
    const rotAbout = (v, o, ax, a) => {
      const r = sub(v, o), c = Math.cos(a), sn = Math.sin(a);
      return add(o, add(add(mul(r, c), mul(cross(ax, r), sn)), mul(ax, dot(ax, r) * (1 - c))));
    };
    // put the body at standing height above the (rounded) surface
    function settle(p) {
      let e;
      for (let k = 0; k < 4; k++) { e = S.surface(p); const err = e.d - RIDE_H * SC; if (Math.abs(err) < 1e-3) break; p = sub(p, mul(e.n, Math.max(-0.3 * SC, Math.min(0.3 * SC, err)))); }
      return { p, n: S.surface(p).n };
    }
    // clinging to a surface (normal n): gravity becomes a pull toward it (on the floor that is just gravity); off level
    // ground the body rides the surface (see RIDE_IN above): its particles are put on the ride's pose each substep, and
    // the legs follow
    let rode = false, rodeT = -1, rail = null, stall = null, rescueT = -1;
    const O3 = [0, 0, 0], bodyLocal = {}, f0 = S.frameOf(restLocal);
    for (const i of body) { const r = sub(restLocal[i], f0.o); bodyLocal[i] = [dot(r, f0.x), dot(r, f0.y), dot(r, f0.z)]; }
    function cling(DT, n) {
      const gg = w.gravity * DT * DT;
      for (const i of idx) {
        const pt = w.P[i]; if (!pt.w || i === w.grabbed) continue;
        pt.p[1] -= gg; pt.p[0] += n[0] * gg; pt.p[1] += n[1] * gg; pt.p[2] += n[2] * gg;
      }
      // ride while the middle is on a slope or either end (nose, abdomen) is over an edge, and until the body is level
      const Q = []; for (const i of body) Q[i] = w.P[i].q;
      const f = S.frameOf(Q), level = Math.min(n[1], S.surface(Q[FRONT], 0).n[1], S.surface(Q[BACK], 0).n[1]);
      const v = S.velocity(), slow = len(v) < RIDE_CATCH * SC;
      st.riding = st.riding ? level < RIDE_OUT || dot(f.y, n) < RIDE_OUT || w.t < rescueT : level < RIDE_IN && st.contacts >= 2 && slow;
      // stuck walking on level ground (legs dangling off a block, wedged in a gap): ride out of it for a moment
      const trying = !st.riding && st.walk && st.tone > 0.7 && (st.fwd > 0.2 || Math.abs(st.turn) > 0.3);
      if (!trying || !stall) stall = { t: w.t, o: f.o, z: f.z };
      else if (w.t - stall.t > STALL_T) {
        if (len(sub(f.o, stall.o)) < STALL_D * SC && dot(f.z, stall.z) > Math.cos(STALL_A)) { rescueT = w.t + RESCUE; st.riding = slow; }
        stall = null;
      }
      if (!st.riding) { rail = null; return; }
      // the ride is its own pose (rail), advanced from itself: the legs can wobble the body about it but not hold it back
      if (!rail) rail = { o: f.o, y: f.y, z: f.z };
      const fz = norm(sub(rail.z, mul(n, dot(rail.z, n))));
      const speed = st.walk && st.tone > 0.7 ? CLIMB_V * st.stride * st.gaitFreq * Math.max(0, st.fwd) : 0;
      const ahead = add(rail.o, mul(fz, speed * DT)), to = settle(ahead), step = sub(to.p, ahead), sl = len(step), cap = 3 * SC * DT;
      const o = sl > cap ? add(ahead, mul(step, cap / sl)) : to.p; // ease onto standing height, don't pop
      // stand up along the surface, and turn as the gait steers
      let { y, z } = rail;
      const c = dot(y, to.n), tilt = c < 0.99999 ? Math.min(Math.acos(Math.min(1, c)) * RIDE_TURN, RIDE_SPIN) * DT : 0;
      if (tilt) { const ax = norm(cross(y, to.n)); y = rotAbout(y, O3, ax, tilt); z = rotAbout(z, O3, ax, tilt); }
      if (st.walk && st.tone > 0.7 && st.turn) { const a = st.turn * YAW * DT; y = rotAbout(y, O3, to.n, a); z = rotAbout(z, O3, to.n, a); }
      y = norm(y); z = norm(sub(z, mul(y, dot(z, y))));
      rail = { o, y, z };
      const x = cross(y, z);
      for (const i of body) { const l = bodyLocal[i]; w.P[i].p = add(o, add(add(mul(x, l[0]), mul(y, l[1])), mul(z, l[2]))); }
      rode = true;
    }
    w.on('mid', DT => {
      const held = S.held(), up = S.up();
      if (st.cling) cling(DT, up); else { st.riding = false; rail = null; }
      // muscles: tendon stiffness follows tone; curled or limp legs grip the ground less
      for (const td of T) td.k = TENDON_K * st.tone;
      const legFr = st.pose === 'ball' ? 0.45 : st.tone < 0.5 ? 0.6 : 1;
      for (const i of legParts) w.P[i].frMul = legFr;
      // self-righting: gentle couple, plus a kick-flip hop when stuck on its back
      if (st.pose === 'stand' && !held && !st.riding && (st.cling || st.air < 0.35 && S.centroid()[1] < 2.2 * SC + st.groundY)) {
        const f = S.frame(), err = sub(up, f.y), g = 6 * st.tone * DT * DT;
        for (let a = 0; a < 3; a++) { w.P[TOP].p[a] += err[a] * g; w.P[BOT].p[a] -= err[a] * g; }
        if (dot(f.y, up) < 0.35 && st.tone > 0.8) st.invT += DT; else st.invT = 0;
        if (st.invT > 0.9) {
          st.invT = 0; st.flips++;
          let ax = cross(f.y, up); ax = len(ax) < 0.2 ? f.z : norm(ax);
          S.launch(mul(up, FLIP_V), mul(ax, FLIP_W));
        }
      } else st.invT = 0;
      // wander steering, turning back toward home when far
      if (st.pose === 'stand' && !held) {
        const f = S.frame(), climbing = !!S.climbKinds;
        // the way to go toward `to` (a world direction), along the surface underfoot. A goal behind a wall or crate it
        // is climbing (into the surface) means up and over
        const along = to => {
          let d = sub(to, mul(up, dot(to, up)));
          const into = -dot(to, up) / (len(to) || 1);
          if (st.cling && up[1] < 0.7 && into > 0.15) d = add(d, mul(norm(sub(Y, mul(up, up[1]))), len(to) * into));
          return d;
        };
        const heading = to => { const d = along(to); return Math.atan2(dot(d, f.x), dot(d, f.z)); };
        // from the body's feet: on the floor, a goal on the floor is level with them
        const feet = sub(f.o, mul(up, BODY_H * SC));
        st.wander += (Math.random() - 0.5) * 0.04; st.wander *= 0.995;
        let want = st.wander;
        if (!st.target && st.look) { // lookAt(): turn on the spot to face a point
          const dx = st.look[0] - f.o[0], dz = st.look[2] - f.o[2], ang = climbing ? heading(sub(st.look, feet)) : Math.atan2(dot([dx, 0, dz], f.x), dot([dx, 0, dz], f.z));
          const turning = Math.abs(ang) > (st.lookTurning ? 0.12 : 0.3);
          st.lookTurning = turning; st.walk = turning; st.fwd = 0; want = turning ? Math.max(-1, Math.min(1, ang * 2.5)) : 0;
        } else if (st.target) { // goTo(): steer by heading error, stop and fire onArrive when close
          const tg = st.target, dx = tg.x - f.o[0], dz = tg.z - f.o[2], to = climbing ? sub([tg.x, tg.y ?? st.groundY, tg.z], feet) : null;
          const dist = climbing ? len(to) : Math.hypot(dx, dz);
          if (dist < (tg.r || 0.7)) { const cb = tg.onArrive; st.target = null; st.walk = false; st.turn = 0; st.fwd = 1; if (cb) cb(); }
          else { const ang = climbing ? heading(to) : Math.atan2(dot([dx, 0, dz], f.x), dot([dx, 0, dz], f.z)); want = ang * 2; st.walk = true; st.fwd = Math.max(0.05, Math.min(1, Math.cos(ang) * 1.3 - 0.1)); } // side-on: turn more on the spot, so it can't orbit the target
        } else if (st.home) {
          const dx = f.o[0] - st.home.x, dz = f.o[2] - st.home.z, dist = Math.hypot(dx, dz);
          if (dist > st.home.r) {
            const toC = climbing ? along(sub([st.home.x, st.groundY, st.home.z], feet)) : norm(v3(-dx, 0, -dz)), side = dot(toC, f.x), ahead = dot(toC, f.z);
            want = (side > 0 ? 1 : -1) * Math.min(1, (dist - st.home.r) / (st.home.soft || 2.5) + (ahead < 0 ? 0.6 : 0));
          }
        }
        // obstacle avoidance: a wide fan of flat rays cast low over the ground (so short crates register and body
        // tilt doesn't aim them at the floor/sky). Only hits inside the leg-wide corridor ahead count as blocking.
        // It brakes as the gap closes, turns on the spot when blocked, and commits to one turn direction until clear
        // so it doesn't dither. Overrides wander/home; yields to an explicit look/target.
        // Only levels with something to avoid (S.avoidKinds, default rims + crates) switch it on; elsewhere the
        // spider steers exactly as it did before it had eyes (games that drive st.fwd themselves stay in charge).
        // A climbing spider only sees what it can't climb, and only while it stands on level ground.
        let urgency = 0, turnLim = 1;
        const avoid = climbing ? new Set([...S.avoidKinds].filter(k => !climbs({ kind: k }))) : S.avoidKinds;
        if (!st.look && !st.target && up[1] > 0.9 && w.boxes.some(b => avoid.has(b.kind))) {
          const fz = norm(v3(f.z[0], 0, f.z[2])), fx = norm(v3(f.x[0], 0, f.x[2]));
          const eye = v3(f.o[0], f.o[1] - (BODY_H - 0.3) * SC, f.o[2]);
          const hits = visionCone(w.boxes, eye, fz, fx, VIS_RANGE * SC, VIS_HALF, VIS_RAYS, avoid)
            .map(h => ({ ang: h.ang, dist: h.dist / SC })); // the tuning is full size: measure in body sizes
          let front = VIS_RANGE, openL = 0, openR = 0, push = 0, nearL = VIS_RANGE, nearR = VIS_RANGE;
          for (const h of hits) {
            const ahead = h.dist * Math.cos(h.ang), lat = h.dist * Math.sin(h.ang);
            if (h.dist < VIS_RANGE && ahead > 0 && Math.abs(lat) < CORRIDOR) front = Math.min(front, ahead);
            if (h.ang < 0) openL += h.dist; else if (h.ang > 0) openR += h.dist;
            if (h.ang < -0.25) nearL = Math.min(nearL, h.dist); else if (h.ang > 0.25) nearR = Math.min(nearR, h.dist);
            if (h.dist < REACH_SIDE + 0.8) push -= Math.sign(lat) * (REACH_SIDE + 0.8 - h.dist); // shy away from things brushing the legs
          }
          // wander/home must not swing the legs into something close on the side it wants to turn toward
          const sideRoom = d => Math.max(0, Math.min(1, (d - REACH_SIDE) / 1.5));
          if (want > 0) want *= sideRoom(nearR); else if (want < 0) want *= sideRoom(nearL);
          const gap = front - REACH_FWD; // clearance left in front of the front feet
          if (!st.avoidDir && gap < AVOID_START) st.avoidDir = openR >= openL ? 1 : -1;
          else if (st.avoidDir && gap > AVOID_STOP) { st.avoidDir = 0; st.wander = 0; }
          if (st.avoidDir) {
            urgency = Math.max(0, Math.min(1, 1 - gap / AVOID_START));
            want = want * (1 - urgency) + st.avoidDir * (0.6 + 0.9 * urgency) * Math.max(urgency, 0.5);
            turnLim = 1.6;
          }
          want += Math.max(-0.8, Math.min(0.8, push * 0.9));
          const fwdWant = Math.max(0, Math.min(1, (gap - 0.4) / (AVOID_START - 0.4)));
          st.fwd += (fwdWant - st.fwd) * (fwdWant < st.fwd ? 0.08 : 0.01); // brake fast, pick up speed gently
        }
        const rate = st.target ? 0.03 : 0.01 + urgency * 0.06;
        st.turn += (Math.max(-turnLim, Math.min(turnLim, want)) - st.turn) * rate;
      }
    });
    w.on('post', DT => {
      if (rode) { rode = false; rodeT = w.t; }
      let contacts = 0, bodyC = false, impact = 0;
      for (const i of idx) { const pt = w.P[i]; if (!pt.n) continue; contacts++; if (body.includes(i)) { bodyC = true; impact = Math.max(impact, pt.impact); } }
      st.contacts = contacts; st.bodyContact = bodyC;
      // (bumps while riding a surface, or just after, aren't falls)
      if (impact > 14 && !S.held() && w.t - rodeT > 0.2) st.stun = Math.min(2.2, 0.4 + (impact - 14) * 0.08);
      if (st.stun > 0) { st.stun -= DT; st.tone = Math.max(0.12, st.tone - DT * 6); } else st.tone = Math.min(1, st.tone + DT * 0.9);
      const cy = S.centroid()[1];
      // (riding a surface, it holds on even with every foot up)
      if (!S.held() && contacts === 0 && !st.riding) { if (st.air === 0) st.startH = cy; st.air += DT; st.maxH = Math.max(st.maxH, cy); }
      else if (st.air > 0) {
        if (st.air > 0.45 && !S.held()) { const h = Math.max(0, st.maxH - 0.9); st.lastYeet = { air: st.air, h, at: w.t }; st.best = Math.max(st.best, h); }
        st.air = 0; st.maxH = 0;
      }
    });
    return S;
  };
})(globalThis.YS = globalThis.YS || {});
