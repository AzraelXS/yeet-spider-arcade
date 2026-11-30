// YS engine · prop: a small rigid object (4 particles, all linked) that can be grabbed, thrown,
// bounced, carried kinematically (e.g. stuck on a fang), hidden and respawned. Games draw it in its frame.
(function (YS) {
  const { add, sub, mul, dot, cross, norm } = YS.math;
  YS.Prop = function (w, o = {}) {
    const s = o.size || 0.3, locs = [[-s, 0, 0], [s, 0, 0], [0, s, 0], [0, 0, s]];
    const p = { locs, idx: [], kin: null, hidden: false, scale: 1, data: o.data || {} };
    p.idx = locs.map(l => w.addParticle(add(o.pos || [0, 0, 0], l), { w: o.w ?? 3, r: o.r ?? 0.14, fr: o.fr ?? 0.6, owner: p }));
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) w.addConstraint(p.idx[i], p.idx[j]);
    const live = () => { const a = []; for (const i of p.idx) a[i] = w.P[i].p; return a; };
    p.frameOf = pp => {
      const A = pp[p.idx[0]], B = pp[p.idx[1]], C = pp[p.idx[2]], o2 = mul(add(A, B), 0.5), x = norm(sub(B, A));
      let y = sub(C, o2); y = norm(sub(y, mul(x, dot(y, x))));
      return { o: o2, x, y, z: cross(x, y) };
    };
    p.frame = () => p.frameOf(live());
    p.centroid = pp => p.frameOf(pp || live()).o;
    p.velocity = () => { let v = [0, 0, 0]; for (const i of p.idx) v = add(v, sub(w.P[i].p, w.P[i].q)); return mul(v, 1 / (4 * w.DT)); };
    p.place = (pos, keepHidden) => {
      p.idx.forEach((i, n) => { const pt = w.P[i]; pt.p = add(pos, locs[n]); pt.q = pt.p.slice(); pt.w = pt.w0; });
      p.kin = null; if (!keepHidden) { p.hidden = false; p.scale = 1; }
    };
    p.launch = V => w.setVelocity(p.idx, () => V);
    // follow a target point every substep (fn returns the point), frozen so nothing else moves it
    p.kinematic = fn => {
      p.kin = fn;
      for (const i of p.idx) { const pt = w.P[i]; pt.w = fn ? 0 : pt.w0; pt.q = pt.p.slice(); }
    };
    p.hide = () => { p.hidden = true; p.place([0, -500, 0], true); p.kinematic(() => [0, -500, 0]); };
    p.holding = () => p.idx.includes(w.grabbed);
    w.on('mid', () => {
      if (!p.kin) return;
      const t = p.kin(), d = sub(t, p.frame().o);
      for (const i of p.idx) { const pt = w.P[i]; pt.p = add(pt.p, d); pt.q = pt.p.slice(); }
    });
    return p;
  };
})(globalThis.YS = globalThis.YS || {});
