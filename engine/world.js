// YS engine · world: Verlet particles + position-based constraints, box geometry,
// kinematic face colliders, grabbing, fixed-step accumulator and render interpolation.
// Creatures and props are just groups of particles + constraints that register hooks.
(function (YS) {
  const { add, sub, mul, dot, cross, len } = YS.math;

  YS.World = function (opt = {}) {
    const SUB = opt.substeps || 120, DT = 1 / SUB, ITERS = opt.iterations || 10;
    const w = {
      DT, ITERS, gravity: opt.gravity ?? -22, damping: opt.damping ?? 0.99985, maxSpeed: opt.maxSpeed ?? 120,
      bounce: opt.bounce ?? 0.3, maxSubsteps: opt.maxSubsteps || 8,
      P: [], C: [], boxes: [], colliders: [], solvers: [], balls: [], // solvers: custom per-iteration constraint passes (e.g. YS.Web)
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
    // a forcefield ball: a group of particles wrapped in one perfectly round, invisible shell (golf's curled-up spider).
    // Its particles stop touching the boxes themselves; the shell (radius r around the group's centre of mass, so it
    // never wobbles) meets them instead, as a sphere, and friction where it touches acts on the whole group as one rigid
    // body: it rolls like a ball however lumpy the thing inside is. While it touches something, roll (speed lost per
    // second) and drag (the fraction of its speed lost per second, like long grass) slow the rolling; bounce: its own
    // bounciness (the world's by default). rep: the particle that reports the shell's contacts (pt.n, pt.impact).
    w.addBall = (idx, o = {}) => {
      const b = { idx: idx.slice(), r: o.r ?? 1, fr: o.fr ?? 0.5, roll: o.roll ?? 0, drag: o.drag ?? 0, bounce: o.bounce ?? w.bounce, rep: o.rep ?? idx[0], contacts: [] };
      for (const i of idx) w.P[i].ghost = true;
      w.balls.push(b); return b;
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

    // ---- forcefield balls ----
    function ballCentre(b) { let c = [0, 0, 0], M = 0; for (const i of b.idx) { const m = 1 / (w.P[i].w0 || 1); c = add(c, mul(w.P[i].p, m)); M += m; } return mul(c, 1 / M); }
    // push the whole group out of every box its shell overlaps (the nearest point of the box, so edges and corners are round too)
    function collideBall(b) {
      let c = ballCentre(b);
      for (const bx of w.boxes) {
        const q = [0, 1, 2].map(a => Math.max(bx.min[a], Math.min(bx.max[a], c[a]))), d = sub(c, q), dist = len(d);
        if (dist >= b.r) continue;
        let n = [0, 0, 0], push;
        if (dist > 1e-6) { n = mul(d, 1 / dist); push = b.r - dist; }
        else { // centre inside the box: out the nearest side
          let best = 1e9, ax = 0, sg = 1;
          for (let a = 0; a < 3; a++) { const lo = c[a] - bx.min[a], hi = bx.max[a] - c[a]; if (lo < best) { best = lo; ax = a; sg = -1; } if (hi < best) { best = hi; ax = a; sg = 1; } }
          n[ax] = sg; push = best + b.r;
        }
        for (const i of b.idx) { const pt = w.P[i]; if (pt.w && i !== w.grabbed) { pt.p[0] += n[0] * push; pt.p[1] += n[1] * push; pt.p[2] += n[2] * push; } }
        c = add(c, mul(n, push));
        const k = b.contacts.find(x => x.box === bx); if (k) k.n = n; else b.contacts.push({ box: bx, n });
      }
    }
    const inv3 = m => {
      const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C || 1e-9;
      return [A / det, (c * h - b * i) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, (c * d - a * f) / det, C / det, (b * g - a * h) / det, (a * e - b * d) / det];
    };
    const mv3 = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
    // friction, bounce and rolling resistance at the shell's contacts, as impulses on the group's rigid motion
    // (velocities here are displacements per substep); each particle keeps its own wiggle on top
    function respondBall(b) {
      const P = w.P, ids = b.idx;
      if (!b.contacts.length || ids.some(i => !P[i].w || i === w.grabbed)) return; // held or pinned: the hand wins
      let M = 0, X = [0, 0, 0], V = [0, 0, 0], vin = [0, 0, 0];
      for (const i of ids) { const pt = P[i], m = 1 / pt.w; M += m; X = add(X, mul(pt.p, m)); V = add(V, mul(sub(pt.p, pt.q), m)); }
      X = mul(X, 1 / M); V = mul(V, 1 / M);
      for (const i of ids) vin = add(vin, mul(P[i].vin, 1 / P[i].w)); vin = mul(vin, 1 / M);
      const I = [0, 0, 0, 0, 0, 0, 0, 0, 0]; let Lm = [0, 0, 0];
      for (const i of ids) {
        const pt = P[i], m = 1 / pt.w, r = sub(pt.p, X), rr = dot(r, r);
        Lm = add(Lm, mul(cross(r, sub(sub(pt.p, pt.q), V)), m));
        for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) I[a * 3 + c] += m * ((a === c ? rr : 0) - r[a] * r[c]);
      }
      const Ii = inv3(I), V0 = V, W0 = mv3(Ii, Lm), c = ballCentre(b);
      let W = W0, impact = 0;
      for (const { n } of b.contacts) {
        const rc = sub(sub(c, mul(n, b.r)), X), vc = add(V, cross(W, rc)), vn = dot(vc, n), vt = sub(vc, mul(n, vn)), inN = dot(vin, n);
        let want = mul(vt, -b.fr);
        if (inN < -3 * DT) { impact = Math.max(impact, -inN / DT); want = add(want, mul(n, -inN * b.bounce - vn)); }
        else if (vn < 0) want = add(want, mul(n, -vn));
        // the impulse J that changes the contact point's velocity by `want`: K J = want, K = 1/M - [rc]x I^-1 [rc]x
        const K = [], ex = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
        for (let a = 0; a < 3; a++) { const col = add(mul(ex[a], 1 / M), cross(mv3(Ii, cross(rc, ex[a])), rc)); K.push(col); }
        const Km = [K[0][0], K[1][0], K[2][0], K[0][1], K[1][1], K[2][1], K[0][2], K[1][2], K[2][2]], J = mv3(inv3(Km), want);
        V = add(V, mul(J, 1 / M)); W = add(W, mv3(Ii, cross(rc, J)));
      }
      if (b.roll || b.drag) { // rolling resistance: the roll slows to a stop (and the spin that goes with it); spinning in place
        // like a top just winds down, so something can still turn the ball on the spot
        const n = b.contacts[0].n, vt = sub(V, mul(n, dot(V, n))), s = len(vt), dec = b.roll * DT * DT + b.drag * s * DT, dv = mul(vt, -(s > dec ? dec / s : 1));
        V = add(V, dv); W = add(W, mul(cross(n, dv), 1 / b.r));
        W = sub(W, mul(n, dot(W, n) * 2 * DT));
      }
      for (const i of ids) {
        const pt = P[i], r = sub(pt.p, X), own = sub(sub(pt.p, pt.q), add(V0, cross(W0, r)));
        pt.q = sub(pt.p, add(add(V, cross(W, r)), own));
      }
      const rp = P[b.rep]; rp.n = b.contacts[0].n; rp.impact = Math.max(rp.impact, impact);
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
      for (const b of w.balls) b.contacts.length = 0;
      for (const col of w.colliders) if (col.active(w.t)) sweepCollider(col);
      for (let it = 0; it < ITERS; it++) {
        for (const c of w.C) solve(c);
        for (const s of w.solvers) s();
        for (let i = 0; i < w.P.length; i++) if (i !== w.grabbed && !w.P[i].ghost) collide(w.P[i]);
        for (const b of w.balls) collideBall(b);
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
      for (const b of w.balls) respondBall(b);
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
