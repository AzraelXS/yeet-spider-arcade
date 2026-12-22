// climb · senses: what one spider can tell about the kitchen, the way a jumping spider can. This is all a robot
// spider's brain gets (bots.js, and later a learned brain); a person's play can be put through it too, to learn from.
//   const s = YS.SpiderSenses(match, driver, { noise })   s.vec: Float32Array(YS.SENSES.size); the rest says the same
//   in plain parts (front, blips, buzz, light, depth, body), for a scripted robot and for showing what it sees.
//
// Eight eyes, as on Phidippus audax, all on the body (which way the body faces, not the camera). The big front pair
// tip up and down as the spider looks (driver.js tilt: it sits back, or leans; its retinas swing too); the rest stay:
//   AME (2, the big front pair): a narrow cone straight ahead, sharp. They see still things too: what each one is
//     (a fly, a golden fly, a spider, a fan blade), exactly where (bearing) and how far, whether it moves or is stuck
//     in silk. Plus how deep the view is straight ahead (their depth sense: how far the surface is along 5 rays).
//   ALE (2, the front corners) and PLE (2, the sides, round to behind): wide motion detectors. Only moving things,
//     an exact bearing (a jumping spider turns to face movement in one go), a rough distance (near / mid / far),
//     and how much it moves; never what it is. A small blind spot straight behind.
//   PME (2, tiny, on top): only light: how bright it is to the left and to the right (the lamp, the window).
// Everything seen needs a clear line of sight (sdf.march): hiding behind the toaster works.
// Also: the hairs on the legs hear the buzz of the nearest fly in the air (as loud, as near, as the game's own buzz
// sound is to a person), and the body knows itself: which way is down, how it moves, where it stands, its line, the
// leap it is holding, where its aim points, how long since it ate, and what each foot touches. The leg hairs feel heat
// too: a foot near a lit ring on the cooker's hob (cooker.js) reads less, and below 0 once it is hot (-1: on the ring).
// Added later (2026-12-16), at the end so the numbers before them keep their places (hunter.js upgrade):
//   silk: the eyes see web strands (the front and corner eyes, a wide view in front): the nearest SILK_N, each
//     where it is nearest (bearing, distance) and which way it runs from there, away from the spider. A bridge across
//     a gap is something it can see, and walk to
//   edge: where the surface it stands on ends (a drop: an edge or a gap), looking along it ahead, ahead to each side
//     and to each side: how near the edge is (0: none within EDGE_RANGE, 1: right at its feet). On a wall or a strand,
//     along that
(function (YS) {
  const { add, sub, mul, dot, len, norm, clamp } = YS.math;
  const { outF } = YS.climbMath, T = YS.CLIMB, KIT = YS.KITCHEN, L = T.L, DEG = Math.PI / 180;
  const S = YS.SENSES = {
    FRONT_CONE: 15 * DEG, FRONT_RANGE: 200, FRONT_N: 3, // the principal eyes: half-angle, cm, things reported
    MOTION_RANGE: 120, MOVE_MIN: 1.5, BLIPS: 2,          // the motion eyes: cm, cm/s that counts as moving, blips each
    NEAR: 10, MID: 40,                                   // rough distance: nearer than NEAR is near, then mid, then far
    PITCH: 80 * DEG,                                     // the motion eyes see this far above and below the body's level
    BUZZ_RANGE: 110, DEPTH_RANGE: 100,
    KINDS: ['fly', 'gold', 'spider', 'fan'],
    // the motion eyes: yaw from..to (degrees; 0 ahead, positive to the right)
    EYES: [{ name: 'ALE-L', from: -70, to: 10 }, { name: 'ALE-R', from: -10, to: 70 }, { name: 'PLE-L', from: -170, to: -55 }, { name: 'PLE-R', from: 55, to: 170 }],
    DEPTH: [[0, 0], [-10, 0], [10, 0], [0, -10], [0, 10]], // the front eyes' depth rays: [yaw, pitch] degrees
    SILK_N: 2, SILK_CONE: 70 * DEG, SILK_RANGE: 80,    // strands seen: how many, half-angle (body frame), cm
    EDGE: [0, -45, 45, -90, 90], EDGE_RANGE: 30, EDGE_STEP: 3, // where the surface ends: yaws (degrees), cm, cm a look
  };

  // ---- the layout of s.vec: groups of named numbers (the brain view labels its inputs with these) ----
  const layout = [], at = {};
  const group = (g, names) => { at[g] = layout.length; for (const n of names) layout.push({ group: g, name: n }); };
  for (let i = 0; i < S.FRONT_N; i++) group('front' + (i + 1), ['seen', ...S.KINDS, 'yaw', 'pitch', 'dist', 'moving', 'stuck']);
  group('depth', S.DEPTH.map(([y, p]) => `depth ${y},${p}`));
  for (const e of S.EYES) for (let i = 0; i < S.BLIPS; i++) group(`${e.name} ${i + 1}`, ['seen', 'sin', 'cos', 'pitch', 'far', 'speed']);
  group('buzz', ['loud', 'sin', 'cos', 'pitch']);
  group('light', ['left', 'right']);
  group('body', ['down x', 'down y', 'down z', 'vel x', 'vel y', 'vel z', 'stick', 'air', 'hanging', 'on silk', 'on fan', 'on spider',
    'line', 'taut', 'line len', 'power', 'aiming', 'aim yaw', 'aim pitch', 'hungry', ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => 'foot ' + i)]);
  for (let i = 0; i < S.SILK_N; i++) group('silk ' + (i + 1), ['seen', 'yaw', 'pitch', 'dist', 'runs x', 'runs y', 'runs z']);
  group('edge', S.EDGE.map(y => `edge ${y}`));
  S.layout = layout; S.size = layout.length; S.at = at;

  const EDGE_DROP = 2; // cm: a spot further than this from any surface is off the edge
  const SILK_FELT = 1.5; // cm: a strand this near the eyes is underfoot, felt rather than seen
  const gauss = rnd => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const bulb = KIT.solids.find(s => s.o && s.o.lamp === 'bulb'), windowLure = KIT.lures.find(l => !l.lamp);
  const mid = b => b.min.map((v, i) => (v + b.max[i]) / 2);
  const WINDOW = windowLure && mid(windowLure.land), BULB = bulb && (bulb.c || mid(bulb));

  // a bounding ball for each solid ({c, r}), made afresh each time (the fan's blades and the switch levers move)
  function boundsOf(solids) {
    return solids.map(s => {
      if (s.type === 'box') { const c = s.min.map((v, i) => (v + s.max[i]) / 2); return { c, r: len(sub(s.max, c)) }; }
      if (s.type === 'cyl' || s.type === 'cup') return { c: add(s.c, [0, s.h / 2, 0]), r: Math.hypot(s.r, s.h / 2) };
      if (s.type === 'cap') return { c: mul(add(s.a, s.b), 0.5), r: len(sub(s.b, s.a)) / 2 + s.r };
      if (s.type === 'rbox') return { c: s.c, r: len(s.h) };
      return { c: s.c, r: s.r };
    });
  }

  // everything there is to see, besides the spider looking: {kind, p, v, speed, stuck}
  function things(match, self) {
    const out = [];
    for (const fl of match.flies.list) {
      if (fl.state !== 'fly' && fl.state !== 'land' && fl.state !== 'stuck') continue;
      const stuck = fl.state === 'stuck', v = fl.state === 'fly' ? fl.v : [0, 0, 0];
      out.push({ kind: fl.gold ? 'gold' : 'fly', p: fl.p, v, speed: stuck ? 6 : len(v), stuck, fly: fl });
    }
    const spider = c => out.push({ kind: 'spider', p: c.p, v: c.v, speed: len(c.v), stuck: false });
    for (const d of match.drivers) if (d !== self) spider(d.sp);
    if (match.crew) for (const o of match.crew.others()) spider(o.c);
    for (const m of match.fan.movers()) out.push({ kind: 'fan', p: m.p, v: m.v, speed: len(m.v), stuck: false });
    return out;
  }

  // opt: {noise: radians of wobble in every bearing, rnd}
  YS.SpiderSenses = function (match, d, opt = {}) {
    const sp = d.sp, sdf = match.sdf, rnd = opt.rnd || Math.random, noise = opt.noise || 0;
    const F = sp.senseFrame(), SH = YS.spiderShape, eye = outF(sp.eyeFrame ? sp.eyeFrame() : F, mul([0, 0.3, SH.FACE_Z], T.SIZE)); // (the face, as the body leans)
    // the big front eyes look along the body tipped up or down as far as it looks (driver.js tilt): sitting back to see
    // a fly on a shelf above, leaning forward to see one below the edge. Everything else is the body's own
    const tilt = d.tilt ? d.tilt() : 0, c = Math.cos(tilt), sn = Math.sin(tilt);
    const G = { x: F.x, y: sub(mul(F.y, c), mul(F.z, sn)), z: add(mul(F.z, c), mul(F.y, sn)) };
    const v = new Float32Array(S.size);
    const localIn = (E, q) => { const r = sub(q, eye); return [dot(r, E.x), dot(r, E.y), dot(r, E.z)]; };
    const bearingIn = (E, q, n = noise) => { const l = localIn(E, q); return { yaw: Math.atan2(-l[0], l[2]) + (n && gauss(rnd) * n), pitch: Math.atan2(l[1], Math.hypot(l[0], l[2])) + (n && gauss(rnd) * n), dist: len(l) }; };
    const bearing = (q, n) => bearingIn(F, q, n), gazeAt = (q, n) => bearingIn(G, q, n);
    const dirIn = (E, yaw, pitch) => add(add(mul(E.z, Math.cos(pitch) * Math.cos(yaw)), mul(E.x, -Math.cos(pitch) * Math.sin(yaw))), mul(E.y, Math.sin(pitch)));
    const dir = (yaw, pitch) => dirIn(G, yaw, pitch);
    // how far the eye sees from a toward b before something solid is in the way: a march along the line, in steps of
    // at least 0.35 cm (an eye just above a worktop looks along it, and finer steps there cost far more than they tell),
    // over only the solids whose bounding balls come near the line. That is exact for what blocks it: a solid whose
    // ball misses the line can't be in the way, and the march never steps into the ones it keeps
    const balls = boundsOf(sdf.solids);
    const march = (a, b) => {
      const D = len(sub(b, a)), u = mul(sub(b, a), 1 / (D || 1)), near = [];
      for (let i = 0; i < balls.length; i++) {
        const B = balls[i], w = sub(B.c, a), t = clamp(dot(w, u), 0, D), off = len(sub(w, mul(u, t)));
        if (off < B.r + 0.5) near.push(sdf.solids[i]);
      }
      if (!near.length) return D;
      let t = 0;
      for (let i = 0; i < 240 && t < D; i++) {
        const p = add(a, mul(u, t)); let e = Infinity;
        for (const s of near) { const d = sdf.eval(s, p).d; if (d < e) e = d; }
        if (e < 0) return t; t += Math.max(0.35, e);
      }
      return D;
    };
    const clear = (q, dist) => march(eye, q) >= dist - 0.4 * L;
    const out = { vec: v, front: [], blips: [], buzz: null, light: { left: 0, right: 0 }, depth: [], eye, frame: F, tilt };

    // ---- the front eyes ----
    const all = things(match, d), front = [];
    for (const t of all) {
      const b = gazeAt(t.p);
      if (b.dist > S.FRONT_RANGE || Math.hypot(b.yaw, b.pitch) > S.FRONT_CONE || !clear(t.p, b.dist)) continue;
      const dist = b.dist * (1 + (noise && 0.1 * gauss(rnd) * noise));
      front.push({ kind: t.kind, yaw: b.yaw, pitch: b.pitch, dist, moving: t.speed > S.MOVE_MIN, stuck: t.stuck, at: add(eye, mul(dir(b.yaw, b.pitch), dist)) });
    }
    front.sort((a, b) => a.dist - b.dist);
    out.front = front.slice(0, S.FRONT_N);
    out.front.forEach((f, i) => {
      const o = at['front' + (i + 1)];
      v[o] = 1; v[o + 1 + S.KINDS.indexOf(f.kind)] = 1;
      v[o + 5] = f.yaw / S.FRONT_CONE; v[o + 6] = f.pitch / S.FRONT_CONE; v[o + 7] = Math.min(f.dist, S.FRONT_RANGE) / 100; v[o + 8] = f.moving ? 1 : 0; v[o + 9] = f.stuck ? 1 : 0;
    });
    S.DEPTH.forEach(([y, p], i) => { const r = march(eye, add(eye, mul(dir(y * DEG, p * DEG), S.DEPTH_RANGE))) / S.DEPTH_RANGE; out.depth.push(r); v[at.depth + i] = r; });
    // where the middle depth ray meets a surface (null: nothing within its range): what the eyes look at (bots.js hop)
    out.spot = out.depth[0] < 1 ? add(eye, mul(dir(0, 0), out.depth[0] * S.DEPTH_RANGE)) : null;

    // ---- the motion eyes: each keeps its most striking moving things (fast and near) ----
    const per = S.EYES.map(() => []);
    for (const t of all) {
      if (t.speed <= S.MOVE_MIN) continue;
      const b = bearing(t.p);
      if (b.dist > S.MOTION_RANGE || Math.abs(b.pitch) > S.PITCH) continue;
      const yd = b.yaw / DEG, eyes = S.EYES.map((e, i) => yd >= e.from && yd <= e.to ? i : -1).filter(i => i >= 0);
      if (!eyes.length || !clear(t.p, b.dist)) continue;
      const far = b.dist < S.NEAR ? 0 : b.dist < S.MID ? 0.5 : 1, strike = t.speed / Math.max(b.dist, 1);
      for (const i of eyes) per[i].push({ eye: S.EYES[i].name, yaw: b.yaw, pitch: b.pitch, far, speed: Math.min(1, t.speed / 40), strike });
    }
    per.forEach((list, e) => {
      list.sort((a, b) => b.strike - a.strike);
      list.slice(0, S.BLIPS).forEach((bl, i) => {
        const o = at[`${S.EYES[e].name} ${i + 1}`];
        v[o] = 1; v[o + 1] = Math.sin(bl.yaw); v[o + 2] = Math.cos(bl.yaw); v[o + 3] = bl.pitch / (Math.PI / 2); v[o + 4] = bl.far; v[o + 5] = bl.speed;
        out.blips.push(bl);
      });
    });

    // ---- the leg hairs: the nearest fly's buzz (as the game's buzz sound: quieter when it has landed) ----
    let best = null, bd = Infinity;
    for (const t of all) if (t.kind === 'fly' || t.kind === 'gold') { const dd = len(sub(t.p, eye)); if (dd < bd) { bd = dd; best = t; } }
    if (best && bd < S.BUZZ_RANGE) {
      const near = 1 - bd / S.BUZZ_RANGE, loud = near * near * (best.fly.state === 'land' ? 0.15 : 1), b = bearing(best.p);
      if (loud > 0.01) {
        out.buzz = { loud, yaw: b.yaw, pitch: b.pitch };
        v[at.buzz] = loud; v[at.buzz + 1] = Math.sin(b.yaw); v[at.buzz + 2] = Math.cos(b.yaw); v[at.buzz + 3] = b.pitch / (Math.PI / 2);
      }
    }

    // ---- the little eyes on top: light, left and right ----
    for (const [q, on] of [[BULB, match.fan.light], [WINDOW, true]]) {
      if (!q || !on) continue;
      const b = bearing(q), k = 1 / (1 + (b.dist / 100) ** 2);
      if (!clear(q, b.dist - 6)) continue; // (to the lamp or window itself, not into it)
      out.light.left += k * (0.5 - 0.5 * Math.sin(b.yaw)); out.light.right += k * (0.5 + 0.5 * Math.sin(b.yaw));
    }
    v[at.light] = out.light.left; v[at.light + 1] = out.light.right;

    // ---- the body ----
    const inB = w => [dot(w, F.x), dot(w, F.y), dot(w, F.z)], down = inB([0, -1, 0]), vel = inB(sp.v), o = at.body;
    const hanging = sp.hanging(), state = hanging ? 'hanging' : sp.state;
    const nearSilk = sp.state === 'stick' && sdf.strands.some(s => sdf.eval(s, sp.p).d < T.RIDE * 1.6);
    const onSpider = sp.state === 'stick' && !!sdf.bodyAt(sp.p, T.RIDE * 1.6);
    const ab = bearing(add(eye, d.fwd()), 0), aimYaw = ab.yaw, aimPitch = ab.pitch; // where the aim points, from the body
    // each foot: how near it is to touching (0..1), less twice the heat it feels (cooker.heat, 0..1): -1..1. (The heat
    // shares the feet's numbers so a learned brain's inputs stay the same size)
    const hob = match.cooker, heats = sp.feet.map(ft => hob ? hob.heat(ft.p) : 0);
    const feet = sp.feet.map((ft, i) => clamp(clamp(1 - sdf.exact(ft.p).d / (0.3 * T.SIZE), 0, 1) - 2 * heats[i], -1, 1));
    const body = [...down, ...vel.map(x => clamp(x / 30, -3, 3)), state === 'stick' ? 1 : 0, state === 'air' ? 1 : 0, hanging ? 1 : 0,
      nearSilk ? 1 : 0, d.riding ? 1 : 0, onSpider ? 1 : 0,
      sp.line ? 1 : 0, sp.line && sp.line.taut ? 1 : 0, sp.lineLen() / T.LINE, d.charge >= 0 ? d.power() : 0, d.charge >= 0 ? 1 : 0,
      aimYaw / Math.PI, aimPitch / (Math.PI / 2), (d.energy != null ? 1 - d.energy : Math.min(1, (d.sinceAte || 0) / 60)), ...feet];
    body.forEach((x, i) => { v[o + i] = x; });

    // ---- silk: the strands in view, nearest first. Each where it comes nearest the eye (in a wide view in front: the
    // front eyes and the corner ones), and which way it runs from there (toward its further end) ----
    const silk = [];
    for (const st of sdf.strands) {
      const ab = sub(st.b, st.a), l2 = dot(ab, ab) || 1, t = clamp(dot(sub(eye, st.a), ab) / l2, 0, 1), q = add(st.a, mul(ab, t));
      const dist = len(sub(q, eye)); if (dist > S.SILK_RANGE) continue;
      const b = bearing(q, 0); if (dist > SILK_FELT && Math.hypot(b.yaw, b.pitch) > S.SILK_CONE) continue; // (one underfoot is felt, wherever it is)
      const far = len(sub(st.a, eye)) > len(sub(st.b, eye)) ? st.a : st.b, runs = norm(sub(far, q));
      silk.push({ q, dist, yaw: b.yaw, pitch: b.pitch, runs: len(sub(far, q)) > 1e-3 ? inB(runs) : [0, 0, 0] });
    }
    silk.sort((a, b) => a.dist - b.dist);
    out.silk = [];
    for (const k of silk) {
      if (out.silk.length >= S.SILK_N) break;
      if (k.dist > SILK_FELT && !clear(k.q, k.dist)) continue;
      const o = at['silk ' + (out.silk.length + 1)];
      v[o] = 1; v[o + 1] = k.yaw / S.SILK_CONE; v[o + 2] = k.pitch / S.SILK_CONE; v[o + 3] = k.dist / S.SILK_RANGE; v[o + 4] = k.runs[0]; v[o + 5] = k.runs[1]; v[o + 6] = k.runs[2];
      out.silk.push(k);
    }

    // ---- edges: along the surface it stands on, how far till there's nothing under its feet. Stepping out, a spot
    // with no surface within EDGE_DROP of it is past the edge (a wall rising, or a corner, isn't one: there is surface) ----
    out.edge = S.EDGE.map(() => 0);
    if (sp.state === 'stick') {
      const n = sp.up, fl = w => { const u = sub(w, mul(n, dot(w, n))), l = len(u); return l > 1e-4 ? mul(u, 1 / l) : null; };
      const ahead = fl(F.z), side = fl(F.x);
      if (ahead && side) S.EDGE.forEach((y, i) => {
        const a = y * DEG, u = add(mul(ahead, Math.cos(a)), mul(side, -Math.sin(a))); // (yaw: + right, as the eyes)
        for (let r = S.EDGE_STEP; r <= S.EDGE_RANGE + 1e-6; r += S.EDGE_STEP) {
          const q = add(sp.p, mul(u, r)); // (the solids first, on their grid: the strands only where they've ended)
          if (sdf.solid(q).d > EDGE_DROP && !sdf.strands.some(st => sdf.eval(st, q).d <= EDGE_DROP)) { out.edge[i] = 1 - (r - S.EDGE_STEP) / S.EDGE_RANGE; break; }
        }
        v[at.edge + i] = out.edge[i];
      });
    }
    out.body = { down, vel, state, onSilk: nearSilk, onFan: d.riding, onSpider, line: sp.line ? (sp.line.taut ? 'taut' : 'out') : null, power: d.charge >= 0 ? d.power() : null, aimYaw, aimPitch, feet, heat: Math.max(0, ...heats) };
    return out;
  };
  YS.SpiderSenses.things = things;
  // s.vec (or a recording's senses: -1..1) back into the plain parts the eye view draws: what a brain was given at
  // some moment, as a picture (the brain view shows a neuron's best moments with it)
  YS.SpiderSenses.decode = v => {
    const out = { front: [], blips: [], buzz: null, light: { left: v[at.light], right: v[at.light + 1] }, depth: S.DEPTH.map((_, i) => v[at.depth + i]) };
    for (let i = 0; i < S.FRONT_N; i++) {
      const o = at['front' + (i + 1)]; if (v[o] < 0.5) continue;
      let k = 0; for (let j = 1; j < S.KINDS.length; j++) if (v[o + 1 + j] > v[o + 1 + k]) k = j;
      out.front.push({ kind: S.KINDS[k], yaw: v[o + 5] * S.FRONT_CONE, pitch: v[o + 6] * S.FRONT_CONE, dist: v[o + 7] * 100, moving: v[o + 8] > 0.5, stuck: v[o + 9] > 0.5 });
    }
    for (const e of S.EYES) for (let i = 0; i < S.BLIPS; i++) {
      const o = at[`${e.name} ${i + 1}`]; if (v[o] < 0.5) continue;
      out.blips.push({ eye: e.name, yaw: Math.atan2(v[o + 1], v[o + 2]), pitch: v[o + 3] * Math.PI / 2, far: v[o + 4], speed: v[o + 5] });
    }
    if (v[at.buzz] > 0) out.buzz = { loud: v[at.buzz], yaw: Math.atan2(v[at.buzz + 1], v[at.buzz + 2]), pitch: v[at.buzz + 3] * Math.PI / 2 };
    out.silk = [];
    for (let i = 0; i < S.SILK_N; i++) {
      const o = at['silk ' + (i + 1)]; if (!(v[o] > 0.5)) continue;
      out.silk.push({ yaw: v[o + 1] * S.SILK_CONE, pitch: v[o + 2] * S.SILK_CONE, dist: v[o + 3] * S.SILK_RANGE, runs: [v[o + 4], v[o + 5], v[o + 6]] });
    }
    out.edge = S.EDGE.map((_, i) => v[at.edge + i] || 0);
    return out;
  };
})(globalThis.YS = globalThis.YS || {});
