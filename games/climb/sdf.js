// climb · sdf: the world as distance functions. A shape says how far a point is from it and which way is out.
//   box {min, max} · cyl {c, r, h} (upright, c = centre of its base) · sph {c, r} · cap {a, b, r} (a web strand)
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

  // K: inside-corner rounding; must leave room for the spider's nose
  // KS: the same for web strands. Keep it small (about the riding height): strands are thin and often cross or run side
  // by side, and blending them as widely as walls lets their pulls cancel out, so the body finds no surface and falls
  YS.Sdf = function (solids, K = 2, KS = K) {
    const S = { solids, strands: [], bodies: [] };
    const nearest = (list, p, best) => { for (const s of list) { const e = eval1(s, p); if (!best || e.d < best.d) best = e; } return best; };
    S.solid = p => nearest(solids, p, null);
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
