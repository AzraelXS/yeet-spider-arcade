// climb · climber: a spider that sticks to anything. Sticking is a state, not a force:
//   'stick'  no gravity; the body is put back at its riding height above the surface every substep, up = surface normal
//   'air'    thrown by a leap, falling, or (line.taut) hanging and swinging on its safety line
// It borrows YS.Spider's build (in a world that is never stepped) so YS.spiderParts draws it dressed as usual.
(function (YS) {
  const { add, sub, mul, dot, cross, len, norm, lerp, clamp, damp } = YS.math;
  // The fly hunt is measured in centimetres. SIZE is the spider's build scale (1 = the arcade spider, whose body is
  // about 3 units long): 0.44 makes its body 1.3 cm, a bold jumping spider. Its build, gait and reach follow.
  // The game was first tuned for a 10 cm robot spider (scale 3.5 here). L turns that tuning's distances into this
  // spider's, TAU its times and V its speeds, so a smaller spider moves as a small animal does under the same gravity:
  // it leaps as many body lengths, only quicker, the way a real jumper snaps from spot to spot.
  // Gravity is about a sixth of the real thing, as the game has always had it: real leaps are over in a blink.
  const SIZE = 0.44, L = SIZE / 0.5, TAU = Math.sqrt(SIZE / 3.5), V = L / TAU;
  const T = YS.CLIMB = {
    SIZE, L, TAU, V, RIDE: 0.68 * SIZE, SPEED: 10.5, ACCEL: 12 / TAU, GRAV: 154, DT: 1 / 120, MAXV: 315, // cm, cm/s
    LEAP_MIN: 9 * V, LEAP_MAX: 26 * V, CHARGE: 0.9, // leap speed and seconds to full power
    LINE: 240, CATCH: 15, REEL: 5 * V, SWING: 63, // line length, fall below take-off before it catches, climb speed, swing push
    // (CATCH: 15 cm, past the robots' 12 cm pounce reach, so a leap down at a fly lands on it and only a long fall is
    // saved. It was 3 L, from the 10 cm spider's days: 2.6 cm at this size, which stopped leaps short of flies below)
    STRANDS: 34, SILK: 0.05 * L,                    // strands kept (each spider's: then its oldest go), and their thickness
  };
  const STEP = 1.1 * SIZE / T.SPEED; // seconds a foot takes to step: the legs keep pace with the walk
  // rotate v about unit axis a
  const rot = (v, a, t) => { const c = Math.cos(t), s = Math.sin(t); return add(add(mul(v, c), mul(cross(a, v), s)), mul(a, dot(a, v) * (1 - c))); };
  // the rotation carrying direction a to b, as a function on vectors; `axis` is used when they are opposite
  function turn(a, b, axis, part = 1) {
    const x = cross(a, b), s = len(x), c = dot(a, b);
    if (s < 1e-6 && c > 0) return v => v;
    const ax = s > 0.02 || c > 0 ? mul(x, 1 / (s || 1)) : norm(sub(axis, mul(a, dot(axis, a))));
    const t = Math.atan2(s, c) * part;
    return v => rot(v, ax, t);
  }
  const flat = (v, n) => sub(v, mul(n, dot(v, n)));
  // frames {o, x, y, z}: a point or a direction into the frame's own coordinates and back out
  const inF = (F, q) => { const d = sub(q, F.o); return [dot(d, F.x), dot(d, F.y), dot(d, F.z)]; };
  const dirIn = (F, v) => [dot(v, F.x), dot(v, F.y), dot(v, F.z)];
  const dirOut = (F, l) => add(add(mul(F.x, l[0]), mul(F.y, l[1])), mul(F.z, l[2]));
  const outF = (F, l) => add(F.o, dirOut(F, l));
  YS.climbMath = { rot, turn, flat, inF, outF, dirIn, dirOut };

  YS.Climber = function (sdf) {
    const rig = YS.Spider(YS.World(), { walk: false, scale: SIZE }), legs = rig.legs, rest = rig.restLocal;
    const C = { rig, uppies: { w: 0, l: 0, r: 0 }, uppiesWant: { w: 0, l: 0, r: 0 }, state: 'stick', p: [0, 0, 0], v: [0, 0, 0], n: [0, 1, 0], up: [0, 1, 0], f: [0, 0, 1], line: null, strands: [], airT: 0, y0: 0, land: null, hit: 0, squash: 0, full: false, lean: 0, leanWant: 0 }; // lean: the body tipped up (+) or down (radians), easing toward leanWant (driver.js tilt)
    const lens = legs.map(g => [[g.hip, g.knee], [g.knee, g.ankle], [g.ankle, g.foot]].map(([a, b]) => len(sub(rest[a], rest[b]))));
    const feet = legs.map(() => ({ p: [0, 0, 0], n: [0, 1, 0], from: null, t: 1 }));
    let acc = 0, landT = 0;
    // dangling, as drawn: how far over it has tipped (0 level .. 1 head down), which way the line pulls it straight, its slow twirl
    const dang = { w: 0, z: [0, -1, 0], t: 0 };

    const frame = () => { const z = norm(flat(C.f, C.up)), y = C.up; return { o: C.p, x: cross(y, z), y, z }; };
    const toWorld = (F, l) => add(F.o, add(add(mul(F.x, l[0]), mul(F.y, l[1])), mul(F.z, l[2])));
    C.frame = frame;
    C.sdf = sdf; // (the kitchen it climbs on: an instinct's checks, bots.js)
    C.contact = () => add(sdf.onSurface(C.p).p, mul(C.n, 0.05 * SIZE));

    // put the body at riding height above the (rounded) surface
    function settle(p) {
      let e;
      for (let i = 0; i < 5; i++) { e = sdf.smooth(p); const err = e.d - T.RIDE; if (Math.abs(err) < 1e-3) break; p = sub(p, mul(e.n, clamp(err / e.gl, -3.5, 3.5))); }
      e = sdf.smooth(p);
      return { p, n: e.n, off: Math.abs(e.d - T.RIDE) };
    }
    const plant = () => { const F = frame(); legs.forEach((g, l) => { const s2 = sdf.onSurface(toWorld(F, rest[g.foot]), FOOT); feet[l] = { p: s2.p, n: s2.n, from: null, t: 1 }; }); };
    C.place = (p, f = [0, 0, 1]) => {
      const s = settle(p);
      C.p = s.p; C.n = C.up = s.n; C.f = norm(flat(f, s.n)); C.v = [0, 0, 0]; C.state = 'stick'; C.airT = 0; C.land = null; C.hit = C.squash = 0;
      C.line = null; dang.w = 0;
      plant();
    };
    // ---- playing together (together.js): what another page needs to show this spider, and showing one from there ----
    C.snap = () => ({ u: C.uppiesWant, p: C.p, up: C.up, n: C.n, f: C.f, v: C.v, state: C.state, airT: C.airT, squash: C.squash, line: C.line && { pts: C.line.pts, taut: C.line.taut } });
    // carried along by what it stands on (another spider) as that moves from frame F0 to F1: body, heading and feet
    C.carry = (F0, F1) => {
      const P = q => outF(F1, inF(F0, q)), D = v => dirOut(F1, dirIn(F0, v));
      C.p = P(C.p); C.up = norm(D(C.up)); C.n = norm(D(C.n)); C.f = norm(D(C.f)); C.v = D(C.v);
      for (const ft of feet) { ft.p = P(ft.p); ft.n = norm(D(ft.n)); if (ft.from) ft.from = P(ft.from); }
    };
    // where it can be climbed: head and abdomen as two capsules (body frame, full-size units) for sdf.bodies
    C.shapes = (owner, k) => {
      const F = drawFrame(), at = l => outF(F, mul(l, SIZE));
      return [{ type: 'cap', a: at([0, 0.12, -0.3]), b: at([0, 0.12, 0.6]), r: 0.42 * SIZE, k, owner },
        { type: 'cap', a: at([0, 0.05, -1.55]), b: at([0, 0.05, -0.75]), r: 0.48 * SIZE, k, owner }];
    };
    // another player's spider: the body comes from the network, the legs step for themselves here
    C.puppet = (o, dt) => {
      const far = len(sub(o.p, C.p)) > 3 * L;
      if (o.u) C.uppiesWant = o.u;
      C.leanWant = o.lt || 0;
      C.p = o.p; C.up = o.up; C.n = o.n; C.f = norm(flat(o.f, o.up)); C.v = o.v; C.state = o.state; C.airT = o.airT; C.squash = o.squash; C.line = o.line;
      if (far) plant();
      dangle(dt); stepFeet(dt);
    };

    // ---- the safety line: anchor, then any corners it is bent around, then the spider ----
    const fixedLen = () => { const q = C.line.pts; let s = 0; for (let i = 1; i < q.length; i++) s += len(sub(q[i], q[i - 1])); return s; };
    const tail = () => C.line.pts[C.line.pts.length - 1];
    C.lineLen = () => C.line ? fixedLen() + len(sub(C.p, tail())) : 0;
    function wrap() {
      const q = C.line.pts;
      if (q.length > 1 && !sdf.cut(q[q.length - 2], C.p)) q.pop();
      const at = sdf.cut(tail(), C.p);
      if (at && q.length < 10) {
        const s = sdf.solid(at), bend = add(at, mul(s.n, 0.06 * L - s.d));
        if (len(sub(bend, tail())) > 0.1 * L) q.push(bend);
      }
    }
    // glue: start a line here, or (with a line out) fix its end here, leaving a strand to walk on
    C.glue = () => {
      if (C.state === 'air') { if (C.line && !C.line.taut) { C.line.taut = true; C.line.L = C.lineLen(); return 'clamp'; } return null; }
      const at = C.contact();
      if (!C.line) { C.line = { pts: [at], taut: false, L: T.LINE }; return 'anchor'; }
      const q = [...C.line.pts, at];
      C.line = null;
      for (let i = 1; i < q.length; i++) if (len(sub(q[i], q[i - 1])) > 0.4 * L) {
        const s = { type: 'cap', a: q[i - 1], b: q[i], r: T.SILK, id: (C.rnd || Math.random)().toString(36).slice(2, 10), web: C.web === undefined ? YS.look.current.web : C.web, mine: true, maker: C };
        sdf.strands.push(s); if (C.onWeb) C.onWeb('add', s);
      }
      const mine = sdf.strands.filter(s => s.mine && s.maker === C); // (each spider its own: a robot's don't take away yours)
      while (mine.length > T.STRANDS) unweb(mine.shift()); // the oldest go first
      return 'strand';
    };
    // strands are this spider's (mine: true) or, playing together, someone else's; any of them can be walked on and snipped
    function unweb(s) { const i = sdf.strands.indexOf(s); if (i >= 0) { sdf.strands.splice(i, 1); if (C.onWeb) C.onWeb('remove', s); } }
    C.clearWebs = () => { for (const s of sdf.strands.filter(s => s.mine)) unweb(s); };
    C.unweb = unweb;
    C.cut = () => { const had = !!C.line; C.line = null; return had; };
    // the placed strand closest to the spider, if one is within reach
    C.nearStrand = () => {
      let best = null, bd = T.RIDE + 0.9 * SIZE;
      for (const s of sdf.strands) { const ab = sub(s.b, s.a), t = clamp(dot(sub(C.p, s.a), ab) / dot(ab, ab), 0, 1), d = len(sub(C.p, add(s.a, mul(ab, t)))); if (d < bd) { bd = d; best = s; } }
      return best;
    };
    // snip: the line being trailed, else the nearest strand (anything standing on it drops)
    C.snip = () => {
      if (C.line) { const hung = C.hanging(); C.line = null; if (hung) C.leap(C.v); return 'line'; }
      const s = C.nearStrand(); if (!s) return null;
      unweb(s);
      return 'strand';
    };

    // ---- leaping ----
    C.leapV = (dir, power) => { // dir is tilted off the surface so a leap never digs in
      let d = norm(add(dir, mul(C.n, 0.55)));
      const off = dot(d, C.n); if (off < 0.2) d = norm(add(d, mul(C.n, 0.2 - off)));
      return mul(d, T.LEAP_MIN + (T.LEAP_MAX - T.LEAP_MIN) * power);
    };
    C.leap = v => { C.state = 'air'; C.v = v.slice(); C.airT = 0; C.y0 = C.p[1]; C.f = len(flat(v, C.up)) > 0.5 * V ? norm(flat(v, C.up)) : C.f; landT = 0; C.land = null; };
    const touching = (e, v, t) => e.d < T.RIDE + 0.03 * L && (dot(v, e.n) < 0.5 * V && t > 0.15 * TAU || dot(v, e.n) < -V);
    // where a flight from p at v ends: {pts, end, n, t, kind: 'land' | 'catch' | 'none'}. o.anchor: as if a line were
    // glued there (not the line it has); o.swing: when the line catches, keep going, swinging on it (as air() does, but
    // not reeling, nor bending the line round corners), to where it lands; o.clampAt: the line is clamped (glue, in the
    // air) once the spider is that far from where it is glued, if it hasn't caught by then
    C.predict = (p, v, y0 = p[1], airT = 0, secs = 3.5, o = {}) => {
      const pts = [p], dt = 1 / 60, li = C.line, at = o.anchor || (li && tail()), room = o.anchor ? T.LINE : li ? T.LINE - fixedLen() : 0;
      let held = 0; // the line's length from `at` once it has caught (o.swing)
      for (let t = dt; t < secs; t += dt) {
        v = add(v, [0, -T.GRAV * dt, 0]);
        if (held) {
          const d = sub(p, at), l = len(d) || 1e-6, dir = mul(d, 1 / l), over = l - held;
          if (over > 0) v = sub(v, mul(dir, Math.max(0, 70 / (TAU * TAU) * over + 13 / TAU * dot(v, dir)) * dt));
          v = mul(v, Math.exp(-0.3 * dt));
        }
        p = add(p, mul(v, dt)); pts.push(p);
        const e = sdf.smooth(p);
        if (touching(e, v, airT + t)) return { pts, end: p, n: e.n, t, kind: 'land' };
        if (at && !held && (p[1] < y0 - T.CATCH && v[1] < 0 || len(sub(p, at)) > room || o.clampAt && len(sub(p, at)) >= o.clampAt)) {
          if (!o.swing) return { pts, end: p, n: [0, 1, 0], t, kind: 'catch' };
          held = Math.min(room, len(sub(p, at)));
        }
      }
      return { pts, end: p, n: [0, 1, 0], t: secs, kind: 'none' };
    };

    // ---- one substep. inp: {move: world direction (length 0..1), reel: -1..1, swing: world vector, face: a world
    // direction to face while walking (crab walk: sideways, or backwards, still facing it), else where it walks} ----
    function stick(dt, inp) {
      const want = feel(mul(flat(inp.move, C.n), T.SPEED));
      C.v = lerp(flat(C.v, C.n), want, damp(T.ACCEL, dt));
      const before = C.p, s = settle(add(C.p, mul(C.v, dt)));
      if (s.off > 0.4 * SIZE) { C.leap([0, 0, 0]); return; } // what it stood on is gone
      const q = turn(C.n, s.n, C.f);
      C.full = false;
      if (C.line) {
        const was = C.lineLen(); C.p = s.p;
        if (C.lineLen() > T.LINE && C.lineLen() > was) { C.p = before; C.v = [0, 0, 0]; C.full = true; return; }
      }
      C.p = s.p; C.n = s.n; C.v = q(C.v);
      if (len(inp.move) > 0.05) face(inp.face || C.v, 10, dt);
    }
    // the legs feel silk: walking along a strand (within GRAB of it, and heading its way) that leaves the surface just
    // ahead, the walk bends sideways onto it, as legs a body's length out find the line. Without this only the body's
    // middle counted, and a strand could be stepped onto only dead in line with it, to a few millimetres: 5 mm off,
    // a spider walking at a bridge went over the edge beside it (2026-12-16)
    const GRAB = 2.5, AHEAD = 2, PULL = 8;
    function feel(want) {
      const sp = len(want); if (sp < 1 || !sdf.strands.length) return want;
      const w = mul(want, 1 / sp);
      for (const st of sdf.strands) {
        const ab = sub(st.b, st.a), l = len(ab); if (l < AHEAD + 1) continue;
        const u = mul(ab, 1 / l), t = clamp(dot(sub(C.p, st.a), u), 0, l), q = add(st.a, mul(u, t)), r = sub(q, C.p);
        if (len(r) > GRAB) continue;
        const along = dot(u, w), sgn = Math.sign(along); if (Math.abs(along) < 0.7) continue;
        const ahead = clamp(t + sgn * AHEAD, 0, l); if (Math.abs(ahead - t) < AHEAD - 1e-6) continue; // (off its end: nothing to follow)
        if (sdf.solid(add(st.a, mul(u, ahead))).d < 0.5) continue; // (lying on the surface there: the surface does)
        const side = flat(flat(r, C.n), w); // (how far off its line, across the walk)
        const e = len(side); if (e < 0.05) return want;
        return add(want, mul(side, Math.min(3 * sp, PULL * e) / e)); // (sideways, PULL cm/s a cm off, at most three times the walk)
      }
      return want;
    }
    function face(dir, rate, dt) {
      const d = flat(dir, C.up); if (len(d) < 0.1) return;
      const z = norm(flat(C.f, C.up)), nd = norm(d), a = Math.atan2(dot(cross(z, nd), C.up), dot(z, nd));
      C.f = rot(z, C.up, a * damp(rate, dt));
    }
    C.face = face;
    function air(dt, inp) {
      const li = C.line;
      C.airT += dt;
      C.v[1] -= T.GRAV * dt;
      const w = C.wind && C.wind(C.p); if (w) C.v = add(C.v, mul(w, dt)); // moving air (under the fan): an acceleration
      if (li && !li.taut && (C.p[1] < C.y0 - T.CATCH && C.v[1] < 0 || C.lineLen() >= T.LINE)) { li.taut = true; li.L = Math.min(T.LINE, C.lineLen()); C.caught = true; }
      if (li && li.taut) {
        li.L = clamp(li.L - inp.reel * T.REEL * dt, fixedLen() + 0.3 * L, T.LINE);
        C.v = add(C.v, mul(inp.swing, T.SWING * dt));
        const d = sub(C.p, tail()), l = len(d) || 1e-6, dir = mul(d, 1 / l), over = l - (li.L - fixedLen());
        if (over > 0) { // springy when stretched, never pushes
          const vr = dot(C.v, dir);
          C.v = sub(C.v, mul(dir, Math.max(0, 70 / (TAU * TAU) * over + 13 / TAU * vr) * dt));
        }
        C.v = mul(C.v, Math.exp(-0.3 * dt));
      }
      const sp = len(C.v); if (sp > T.MAXV) C.v = mul(C.v, T.MAXV / sp);
      C.p = add(C.p, mul(C.v, dt));
      const e = sdf.smooth(C.p);
      // reeled up to where the line is glued: grab on (the line's own stretch would hold it just short)
      const home = li && li.taut && inp.reel > 0 && e.d < T.RIDE * 2.5 && len(sub(C.p, tail())) < T.RIDE * 3;
      if (home || touching(e, C.v, C.airT)) {
        const s = settle(C.p);
        C.hit = Math.max(0, -dot(C.v, e.n)); C.squash = Math.min(0.3, C.hit * 0.0017) * SIZE;
        C.p = s.p; C.n = s.n; C.v = mul(flat(C.v, s.n), 0.3); C.state = 'stick'; C.land = null;
        if (li) li.taut = false;
        return;
      }
      if (e.d < T.RIDE) C.p = add(C.p, mul(e.n, (T.RIDE - e.d) * 0.5)); // leaving a corner: slide out of it
    }
    C.hanging = () => C.state === 'air' && !!C.line && C.line.taut;

    C.step = (frameDt, inp) => {
      acc = Math.min(acc + frameDt, 0.1);
      while (acc >= T.DT) { acc -= T.DT; C.state === 'stick' ? stick(T.DT, inp) : air(T.DT, inp); }
      if (C.line) wrap();
      // which way up: the surface; in flight, the surface it will land on (so it lands feet first); on the line, upright
      let want = C.n, rate = 14;
      if (C.state === 'air') {
        landT -= frameDt;
        if (C.hanging()) { C.land = null; want = [0, 1, 0]; rate = 5; }
        else {
          if (landT <= 0 || !C.land) { C.land = C.predict(C.p, C.v, C.y0, C.airT); landT = 0.1; }
          want = C.land.n; rate = 5;
        }
      }
      const q = turn(C.up, want, C.f, damp(rate, frameDt));
      C.up = norm(q(C.up)); C.f = norm(flat(q(C.f), C.up));
      if (C.state === 'air' && !C.hanging()) face(C.v, 4, frameDt);
      C.squash *= Math.exp(-9 * frameDt);
      dangle(frameDt); stepFeet(frameDt);
    };
    // hanging, it tips over to dangle by its spinnerets, head down, as real ones do. Let down close to something, it
    // levels out again to land on its feet (it would poke its face in)
    function dangle(dt) {
      let want = 0;
      if (C.hanging()) {
        const e = sdf.smooth(C.p), d = sub(C.p, tail());
        want = e.n[1] > 0.3 ? clamp((e.d - T.RIDE) / (0.9 * SIZE), 0, 1) : 1;
        if (len(d) > 0.1 * SIZE) dang.z = norm(d);
      }
      dang.w += (want - dang.w) * damp(C.state === 'stick' ? 14 : 7, dt); dang.t += dt;
      if (!want && dang.w < 1e-3) dang.w = dang.t = 0;
    }

    // ---- legs: only for show. Feet stay planted and step when the body leaves them behind ----
    const FOOT = 0.08 * SIZE; // foot ball radius: feet rest this far off the surface
    const SPINNERETS = [0, -0.08, -1.98]; // where the line leaves the body (body frame, full-size units)
    const SPLAY = 1.55; // dangling: how far out from its hip each foot is held (full-size units)
    const grp = l => (l + (l < 4 ? 0 : 1)) % 2;
    function stepFeet(dt) {
      const U = C.uppies, W = C.uppiesWant, k = damp(16, dt); // front legs ease toward where the game wants them
      C.lean += ((C.state === 'stick' ? C.leanWant : 0) - C.lean) * damp(8, dt);
      U.w += ((C.hanging() ? 0 : W.w) - U.w) * damp(11, dt); U.l += (W.l - U.l) * k; U.r += (W.r - U.r) * k;
      const F = C.state === 'stick' ? level() : drawFrame(), B = C.state === 'stick' ? C.v : [0, 0, 0];
      const busy = [0, 1].map(k => feet.some((ft, l) => grp(l) === k && ft.t < 1));
      legs.forEach((g, l) => {
        const ft = feet[l], base = rest[g.foot];
        if (C.state === 'air') { // tucked in flight; held out all round, each waving a little, when dangling
          let loc = [base[0] * 0.8, base[1] * 1.2 + 0.1 * SIZE * Math.sin(C.airT * 9 + l), base[2] * 0.9 - (g.k < 2 ? 0 : 0.15 * SIZE)];
          if (dang.w > 0) {
            const hip = rest[g.hip], wave = Math.sin(dang.t * 1.7 + l * 2.3), out = (SPLAY + 0.06 * wave) * SIZE;
            loc = lerp(loc, [hip[0] + g.dir[0] * out, (0.05 + 0.13 * wave) * SIZE, hip[2] + g.dir[2] * out], dang.w);
          }
          ft.p = lerp(ft.p, toWorld(F, loc), damp(22, dt)); ft.t = 1; ft.from = null; ft.n = C.up;
          if (C.hanging() && sdf.solid(ft.p).d < FOOT) ft.p = sdf.onSurface(ft.p, FOOT).p; // (against a wall, not in it)
          return;
        }
        const goal = sdf.onSurface(toWorld(F, base), FOOT);
        const gap = len(sub(goal.p, ft.p));
        if (ft.t >= 1 && (gap > 1.1 * SIZE || gap > 0.5 * SIZE && !busy[1 - grp(l)])) { ft.from = ft.p; ft.t = 0; busy[grp(l)] = true; }
        if (ft.t < 1) {
          ft.t = Math.min(1, ft.t + dt / STEP);
          const aim = sdf.onSurface(add(goal.p, mul(B, 0.55 * STEP)), FOOT);
          ft.p = add(lerp(ft.from, aim.p, ft.t), mul(C.up, 0.38 * SIZE * Math.sin(Math.PI * ft.t))); ft.n = aim.n;
        }
      });
    }
    // sat on its feet: sunk a little from a landing
    const level = () => { const F = frame(); return { ...F, o: sub(F.o, mul(F.y, C.squash)) }; };
    // the body as drawn (and as other spiders climb on it): dangling, tipped over nose down along the line, its back
    // to whoever is behind it, twirling a little one way and the other
    function drawFrame() {
      const F = level();
      if (dang.w > 0) {
        const tip = turn(F.z, dang.z, F.y, dang.w), z = tip(F.z), a = dang.w * (Math.PI + 0.6 * Math.sin(dang.t * 0.8));
        return { o: F.o, x: rot(tip(F.x), z, a), y: rot(tip(F.y), z, a), z };
      }
      return F;
    }
    // the body as its senses have it (senses.js). Hanging, that is head up, nose toward the last point that holds the
    // line: how it was drawn too, until 2026-12-21, and what the robots' brains learned to hunt with. Turning it over
    // to match the drawing would mean training them again
    function senseFrame() {
      const F = frame();
      if (C.hanging()) {
        const z = norm(sub(tail(), C.p)), back = norm(flat(mul(F.z, -1), z));
        if (len(flat(F.z, z)) > 0.05) return { o: C.p, x: cross(back, z), y: back, z };
      }
      return level();
    }
    C.senseFrame = senseFrame;
    C.drawFrame = drawFrame;
    // the body as drawn, tipped by its lean: sitting back (up) rocks it on the abdomen, so the front rises; leaning
    // forward rocks it on the front legs' hips. Only for show and the eyes: the mouth, the line and what it stands on
    // stay with drawFrame
    const LEAN_ON = [-1.3, 0.3]; // the pivot, z along the body (full-size units): sitting back, leaning forward
    function tipped(F) {
      const a = C.lean; if (Math.abs(a) < 1e-4) return F;
      const c = Math.cos(a), s = Math.sin(a), pz = (a > 0 ? LEAN_ON[0] : LEAN_ON[1]) * SIZE;
      const y = sub(mul(F.y, c), mul(F.z, s)), z = add(mul(F.z, c), mul(F.y, s));
      return { o: sub(add(F.o, mul(F.z, pz)), mul(z, pz)), x: F.x, y, z };
    }
    C.eyeFrame = () => tipped(senseFrame());
    C.mouth = () => { const F = drawFrame(), M = YS.spiderShape.MOUTH; return add(F.o, add(mul(F.z, M[2] * SIZE), mul(F.y, M[1] * SIZE))); };
    // where the line meets the spider, as points after the line's last fixed point: the spinnerets, at the tip of the abdomen
    C.lineEnd = () => [toWorld(drawFrame(), mul(SPINNERETS, SIZE))];
    // 'uppies': the front pair raised and held out, as jumping spiders do before a leap. lift -1 reaches straight
    // ahead, 0 is the classic held-up pose, 1 points at the sky. Body frame, full-size units, the right leg (x mirrored)
    const UP_KEYS = [ // [foot, knee guess, ankle guess] at lift -1, 0, 1
      [[0.8, 0.25, 2.25], [0.85, 0.7, 1.15], [0.85, 0.65, 1.75]],
      [[0.75, 1.2, 1.95], [0.95, 0.7, 0.95], [0.95, 1.15, 1.45]],
      [[0.55, 2.0, 1.0], [0.95, 0.75, 0.75], [0.8, 1.45, 0.85]],
    ];
    function raised(lift) {
      const a = clamp(lift, -1, 1), i = a < 0 ? 0 : 1, t = a < 0 ? a + 1 : a;
      return UP_KEYS[i].map((v, j) => lerp(v, UP_KEYS[i + 1][j], t));
    }
    // joint positions, indexed like a YS.Spider's particles
    C.pose = () => {
      const F = tipped(drawFrame()), R = [];
      for (const i of rig.body) R[i] = toWorld(F, rest[i]);
      legs.forEach((g, l) => {
        const L = lens[l], total = L[0] + L[1] + L[2], hip = R[g.hip];
        let tip = feet[l].p, kneeG = toWorld(F, rest[g.knee]), ankleG = toWorld(F, rest[g.ankle]);
        const uw = g.k === 0 ? C.uppies.w : 0;
        if (uw > 0.002) {
          const [ft, kn, an] = raised(g.side > 0 ? C.uppies.r : C.uppies.l).map(v => toWorld(F, mul([v[0] * g.side, v[1], v[2]], SIZE)));
          tip = lerp(tip, ft, uw); kneeG = lerp(kneeG, kn, uw); ankleG = lerp(ankleG, an, uw);
        }
        const d = sub(tip, hip), dl = len(d);
        if (dl > total * 0.98) tip = add(hip, mul(d, total * 0.98 / dl));
        const j = [hip, kneeG, ankleG, tip];
        for (let it = 0; it < 8; it++) { // FABRIK from the resting bend, so knees stay up
          j[3] = tip; for (let i = 2; i >= 1; i--) j[i] = add(j[i + 1], mul(norm(sub(j[i], j[i + 1])), L[i]));
          j[0] = hip; for (let i = 1; i <= 3; i++) j[i] = add(j[i - 1], mul(norm(sub(j[i], j[i - 1])), L[i - 1]));
        }
        R[g.knee] = j[1]; R[g.ankle] = j[2]; R[g.foot] = j[3];
      });
      const st = rig.st; st.tone = 1; st.walk = C.state === 'stick' && len(C.v) > 0.6 * V; st.air = C.state === 'air' && !C.hanging() ? C.airT : 0;
      return R;
    };
    C.feet = feet;
    return C;
  };
})(globalThis.YS = globalThis.YS || {});
