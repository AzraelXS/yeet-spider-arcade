// YS engine · world: Verlet particles + position-based constraints, box geometry,
// kinematic face colliders, grabbing, fixed-step accumulator and render interpolation.
// Creatures and props are just groups of particles + constraints that register hooks.
(function (YS) {
  const { add, sub, mul, dot, len } = YS.math;

  YS.World = function (opt = {}) {
    const SUB = opt.substeps || 120, DT = 1 / SUB, ITERS = opt.iterations || 10;
    const w = {
      DT, ITERS, gravity: opt.gravity ?? -22, damping: opt.damping ?? 0.99985, maxSpeed: opt.maxSpeed ?? 120,
      bounce: opt.bounce ?? 0.3, maxSubsteps: opt.maxSubsteps || 8,
      P: [], C: [], boxes: [], colliders: [], solvers: [], // solvers: custom per-iteration constraint passes (e.g. YS.Web)
      hooks: { pre: [], mid: [], post: [] }, // pre: before integrate · mid: after integrate, before solve · post: after contacts
      t: 0, acc: 0, snap: null,
      grabbed: -1, gT: null, gT0: null,
    };

    // ---- building ----
    w.addParticle = (p, o = {}) => {
      w.P.push({ p: p.slice(), q: p.slice(), w: o.w ?? 1, w0: o.w ?? 1, r: o.r ?? 0.1, fr: o.fr ?? 0.5, frMul: 1, n: null, vin: [0, 0, 0], impact: 0, owner: o.owner || null });
      return w.P.length - 1;
    };
    w.addConstraint = (a, b, o = {}) => {
      const c = { a, b, L: o.L ?? len(sub(w.P[a].p, w.P[b].p)), k: o.k ?? 1 };
      w.C.push(c); return c;
    };
    w.setBoxes = list => { w.boxes.length = 0; list.forEach(b => w.boxes.push(b)); };
    w.on = (phase, fn) => { w.hooks[phase].push(fn); return fn; };
    w.off = (phase, fn) => { const h = w.hooks[phase], i = h.indexOf(fn); if (i >= 0) h.splice(i, 1); };

    // ---- core solver pieces ----
    function solve(c) {
      const A = w.P[c.a], B = w.P[c.b], ws = A.w + B.w;
      if (!ws || !c.k) return;
      const d = sub(B.p, A.p), l = len(d) || 1e-6, e = (l - c.L) / l * c.k / ws;
      A.p[0] += d[0] * e * A.w; A.p[1] += d[1] * e * A.w; A.p[2] += d[2] * e * A.w;
      B.p[0] -= d[0] * e * B.w; B.p[1] -= d[1] * e * B.w; B.p[2] -= d[2] * e * B.w;
    }
    function collide(pt) {
      for (const b of w.boxes) {
        const r = pt.r, p = pt.p;
        if (p[0] < b.min[0] - r || p[0] > b.max[0] + r || p[1] < b.min[1] - r || p[1] > b.max[1] + r || p[2] < b.min[2] - r || p[2] > b.max[2] + r) continue;
        let best = 1e9, ax = 0, sg = 1;
        for (let a = 0; a < 3; a++) {
          const lo = p[a] - (b.min[a] - r), hi = (b.max[a] + r) - p[a];
          if (lo < best) { best = lo; ax = a; sg = -1; }
          if (hi < best) { best = hi; ax = a; sg = 1; }
        }
        p[ax] += sg * best;
        const n = [0, 0, 0]; n[ax] = sg; pt.n = n;
      }
    }
    // kinematic face box (e.g. a club face) swept through the substep; pushes particles out along its normal
    function sweepCollider(col) {
      const pushed = new Set(), NS = 6;
      for (let s = 1; s <= NS; s++) {
        const cp = col.pose(w.t - DT + DT * s / NS);
        if (!cp) continue;
        const depth = len(cp.v) * DT / NS + 0.45;
        for (let i = 0; i < w.P.length; i++) {
          if (i === w.grabbed) continue;
          const pt = w.P[i], d = sub(pt.p, cp.c);
          const ln = dot(d, cp.n), ll = dot(d, cp.lat), lu = dot(d, cp.up);
          if (Math.abs(ll) < cp.hw + pt.r && Math.abs(lu) < cp.hh + pt.r && ln < cp.ht + pt.r && ln > -(cp.ht + pt.r + depth)) {
            pt.p = add(pt.p, mul(cp.n, cp.ht + pt.r - ln)); pushed.add(i);
          }
        }
      }
      if (!pushed.size) return;
      if (col.onHit) { col.onHit([...pushed], w); return; }
      const cp = col.pose(w.t), target = Math.max(0, dot(cp.v, cp.n)) * (col.smash ?? 1);
      for (const i of pushed) { // default: give touched particles the face's normal speed
        const pt = w.P[i], vp = mul(sub(pt.p, pt.q), 1 / DT), vpn = dot(vp, cp.n);
        pt.q = sub(pt.p, mul(add(vp, mul(cp.n, target - vpn)), DT));
      }
    }

    function substep(k, n) {
      w.t += DT;
      for (const f of w.hooks.pre) f(DT);
      for (let i = 0; i < w.P.length; i++) {
        const pt = w.P[i];
        pt.n = null; pt.impact = 0;
        if (i === w.grabbed) { pt.q = pt.p.slice(); pt.p = add(w.gT0, mul(sub(w.gT, w.gT0), (k + 1) / n)); continue; }
        if (!pt.w) { pt.q = pt.p.slice(); continue; } // pinned / kinematic: never integrated
        const v = mul(sub(pt.p, pt.q), w.damping), sp = len(v), cap = w.maxSpeed * DT;
        if (sp > cap) { v[0] *= cap / sp; v[1] *= cap / sp; v[2] *= cap / sp; }
        pt.vin = v; pt.q = pt.p.slice();
        pt.p = [pt.p[0] + v[0], pt.p[1] + v[1] + w.gravity * DT * DT, pt.p[2] + v[2]];
      }
      for (const f of w.hooks.mid) f(DT);
      for (const col of w.colliders) if (col.active(w.t)) sweepCollider(col);
      for (let it = 0; it < ITERS; it++) {
        for (const c of w.C) solve(c);
        for (const s of w.solvers) s();
        for (let i = 0; i < w.P.length; i++) if (i !== w.grabbed) collide(w.P[i]);
      }
      // contact response: friction, a little bounce, impact speed recorded per particle
      for (let i = 0; i < w.P.length; i++) {
        const pt = w.P[i]; if (!pt.n) continue;
        const d = sub(pt.p, pt.q), dn = dot(d, pt.n), tg = sub(d, mul(pt.n, dn)), fr = pt.fr * pt.frMul;
        pt.p = sub(pt.p, mul(tg, fr));
        const vn = dot(pt.vin, pt.n);
        if (vn < -3 * DT) {
          pt.impact = -vn / DT;
          pt.q = sub(add(pt.p, mul(pt.n, vn * w.bounce)), mul(tg, 1 - fr));
        }
      }
      for (const f of w.hooks.post) f(DT);
    }

    // ---- stepping: fixed substeps, leftover time kept for render interpolation ----
    w.step = frameDt => {
      w.acc += frameDt;
      const n = Math.min(w.maxSubsteps, Math.floor(w.acc / DT));
      w.acc = Math.min(w.acc - n * DT, DT);
      if (!n) return;
      if (w.grabbed >= 0 && !w.gT0) w.gT0 = w.P[w.grabbed].p.slice();
      for (let k = 0; k < n; k++) { if (k === n - 1) w.snap = w.P.map(x => x.p.slice()); substep(k, n); }
      if (w.grabbed >= 0) w.gT0 = w.gT.slice();
    };
    const alpha = () => Math.max(0, Math.min(1, w.acc / DT));
    w.renderPos = () => { const a = alpha(); return w.P.map((pt, i) => w.snap && w.snap[i] ? [0, 1, 2].map(k => w.snap[i][k] + (pt.p[k] - w.snap[i][k]) * a) : pt.p.slice()); };
    w.renderTime = () => w.t - DT + alpha() * DT;
    w.resetInterp = () => { w.snap = null; };

    // ---- grabbing any particle (a finger, chopsticks, a claw...) ----
    w.grab = (i, target) => { w.grabbed = i; w.P[i].w = 0; w.gT = target.slice(); w.gT0 = w.P[i].p.slice(); };
    w.moveGrab = target => { w.gT = target.slice(); };
    w.release = vel => {
      const i = w.grabbed; if (i < 0) return;
      const pt = w.P[i]; pt.w = pt.w0; pt.q = sub(pt.p, mul(vel || [0, 0, 0], DT));
      w.grabbed = -1; w.gT = w.gT0 = null;
    };
    // set every particle in a list to a velocity field v(i, particle)
    w.setVelocity = (idxs, fn) => { for (const i of idxs) { const pt = w.P[i]; pt.q = sub(pt.p, mul(fn(i, pt), DT)); } };
    return w;
  };
})(globalThis.YS = globalThis.YS || {});
