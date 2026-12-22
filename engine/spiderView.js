// YS engine · spider view: the robot spider's body shape, and its plain look (look.js replaces the look with the
// dressed spider, but builds on the same shape). Modelled on a jumping spider (Phidippus audax): two body parts, a
// big boxy cephalothorax ("carapace": the eyes sit on its flat front face, the legs, palps and chelicerae hang off it)
// and an oval abdomen behind. Draw items are built on the (interpolated) particle positions, in the body frame
// (x = right, y = up, z = forward, origin between the TOP and BOT particles).
(function (YS) {
  const { inFrame, seg, ball, add, sub, mul } = YS.math;

  // The carapace is lofted through these stations, front to back: [z, half width, top y, bottom y]. Tall and
  // square at the face, flat over the eyes, then dropping steeply to the waist; shorter than the abdomen, which is
  // the bigger part (as on a real jumping spider) and tucks under its back edge.
  // The face sits just ahead of the front legs' hips (z 0.55), not out on a snout.
  const CARA = [
    [0.85, 0.46, 0.42, -0.2],
    [0.78, 0.52, 0.5, -0.25],
    [0.5, 0.57, 0.53, -0.28],
    [0.26, 0.58, 0.48, -0.29],
    [0.04, 0.54, 0.33, -0.28],
    [-0.22, 0.46, 0.17, -0.24],
    [-0.42, 0.33, 0.05, -0.17],
    [-0.5, 0.24, -0.01, -0.11],
  ];
  // where things sit on it (body frame), shared with look.js and the games
  const FACE_Z = CARA[0][0];                                     // the flat front face, where the eyes are
  const TOP = (z) => {                                           // the carapace's top height at z (along the middle)
    for (let i = 1; i < CARA.length; i++) if (z >= CARA[i][0]) { const a = CARA[i - 1], b = CARA[i], t = (z - b[0]) / (a[0] - b[0]); return b[2] + (a[2] - b[2]) * t; }
    return CARA[CARA.length - 1][2];
  };
  const ABDO = { c: [0, 0.03, -1.13], s: [0.54, 0.5, 0.95] };    // abdomen: centre and radii; its front sits under the carapace's back edge
  // the eyes: AME = the two big headlights, ALE = the smaller pair beside them (all on the face, [x, y, r])
  const EYES = { AME: [0.155, 0.15, 0.13], ALE: [0.355, 0.2, 0.072] };
  // the golf ball spider (YS.Spider build 'ball'): the spider itself, wadded up small inside golf's round, invisible
  // forcefield (radius r): shrunk to k, its carapace tipped nose-down by pitch and centred on `at` (body frame), and
  // its abdomen curled under by curl (radians, about the waist: a point on the carapace)
  const BALL = { r: 0.85, k: 0.62, at: [0, 0.2, 0.12], pitch: 0.3, waist: [0, -0.05, -0.42], curl: 2.2 };
  const tip = (F, a) => { const c = Math.cos(a), s = Math.sin(a); return { o: F.o, x: F.x, y: add(mul(F.y, c), mul(F.z, s)), z: add(mul(F.z, c), mul(F.y, -s)) }; };
  const at = (F, p) => add(F.o, add(add(mul(F.x, p[0]), mul(F.y, p[1])), mul(F.z, p[2])));
  // the wad's carapace and abdomen frames, full size: draw the spider's parts in them, then shrink it all by k about f.o
  function wad(f) {
    const B = BALL, cara = tip({ ...f, o: at(f, mul(B.at, 1 / B.k)) }, B.pitch), ab = tip(cara, -B.curl);
    ab.o = sub(at(cara, B.waist), sub(at(ab, B.waist), ab.o));
    return { cara, ab };
  }
  const I = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
  const wadPoint = p => mul(at(wad(I).cara, p), BALL.k); // a carapace point, where it ends up in the wad (body frame)
  YS.spiderShape = { CARA, FACE_Z, TOP, ABDO, EYES, BALL, wad, wadPoint, MOUTH: [0, -0.22, FACE_Z + 0.17] }; // mouth: where food goes, in front of the chelicerae

  // chamfered rectangle cross-section; a little hand-carved wonk (mirror symmetric) so it reads as sculpted, not boxed
  function ring(st, out = 0, onlyBelow = null) {
    let [z, w, top, bot] = st;
    if (onlyBelow !== null) top = Math.min(top, bot + onlyBelow);
    w += out; top += out * (onlyBelow === null ? 1 : 0); bot -= out;
    const ct = Math.min(0.15, (top - bot) * 0.32), cb = Math.min(0.1, (top - bot) * 0.25);
    const wob = (k, a) => a * (1 + 0.035 * Math.sin(z * 7.3 + k * 2.1));
    return [
      [wob(0, w - ct), top, z], [w, wob(1, top - ct), z], [w, bot + cb, z], [wob(2, w - cb), bot, z],
      [-wob(2, w - cb), bot, z], [-w, bot + cb, z], [-w, wob(1, top - ct), z], [-wob(0, w - ct), top, z],
    ];
  }
  // a closed loft through rings; the front cap is returned separately (the face gets its own paint).
  // only: which faces round the ring to keep (k = from ring point k to k + 1), all by default
  function loft(rings, only = null) {
    const sides = [], cap = (r, c) => r.map((p, k) => [c, p, r[(k + 1) % r.length]]);
    const mid = r => r.reduce((a, p) => add(a, mul(p, 1 / r.length)), [0, 0, 0]);
    for (let i = 0; i + 1 < rings.length; i++) {
      const a = rings[i], b = rings[i + 1], n = a.length;
      for (let k = 0; k < n; k++) { if (only && !only.includes(k)) continue; const k2 = (k + 1) % n; sides.push([a[k], a[k2], b[k2]], [a[k], b[k2], b[k]]); }
    }
    const last = rings[rings.length - 1];
    sides.push(...cap(last, mid(last)));
    return { sides, front: cap(rings[0], mid(rings[0])) };
  }
  // The abdomen: one egg (unit size, front = +z, a little narrower toward the waist and tapering to a point at the
  // spinnerets) cut into paint regions along its own
  // triangles, so the colours meet cleanly: a white band across the front, a saddle on top, and on the saddle the
  // spots of a Phidippus (a big one in the middle, pairs behind it), everything else the body colour.
  const SPOTS = [[0, 0.12, 0.34], [0.44, -0.36, 0.2], [-0.44, -0.36, 0.2], [0.27, -0.72, 0.15], [-0.27, -0.72, 0.15]]; // [x, z, size] seen from above
  const EGG = (() => { // its triangles, ring by ring
    const NR = 16, NS = 24, V = (i, j) => {
      const th = i / NR * Math.PI, ph = j / NS * Math.PI * 2, z = Math.cos(th), r = Math.sin(th);
      const taper = z >= 0 ? 1 : 1 - 0.34 * Math.pow(-z, 1.3); // the back half narrows faster than a round egg
      return [r * Math.cos(ph) * (1 - 0.1 * z) * taper, r * Math.sin(ph) * (1 - 0.06 * z) * taper, z];
    };
    return Array.from({ length: NR }, (_, i) => Array.from({ length: NS }, (_, j) => {
      const a = V(i, j), b = V(i + 1, j), c = V(i + 1, j + 1), d = V(i, j + 1);
      return i === 0 ? [[a, b, c]] : i === NR - 1 ? [[a, b, d]] : [[a, b, c], [a, c, d]];
    }).flat());
  })();
  function abdomen() {
    const spots = SPOTS.map(([x, z, s]) => [YS.math.norm([x, Math.sqrt(Math.max(0, 1 - x * x - z * z)), z]), s]);
    const R = { base: [], saddle: [], band: [], spots: [] }, region = c => {
      const n = YS.math.norm(c);
      if (n[2] > 0.74) return 'band';
      if (n[1] > 0.3) return spots.some(([d, s]) => YS.math.len(YS.math.sub(n, d)) < s) ? 'spots' : 'saddle';
      return 'base';
    };
    for (const t of EGG.flat()) R[region(add(add(t[0], t[1]), t[2]))].push(t);
    return R;
  }
  Object.assign(YS.spiderShape, { ring, loft, egg: EGG }); // for clothes cut to fit (clothes.js)
  // meshes built once per renderer: carapace (sides, top, back), its face, a band around its lower edge, the abdomen's regions
  YS.spiderMeshes = g => g.M.cara ? g.M : Object.assign(g.M, (() => {
    // the band keeps only its outer walls (and end strips), so the underside stays body colour; its front strip sits
    // a hair ahead of the face (not in the face's own plane, where the two would flicker through each other)
    const bandSt = CARA.map((s, i) => i ? s : [s[0] + 0.008, ...s.slice(1)]);
    const body = loft(CARA.map(s => ring(s))), band = loft(bandSt.map(s => ring(s, 0.022, 0.13)), [1, 2, 4, 5]), ab = abdomen();
    return {
      cara: g.mesh(body.sides), caraFace: g.mesh(body.front), caraBand: g.mesh([...band.sides, ...band.front]),
      abBase: g.mesh(ab.base), abSaddle: g.mesh(ab.saddle), abBand: g.mesh(ab.band), abSpots: g.mesh(ab.spots),
    };
  })());

  // ---- the plain robot look (used only when look.js is not loaded) ----
  YS.spiderParts = (g, spider, R, opts = {}) => {
    const P = YS.palette, f = spider.frameOf(R), M = YS.spiderMeshes(g), out = [];
    const metal = opts.metal || P.metal, accent = opts.accent || P.orange;
    const eyeC = opts.eye || P.eye, eyeE = opts.eyeGlow ?? (0.25 + 0.75 * spider.st.tone);
    out.push([M.cara, inFrame(f, [1, 1, 1], [0, 0, 0]), metal, { spec: 1 }]);
    out.push([M.caraFace, inFrame(f, [1, 1, 1], [0, 0, 0]), P.dark, { spec: 0.8 }]);
    out.push([M.caraBand, inFrame(f, [1, 1, 1], [0, 0, 0]), accent, { spec: 0.6 }]);
    const ab = () => inFrame(f, ABDO.s, ABDO.c);
    out.push([M.abBase, ab(), metal, { spec: 1 }], [M.abSaddle, ab(), accent, { spec: 0.6 }], [M.abSpots, ab(), P.dark, { spec: 0.6 }], [M.abBand, ab(), P.white, { spec: 0.3 }]);
    const squint = opts.squint || 0;
    for (const [x, y, r] of [EYES.AME, EYES.ALE]) for (const s of [-1, 1])
      out.push([M.ico1, inFrame(f, [r, r * (1 - 0.7 * squint), r * 0.45], [s * x, y, FACE_Z]), eyeC, { e: eyeE }]);
    if (opts.fang) {
      const a = opts.fang, base = add(f.o, add(mul(f.z, FACE_Z - 0.02), mul(f.y, -0.3)));
      const tip = add(base, add(mul(f.z, 0.15 + 0.55 * a), mul(f.y, -0.05 * a)));
      out.push([M.hex, seg(base, tip, 0.035), P.joint, { spec: 1 }]);
    }
    for (const L of spider.legs) {
      const h = R[L.hip], k = R[L.knee], a = R[L.ankle], ft = R[L.foot];
      out.push([M.ico0, ball(h, .16), P.joint, { spec: 1 }]);
      out.push([M.hex, seg(h, k, 0.12), metal, { spec: 1 }]);
      out.push([M.ico0, ball(k, .13), P.joint, { spec: 1 }]);
      out.push([M.hex, seg(k, a, 0.1), accent, { spec: 0.6 }]);
      out.push([M.ico0, ball(a, .11), P.joint, { spec: 1 }]);
      out.push([M.hex, seg(a, ft, 0.075), P.dark, { spec: 0.8 }]);
      out.push([M.ico0, ball(ft, .1), P.dark, { spec: 0.8 }]);
    }
    return out;
  };
})(globalThis.YS = globalThis.YS || {});
