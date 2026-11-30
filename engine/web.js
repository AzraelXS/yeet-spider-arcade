// YS engine · web: a springy polar net (spokes + rings) pinned at its rim. Anything landing on it
// sinks in and bounces: a two-way height-field contact pushes the particle up and the web nodes down.
(function (YS) {
  const { add, mul, seg, ball } = YS.math;
  YS.Web = function (w, o = {}) {
    const c = o.center || [0, 2.5, 0], R = o.radius || 4, NR = o.rings || 7, NS = o.spokes || 12, k = o.k ?? 0.6, wn = o.nodeW ?? 2;
    const web = { center: c, R, NR, NS, ring: [], threads: [], idx: [] };
    const node = (p, wt) => { const i = w.addParticle(p, { w: wt, r: 0.05, fr: 0.8, owner: web }); web.idx.push(i); return i; };
    const ctr = node(c, wn);
    web.ring.push(Array(NS).fill(ctr));
    for (let i = 1; i <= NR; i++) web.ring.push([...Array(NS)].map((_, j) => { const a = j / NS * Math.PI * 2, r = R * i / NR; return node([c[0] + Math.cos(a) * r, c[1], c[2] + Math.sin(a) * r], i === NR ? 0 : wn); }));
    for (let i = 0; i < NR; i++) for (let j = 0; j < NS; j++) web.threads.push(w.addConstraint(web.ring[i][j], web.ring[i + 1][j], { k }));
    for (let i = 1; i <= NR; i++) for (let j = 0; j < NS; j++) web.threads.push(w.addConstraint(web.ring[i][j], web.ring[i][(j + 1) % NS], { k }));
    const mine = new Set(web.idx);
    // surface under (x, z): 4 nodes + bilinear weights in polar coordinates
    web.cell = (x, z) => {
      const dx = x - c[0], dz = z - c[2], r = Math.hypot(dx, dz);
      if (r >= R * 0.999) return null;
      const u = r / R * NR, i0 = Math.floor(u), a = u - i0;
      let th = Math.atan2(dz, dx); if (th < 0) th += Math.PI * 2;
      const v = th / (Math.PI * 2) * NS, j0 = Math.floor(v) % NS, j1 = (j0 + 1) % NS, b = v - Math.floor(v);
      const n = [web.ring[i0][j0], web.ring[i0][j1], web.ring[i0 + 1][j0], web.ring[i0 + 1][j1]], wt = [(1 - a) * (1 - b), (1 - a) * b, a * (1 - b), a * b];
      let h = 0; for (let q = 0; q < 4; q++) h += wt[q] * w.P[n[q]].p[1];
      return { h, n, wt };
    };
    w.solvers.push(() => {
      for (let i = 0; i < w.P.length; i++) {
        if (mine.has(i)) continue;
        const pt = w.P[i]; if (!pt.w || i === w.grabbed) continue; // pinned, kinematic and hand-held things pass through
        const cell = web.cell(pt.p[0], pt.p[2]); if (!cell) continue;
        const pen = cell.h + pt.r - pt.p[1];
        if (pen <= 0 || pen > 0.7) continue; // only catch things arriving from above
        let den = pt.w; for (let q = 0; q < 4; q++) den += cell.wt[q] * cell.wt[q] * w.P[cell.n[q]].w;
        const lam = pen / den;
        pt.p[1] += pt.w * lam;
        // near the pinned rim almost all the push can land on one light node: cap it so the net never tears
        for (let q = 0; q < 4; q++) w.P[cell.n[q]].p[1] -= Math.min(pen, cell.wt[q] * w.P[cell.n[q]].w * lam);
        pt.n = [0, 1, 0];
      }
    });
    // draw items: glowing threads + node beads
    web.parts = (g, Rp, col = YS.palette.eye, glow = 0.35) => {
      const out = [];
      for (const t of web.threads) out.push([g.M.hex, seg(Rp[t.a], Rp[t.b], 0.022), col, { e: glow }]);
      for (const i of web.idx) out.push([g.M.ico0, ball(Rp[i], 0.045), YS.palette.white, { e: 0.5 }]);
      return out;
    };
    return web;
  };
})(globalThis.YS = globalThis.YS || {});
