// YS engine · clothes: shirts, shorts and pants, cut to fit the robot spider (YS.spiderShape). Drawn by look.js.
// All eight legs grow out of the carapace, so the shirt takes the front four (sleeves) and the pants the back four,
// and the abdomen, which is what a spider sits on. Nothing is simulated: every piece is a mesh made once per renderer
// and placed on the body or on a leg each frame.
// The leg holes: round each hip sits a ball of cloth, and the sleeve or trouser leg starts from its middle. A ball
// looks the same from every side, so however the leg swings, its hole never gapes. Knees work the same way.
// Every piece comes in two meshes: a (the cloth, colour 1) and b (its hems and pattern, colour 2).
(function (YS) {
  const { add, sub, mul, dot, cross, norm, len, lerp, inFrame, seg, ball, model } = YS.math, S = YS.spiderShape;
  const PATTERNS = ['plain', 'stripes', 'dots', 'stars', 'hearts'];

  // ---- cutting cloth: triangles [a, b, c, n], each keeping its own outward normal ----
  // the part of the triangles where dot(p, n) <= d
  function cut(tris, n, d) {
    const out = [];
    for (const [a, b, c, tn] of tris) {
      const p = [a, b, c], h = p.map(v => dot(v, n) - d), poly = [];
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3;
        if (h[i] <= 0) poly.push(p[i]);
        if ((h[i] <= 0) !== (h[j] <= 0)) poly.push(h[i] < h[j] ? lerp(p[i], p[j], h[i] / (h[i] - h[j])) : lerp(p[j], p[i], h[j] / (h[j] - h[i]))); // same sum from either side of an edge
      }
      for (let i = 1; i + 1 < poly.length; i++) if (len(cross(sub(poly[i], poly[0]), sub(poly[i + 1], poly[0]))) > 1e-7) out.push([poly[0], poly[i], poly[i + 1], tn]);
    }
    return out;
  }
  // give a shape's triangles normals facing away from the point o inside it
  const outward = (tris, o) => tris.map(([a, b, c]) => { const n = norm(cross(sub(b, a), sub(c, a))); return [a, b, c, dot(n, sub(a, o)) < 0 ? mul(n, -1) : n]; });
  // the cloth's open edges (collar, hem, waist): the ones only one triangle has
  function edges(tris) {
    const key = p => p.map(v => Math.round(v * 2000)).join(), seen = new Map();
    for (const t of tris) for (let i = 0; i < 3; i++) {
      const a = t[i], b = t[(i + 1) % 3], ka = key(a), kb = key(b); if (ka === kb) continue;
      const k = ka < kb ? ka + '|' + kb : kb + '|' + ka;
      seen.set(k, seen.has(k) ? null : [a, b]);
    }
    return [...seen.values()].filter(Boolean);
  }
  // a rolled hem: a thin five-sided tube along each open edge
  function piping(es, r) {
    const out = [];
    for (let [a, b] of es) {
      const Y = norm(sub(b, a)), X = norm(cross(Math.abs(Y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], Y)), Z = cross(X, Y);
      a = sub(a, mul(Y, r * 0.4)); b = add(b, mul(Y, r * 0.4));
      const o = i => add(mul(X, Math.cos(i / 5 * 2 * Math.PI)), mul(Z, Math.sin(i / 5 * 2 * Math.PI)));
      for (let i = 0; i < 5; i++) {
        const u = o(i), v = o(i + 1), n = o(i + 0.5), P = (p, q) => add(p, mul(q, r));
        out.push([P(a, u), P(a, v), P(b, v), n], [P(a, u), P(b, v), P(b, u), n]);
      }
    }
    return out;
  }

  // ---- patterns ----
  // the outline of a dot, star or heart, about 1 big, +y up; a fan from the middle fills it
  const OUTLINE = {
    dots: Array.from({ length: 10 }, (_, i) => [Math.cos(i / 5 * Math.PI) * 0.85, Math.sin(i / 5 * Math.PI) * 0.85]),
    stars: Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 0.52 : 1.15, a = Math.PI * (0.5 + i / 5); return [Math.cos(a) * r, Math.sin(a) * r]; }),
    hearts: Array.from({ length: 16 }, (_, i) => { const a = i / 8 * Math.PI, s = Math.sin(a); return [s * s * s * 1.05, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 15.5]; }),
  };
  // where a line from p along -n meets the cloth: { p, n }, or null past its edge
  function press(tris, p, n) {
    let best = null, bt = 0.2;
    for (const [a, b, c, tn] of tris) {
      const k = dot(tn, n); if (k < 0.8) continue; // round a corner
      const t = dot(sub(p, a), tn) / k; if (Math.abs(t) > bt) continue;
      const q = sub(p, mul(n, t)), s = (u, v) => dot(cross(sub(v, u), sub(q, u)), tn), x = s(a, b), y = s(b, c), z = s(c, a);
      if ((x >= -1e-6 && y >= -1e-6 && z >= -1e-6) || (x <= 1e-6 && y <= 1e-6 && z <= 1e-6)) { best = { p: q, n: tn }; bt = Math.abs(t); }
    }
    return best;
  }
  // shapes scattered over the cloth, the same on both sides, pressed onto its folds; none hangs over an edge
  function scatter(tris, kind, size, gap) {
    const R = YS.math.rng(11), out = [], put = [], areas = tris.map(([a, b, c]) => len(cross(sub(b, a), sub(c, a)))), all = areas.reduce((x, y) => x + y, 0);
    for (let k = 0; k < 500; k++) {
      let w = R() * all, i = 0; while (i < tris.length - 1 && (w -= areas[i]) > 0) i++;
      const [a, b, c, n] = tris[i]; let u = R(), v = R(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const p = add(a, add(mul(sub(b, a), u), mul(sub(c, a), v)));
      if (p[0] < size * 1.2 || put.some(q => len(sub(p, q)) < gap)) continue;
      const up0 = Math.abs(n[1]) > 0.8 ? [0, 0, 1] : [0, 1, 0], up = norm(sub(up0, mul(n, dot(up0, n)))), side = cross(up, n);
      const rim = OUTLINE[kind].map(([x, y]) => press(tris, add(p, add(mul(side, x * size), mul(up, y * size))), n));
      if (rim.some(q => !q)) continue;
      put.push(p);
      const lift = q => add(q.p, mul(n, 0.014)), m = lift({ p }), flip = q => [-q[0], q[1], q[2]];
      rim.forEach((q, j) => { const t = [m, lift(q), lift(rim[(j + 1) % rim.length]), n]; out.push(t, t.map(flip)); });
    }
    return out;
  }
  // hoops: every other band of the cloth, `w` wide along z, goes to colour 2
  function hoops(tris, w) {
    const a = [], b = [];
    for (let i = -24; i < 24; i++) {
      const t = cut(cut(tris, [0, 0, 1], (i + 1) * w), [0, 0, -1], -i * w);
      (i % 2 ? b : a).push(...t);
    }
    return { a, b };
  }
  function finish(tris, pat, hem, size, gap) {
    const trim = piping(edges(tris), hem);
    if (pat === 'stripes') { const h = hoops(tris, 0.095); return { a: h.a, b: [...h.b, ...trim] }; }
    return { a: tris, b: pat === 'plain' ? trim : [...trim, ...scatter(tris, pat, size, gap)] };
  }

  // ---- the parts on the body ----
  // both follow the carapace a little way out; the shirt's hem goes over the pants' waist, on a slant that passes
  // between the second and third hips
  const SLANT = 0.8, shell = (gap, back) => S.CARA.map((s, i) => S.ring([s[0] - (i === S.CARA.length - 1 ? back : 0), ...s.slice(1)], gap));
  // the shirt: open at the front, its collar scooped from under the face up behind the back eyes
  function shirt(pat) {
    let t = outward(S.loft(shell(0.055, 0)).sides, [0, 0.05, 0.1]);
    t = cut(t, [0, 0, 1], 0.8); t = cut(t, [0, 1, 0.44], 0.1 + 0.8 * 0.44); t = cut(t, [0, -SLANT, -1], -0.1);
    return finish(t, pat, 0.027, 0.06, 0.2);
  }
  // the pants on the carapace
  function waist(pat) { return finish(cut(outward(S.loft(shell(0.038, 0.03)).sides, [0, 0.05, 0.1]), [0, SLANT, 1], 0.14), pat, 0.024, 0.06, 0.2); }
  // the seat of the pants, on the abdomen: up to a waistband just under the saddle, so the spider's spots show
  function seat(pat) {
    const { c, s } = S.ABDO, at = v => v.map((x, a) => c[a] + x * (s[a] + 0.035));
    const t = outward(S.egg.flat().map(t => t.map(at)), c);
    return finish(cut(t, [0, 1, 0], SEAT_Y), pat, 0.03, 0.075, 0.25);
  }
  const SEAT_Y = 0.2;

  // ---- the parts on the legs: tubes one unit long (y, hip end first) and one unit thick, stretched to fit ----
  // r: [y, radius] down the tube; asp: length over radius once stretched, so patterns keep their shape; hem: open and
  // hollow at the foot end, with a cuff
  const TUBES = {
    short: { r: [[-0.5, 1], [0.5, 1.14]], asp: 2.8, hem: true },
    upper: { r: [[-0.5, 1], [0.5, 1]], asp: 4.3 },
    lower: { r: [[-0.5, 1], [0.5, 1.15]], asp: 4.2, hem: true },
    bell: { r: [[-0.5, 1], [-0.05, 1], [0.25, 1.35], [0.5, 2]], asp: 4.2, hem: true },
  };
  const N = 12;
  function tube(kind, pat) {
    const T = TUBES[kind], a = [], b = [];
    const rad = y => { let i = 1; while (i < T.r.length - 1 && y > T.r[i][0]) i++; const [y0, r0] = T.r[i - 1], [y1, r1] = T.r[i]; return r0 + (r1 - r0) * (y - y0) / (y1 - y0); };
    const P = (i, y, r) => [Math.cos(i / N * 2 * Math.PI) * r, y, Math.sin(i / N * 2 * Math.PI) * r];
    // one ring of wall from (y0, r0) to (y1, r1), facing out (dir 1), or in (-1); a flat lip when y0 = y1
    const wall = (to, y0, r0, y1, r1, dir = 1) => {
      for (let i = 0; i < N; i++) {
        const p = P(i, y0, r0), q = P(i + 1, y0, r0), u = P(i, y1, r1), v = P(i + 1, y1, r1), m = P(i + 0.5, 0, 1);
        const n = y0 === y1 ? [0, 1, 0] : norm([m[0] * dir * (y1 - y0), (r0 - r1) * dir, m[2] * dir * (y1 - y0)]);
        to.push([p, q, v, n], [p, v, u, n]);
      }
    };
    const ys = T.r.map(s => s[0]), bands = Math.max(2, 2 * Math.round(T.asp / 1.2)) - 1; // odd: starts and ends in colour 1
    if (pat === 'stripes') for (let i = 1; i < bands; i++) ys.push(i / bands - 0.5);
    ys.sort((p, q) => p - q);
    for (let i = 0; i + 1 < ys.length; i++) if (ys[i + 1] - ys[i] > 1e-6)
      wall(pat === 'stripes' && Math.floor(((ys[i] + ys[i + 1]) / 2 + 0.5) * bands) % 2 ? b : a, ys[i], rad(ys[i]), ys[i + 1], rad(ys[i + 1]));
    if (T.hem) {
      const y0 = 0.5 - 0.42 / T.asp, R0 = rad(y0) + 0.1, R1 = rad(0.5) + 0.1, in1 = rad(0.5) - 0.12;
      wall(b, y0, R0, 0.5, R1); wall(b, 0.5, R1, 0.5, in1); wall(a, 0.05, 0.8, 0.5, in1, -1);
    }
    if (OUTLINE[pat]) {
      // rows of shapes round the tube, every other row turned by half a step
      const s = 0.4, rows = Math.max(1, Math.round((T.asp - 0.6) / 1.15)), end = T.hem ? 0.5 - 0.42 / T.asp : 0.5;
      for (let j = 0; j < rows; j++) for (let k = 0; k < 4; k++) {
        const y = -0.5 + (j + (T.hem ? 0.55 : 0.5)) / rows * (end + 0.5), th = (k + (j % 2) / 2) / 4 * 2 * Math.PI, R = rad(y), n = [Math.cos(th), 0, Math.sin(th)];
        const at = ([u, v]) => { const g = th + u * s / R, yy = y - v * s / T.asp, r = rad(yy) + 0.05; return [Math.cos(g) * r, yy, Math.sin(g) * r]; };
        OUTLINE[pat].forEach((o, i, all) => b.push([at([0, 0]), at(o), at(all[(i + 1) % all.length]), n]));
      }
    }
    return { a, b };
  }
  // the bound edge of a vest's armhole: a ring about the y axis
  function band() {
    const out = [], K = 16, J = 6, p = (i, j) => { const u = i / K * 2 * Math.PI, v = j / J * 2 * Math.PI, r = 1 + 0.2 * Math.cos(v); return [Math.cos(u) * r, 0.2 * Math.sin(v), Math.sin(u) * r]; };
    for (let i = 0; i < K; i++) for (let j = 0; j < J; j++) {
      const u = (i + 0.5) / K * 2 * Math.PI, v = (j + 0.5) / J * 2 * Math.PI, n = [Math.cos(u) * Math.cos(v), Math.sin(v), Math.sin(u) * Math.cos(v)];
      out.push([p(i, j), p(i + 1, j), p(i + 1, j + 1), n], [p(i, j), p(i + 1, j + 1), p(i, j + 1), n]);
    }
    return { a: [], b: out };
  }

  // a piece's meshes, made the first time someone wears it
  const PIECES = { shirt, waist, seat, band };
  function piece(g, kind, pat) {
    const k = `cloth-${kind}-${pat}-`;
    if (!g.M[k + 'a']) { const m = TUBES[kind] ? tube(kind, pat) : PIECES[kind](pat); g.M[k + 'a'] = g.mesh(m.a); g.M[k + 'b'] = g.mesh(m.b); }
    return [g.M[k + 'a'], g.M[k + 'b']];
  }

  // ---- wearing them: c = { style, pat, c1, c2 }, colours already worked out ----
  const SP = { spec: 0.12 };
  const both = (out, [a, b], m, c) => out.push([a, m(), c.c1, SP], [b, m(), c.c2, SP]); // each item its own matrix (look.js shrinks them in place)
  const on = c => c && c.style !== 'none';
  // the body parts, in the carapace's frame f and the abdomen's fa
  function wearBody(out, g, f, fa, top, bottom) {
    const put = (kind, F, c) => both(out, piece(g, kind, c.pat), () => inFrame(F, [1, 1, 1], [0, 0, 0]), c);
    if (on(top)) put('shirt', f, top);
    if (on(bottom)) { put('waist', f, bottom); put('seat', fa, bottom); }
  }
  // one leg's sleeve or trouser leg: hip h, knee k, ankle a, r = the leg's upper and middle radii, out = away from
  // the body. Returns how much of the leg is under cloth: 0 none, 1 the upper part, 2 down to the ankle
  function wearLeg(out, g, c, h, k, a, r, side) {
    if (!on(c)) return 0;
    if (c.style === 'tank') {
      const Z = norm(cross(Math.abs(side[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], side)), X = cross(side, Z), s = 0.2;
      out.push([piece(g, 'band', 'plain')[1], model(mul(X, s), mul(side, s), mul(Z, s), add(h, mul(side, 0.16))), c.c2, SP]);
      return 0;
    }
    const R = r[0] + 0.042, R2 = r[1] + 0.045;
    out.push([g.M.ico1, ball(h, Math.max(0.19, R + 0.025)), c.c1, SP]); // the leg hole
    if (c.style === 'tee' || c.style === 'shorts') { const e = lerp(h, k, c.style === 'tee' ? 0.6 : 0.68); both(out, piece(g, 'short', c.pat), () => seg(h, e, R), c); return 1; }
    both(out, piece(g, 'upper', c.pat), () => seg(h, k, R), c);
    out.push([g.M.ico1, ball(k, R + 0.012), c.c1, SP]); // the knee
    const e = lerp(k, a, 0.93); both(out, piece(g, c.style === 'bell' ? 'bell' : 'lower', c.pat), () => seg(k, e, R2), c);
    return 2;
  }
  YS.clothes = { PATTERNS, wearBody, wearLeg, piece };
})(globalThis.YS = globalThis.YS || {});
