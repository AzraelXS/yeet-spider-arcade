// climb · sdf: the world as distance functions. A shape says how far a point is from it and which way is out.
//   box {min, max} · cyl {c, r, h} (upright, c = centre of its base) · sph {c, r} · cap {a, b, r} (a web strand)
//   cup {c, r, h, t, f}: a cyl hollowed out from the top, leaving walls t thick and a floor f thick (the mug)
//   rbox {c, h, a}: a box of half sizes h about its centre c, turned by a radians about the vertical (a fan blade)
// Three lists: solids (the kitchen), strands (web) and bodies (the other players' spiders, rebuilt every frame by
// together.js, so spiders can climb on each other). A shape's own `k` replaces K, the inside-corner rounding.
// exact(p) matches what is drawn (feet, camera, web lines). smooth(p) rounds inside corners (K, KS for strands) so the body can roll
// from floor to wall to ceiling; outside corners round themselves, because the body rides at a fixed distance.
(function (YS) {
  const { add, sub, mul, dot, len, norm, lerp, clamp } = YS.math;

  function eval1(s, p) { // -> {d, n}
    if (s.type === 'sph') { const v = sub(p, s.c), l = len(v); return { d: l - s.r, n: l > 1e-6 ? mul(v, 1 / l) : [0, 1, 0] }; }
    if (s.type === 'cap') {
      const ab = sub(s.b, s.a), t = clamp(dot(sub(p, s.a), ab) / dot(ab, ab), 0, 1), v = sub(p, add(s.a, mul(ab, t))), l = len(v);
      return { d: l - s.r, n: l > 1e-6 ? mul(v, 1 / l) : [0, 1, 0] };
    }
    if (s.type === 'cyl') {
      const x = p[0] - s.c[0], z = p[2] - s.c[2], rad = Math.hypot(x, z) || 1e-6, y = p[1] - s.c[1] - s.h / 2;
      const out = [x / rad, 0, z / rad], cap = [0, Math.sign(y) || 1, 0], dr = rad - s.r, dy = Math.abs(y) - s.h / 2;
      if (dr > 0 && dy > 0) { const l = Math.hypot(dr, dy); return { d: l, n: add(mul(out, dr / l), mul(cap, dy / l)) }; }
      return dr > dy ? { d: dr, n: out } : { d: dy, n: cap };
    }
    if (s.type === 'cup') { // turned about its axis, a cup is two rectangles in (out, up): its floor and its wall
      const x = p[0] - s.c[0], z = p[2] - s.c[2], rad = Math.hypot(x, z), y = p[1] - s.c[1], out = rad > 1e-6 ? [x / rad, 0, z / rad] : [1, 0, 0];
      const rect = (r0, r1, y0, y1) => { // the 2D distance to [r0, r1] x [y0, y1], and which way is out
        const cr = (r0 + r1) / 2, cy = (y0 + y1) / 2, qr = Math.abs(rad - cr) - (r1 - r0) / 2, qy = Math.abs(y - cy) - (y1 - y0) / 2, sr = rad < cr ? -1 : 1, sy = y < cy ? -1 : 1;
        if (qr > 0 && qy > 0) { const l = Math.hypot(qr, qy); return { d: l, r: sr * qr / l, y: sy * qy / l }; }
        return qr > qy ? { d: qr, r: sr, y: 0 } : { d: qy, r: 0, y: sy };
      };
      const a = rect(-s.r, s.r, 0, s.f), b = rect(s.r - s.t, s.r, 0, s.h), e = a.d < b.d ? a : b;
      return { d: e.d, n: [out[0] * e.r, e.y, out[2] * e.r] };
    }
    if (s.type === 'rbox') {
      const ca = Math.cos(s.a), sa = Math.sin(s.a), d = sub(p, s.c), X = [ca, 0, -sa], Z = [sa, 0, ca];
      const e = eval1(s.box || (s.box = { type: 'box', min: s.h.map(v => -v), max: s.h }), [dot(d, X), d[1], dot(d, Z)]);
      return { d: e.d, n: add(add(mul(X, e.n[0]), [0, e.n[1], 0]), mul(Z, e.n[2])) };
    }
    const q = [0, 0, 0], sg = [1, 1, 1];
    let m = -Infinity, ax = 0, o2 = 0;
    for (let a = 0; a < 3; a++) {
      const c = (s.min[a] + s.max[a]) / 2, v = p[a] - c;
      sg[a] = v < 0 ? -1 : 1; q[a] = Math.abs(v) - (s.max[a] - s.min[a]) / 2;
      if (q[a] > m) { m = q[a]; ax = a; }
      if (q[a] > 0) o2 += q[a] * q[a];
    }
    if (m <= 0) { const n = [0, 0, 0]; n[ax] = sg[ax]; return { d: m, n }; }
    const l = Math.sqrt(o2);
    return { d: l, n: [0, 1, 2].map(a => Math.max(0, q[a]) * sg[a] / l) };
  }

  // ---- a grid over the kitchen, so a point only looks at the solids near it ----
  // For a cell: U, a distance some solid is certainly within from anywhere in the cell (its distance from the cell's
  // middle, plus half the cell's diagonal: a distance changes no faster than the point moves). A solid whose box is
  // further than U from the whole cell can never be the nearest (or tie) there, so the cell's list leaves it out and
  // keeps the rest in their order. Cells are worked out when first asked for, and kept for every match on the page
  const CELL = 4, grids = new WeakMap();
  function boxOf(s) {
    if (s.type === 'box') return [s.min, s.max];
    if (s.type === 'sph') return [sub(s.c, [s.r, s.r, s.r]), add(s.c, [s.r, s.r, s.r])];
    if (s.type === 'cyl' || s.type === 'cup') return [[s.c[0] - s.r, s.c[1], s.c[2] - s.r], [s.c[0] + s.r, s.c[1] + s.h, s.c[2] + s.r]];
    if (s.type === 'cap') return [[0, 1, 2].map(a => Math.min(s.a[a], s.b[a]) - s.r), [0, 1, 2].map(a => Math.max(s.a[a], s.b[a]) + s.r)];
    if (s.type === 'rbox') { const r = Math.hypot(s.h[0], s.h[2]); return [[s.c[0] - r, s.c[1] - s.h[1], s.c[2] - r], [s.c[0] + r, s.c[1] + s.h[1], s.c[2] + r]]; }
    return null;
  }
  function gridFor(solids) {
    if (grids.has(solids)) return grids.get(solids);
    const boxes = solids.map(boxOf), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const b of boxes) if (b) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], b[0][a]); hi[a] = Math.max(hi[a], b[1][a]); }
    const ok = boxes.every(Boolean) && solids.length > 8, n = [0, 1, 2].map(a => Math.max(1, Math.ceil((hi[a] - lo[a]) / CELL))), cells = new Map();
    const half = Math.sqrt(3) * CELL / 2;
    const G = {
      cell(p) {
        if (!ok) return null;
        const i = Math.floor((p[0] - lo[0]) / CELL), j = Math.floor((p[1] - lo[1]) / CELL), k = Math.floor((p[2] - lo[2]) / CELL);
        if (i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2]) return null;
        const key = (i * n[1] + j) * n[2] + k;
        let c = cells.get(key);
        if (!c) {
          const a = [lo[0] + i * CELL, lo[1] + j * CELL, lo[2] + k * CELL], b = add(a, [CELL, CELL, CELL]), mid = add(a, [CELL / 2, CELL / 2, CELL / 2]);
          let U = Infinity;
          for (const s of solids) U = Math.min(U, eval1(s, mid).d);
          U += half + 0.01;
          const gap = bx => { let o = 0; for (let x = 0; x < 3; x++) { const g = Math.max(bx[0][x] - b[x], a[x] - bx[1][x], 0); o += g * g; } return Math.sqrt(o); };
          c = solids.filter((s, x) => { const g = gap(boxes[x]); return g === 0 || g <= U; });
          cells.set(key, c);
        }
        return c;
      },
    };
    grids.set(solids, G);
    return G;
  }

  // K: inside-corner rounding; must leave room for the spider's nose
  // KS: the same for web strands. Keep it small (about the riding height): strands are thin and often cross or run side
  // by side, and blending them as widely as walls lets their pulls cancel out, so the body finds no surface and falls
  // solids: the kitchen (copied: what is added later, like the fan's blades, is this field's own, not the kitchen's)
  YS.Sdf = function (kitchen, K = 2, KS = K) {
    const solids = kitchen.slice(), S = { solids, strands: [], bodies: [] };
    const nearest = (list, p, best) => { for (const s of list) { const e = eval1(s, p); if (!best || e.d < best.d) best = e; } return best; };
    // the nearest solid to p, looking only at the kitchen's solids that could be it (grid below), then at the ones
    // added since (they move). Always the same answer as looking at all of them, in the same order
    const G = gridFor(kitchen), fixed = kitchen.length;
    S.solid = p => {
      const c = G.cell(p);
      if (!c) return nearest(solids, p, null);
      let best = null;
      for (const s of c) { const e = eval1(s, p); if (!best || e.d < best.d) best = e; }
      for (let i = fixed; i < solids.length; i++) { const e = eval1(solids[i], p); if (!best || e.d < best.d) best = e; }
      return best;
    };
    S.exact = p => nearest(S.bodies, p, nearest(S.strands, p, S.solid(p)));
    // the body (another spider) that is the nearest surface to p, if one is within reach
    S.bodyAt = (p, reach) => {
      let best = null, bd = reach;
      for (const s of S.bodies) { const d = eval1(s, p).d; if (d < bd) { bd = d; best = s; } }
      return best && bd < nearest(S.strands, p, S.solid(p)).d ? best : null;
    };
    S.smooth = p => {
      let d = Infinity, g = [0, 1, 0];
      for (const list of [solids, S.strands, S.bodies]) for (const s of list) {
        const e = eval1(s, p), sk = s.k || (list === S.strands ? KS : K);
        if (e.d > d + sk) continue;
        if (d > e.d + sk) { d = e.d; g = e.n; continue; }
        const k = sk * clamp(1 - dot(g, e.n) / (len(g) || 1), 0, 1); // flush surfaces meet without a bump
        if (k < 1e-4) { if (e.d < d) { d = e.d; g = e.n; } continue; }
        const h = clamp(0.5 + 0.5 * (d - e.d) / k, 0, 1);
        d = d + (e.d - d) * h - k * h * (1 - h); g = lerp(g, e.n, h);
      }
      const gl = len(g);
      return { d, n: gl > 1e-4 ? mul(g, 1 / gl) : [0, 1, 0], gl: Math.max(0.5, gl) };
    };
    // closest surface point to p (exact field)
    S.onSurface = (p, lift = 0) => {
      let e;
      for (let i = 0; i < 5; i++) { e = S.exact(p); if (Math.abs(e.d - lift) < 1e-3) break; p = sub(p, mul(e.n, e.d - lift)); }
      return { p, n: e.n };
    };
    // how far one can go from a toward b before coming within `pad` of something (b's distance if clear)
    S.march = (a, b, pad) => {
      const L = len(sub(b, a)), dir = norm(sub(b, a));
      let t = 0;
      for (let i = 0; i < 200 && t < L; i++) { const d = S.solid(add(a, mul(dir, t))).d; if (d < pad) return t; t += Math.max(0.14, d - pad); }
      return L;
    };
    // the deepest point where a straight line a-b cuts into something solid, or null when it is clear
    S.cut = (a, b) => {
      const L = len(sub(b, a)), dir = norm(sub(b, a));
      let t = 0, worst = -0.2, at = null;
      while (t < L) { const p = add(a, mul(dir, t)), d = S.solid(p).d; if (d < worst) { worst = d; at = p; } t += Math.max(0.8, d); }
      return at;
    };
    S.eval = eval1;
    return S;
  };
})(globalThis.YS = globalThis.YS || {});
