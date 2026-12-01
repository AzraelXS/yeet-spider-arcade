// Spider crossing · vehicles: blocky low-poly cars, vans, trucks, buses, a train, roadside junk, and floating junk rafts.
// A model is a list of parts in its own frame: x along its length (front = +x), y up (ground at 0), z across.
// Part shapes: 'box' (size s), 'cyl' (prism radius r, height h), 'cone' (h < 0 points down), 'ico' (radius r),
// 'wheel' (an octagon rolling along x). YS.cross.draw puts a model in the world facing +x (dir 1) or -x (dir -1).
(function (YS) {
  const { model } = YS.math, P = YS.palette;
  const C = {
    glass: [0.15, 0.24, 0.36], tyre: [0.07, 0.07, 0.08], hub: [0.6, 0.64, 0.68], head: [1, 0.93, 0.62], tail: [1, 0.14, 0.1],
    dark: P.dark, chrome: [0.82, 0.84, 0.87], white: [0.9, 0.92, 0.94], taxi: [1, 0.8, 0.12], bus: [1, 0.66, 0.1],
    fire: [0.86, 0.12, 0.1], bin: [0.2, 0.42, 0.3], cream: [1, 0.86, 0.9], pink: [1, 0.45, 0.68], wafer: [0.86, 0.62, 0.32],
    cardboard: [0.66, 0.48, 0.3], cone: [1, 0.42, 0.08], sofa: [0.5, 0.3, 0.72], rail: [0.36, 0.4, 0.46], loco: P.orange,
  };
  const PAINTS = [[0.9, 0.2, 0.18], [0.18, 0.45, 0.9], [0.12, 0.72, 0.66], [0.98, 0.78, 0.15], [0.62, 0.34, 0.88], [0.5, 0.82, 0.25], [0.9, 0.92, 0.95], [1, 0.52, 0.16], [0.95, 0.42, 0.62]];
  const pick = a => a[Math.floor(Math.random() * a.length)];

  // ---- part helpers (e = half extents, for the collision box) ----
  const box = (x, y, z, sx, sy, sz, col, o = { spec: 0.5 }) => ({ m: 'box', c: [x, y, z], s: [sx, sy, sz], e: [sx / 2, sy / 2, sz / 2], col, o });
  const cyl = (x, y, z, r, h, col, o = { spec: 0.5 }, m = 'oct') => ({ m, c: [x, y, z], s: [r, h, r], e: [r, Math.abs(h) / 2, r], col, o });
  const cone = (x, y, z, r, h, col, o = { spec: 0.3 }) => ({ m: 'cone', c: [x, y, z], s: [r, h, r], e: [r, Math.abs(h) / 2, r], col, o });
  const ico = (x, y, z, r, col, o = { spec: 0.4 }) => ({ m: 'ico1', c: [x, y, z], s: [r, r, r], e: [r, r, r], col, o });
  const wheel = (x, z, r, w = 0.36) => ({ m: 'wheel', c: [x, r, z], r, w, e: [r, r, w / 2] });
  const wheels = (xs, z, r, w) => xs.flatMap(x => [wheel(x, z, r, w), wheel(x, -z, r, w)]);
  // headlights at the front (+x), tail lights at the back, bumpers both ends
  const lights = (xf, xb, y, z, W) => [
    box(xf + 0.03, y, z, 0.06, 0.2, 0.4, C.head, { e: 1 }), box(xf + 0.03, y, -z, 0.06, 0.2, 0.4, C.head, { e: 1 }),
    box(xb - 0.03, y, z, 0.06, 0.18, 0.34, C.tail, { e: 0.8 }), box(xb - 0.03, y, -z, 0.06, 0.18, 0.34, C.tail, { e: 0.8 }),
    box(xf, y - 0.3, 0, 0.14, 0.24, W + 0.04, C.dark), box(xb, y - 0.3, 0, 0.14, 0.24, W + 0.04, C.dark),
  ];

  // ---- vehicles ----
  function car(paint = pick(PAINTS), taxi = false) {
    const parts = [
      box(0, 0.72, 0, 3.6, 0.62, 2.1, paint, { spec: 0.8 }),
      box(-0.25, 1.33, 0, 2.0, 0.6, 1.86, paint, { spec: 0.8 }),
      box(-0.25, 1.32, 0, 2.06, 0.42, 1.92, C.glass, { spec: 1 }),          // window band poking out of the cabin
      ...lights(1.8, -1.8, 0.85, 0.68, 2.1),
      ...wheels([1.15, -1.15], 0.98, 0.4),
    ];
    if (taxi) parts.push(box(-0.25, 1.76, 0, 0.6, 0.26, 0.9, C.taxi, { e: 0.6 }), box(0, 0.88, 0, 3.62, 0.12, 2.12, C.dark));
    return { kind: taxi ? 'taxi' : 'car', parts };
  }
  function icecream() {
    return { kind: 'icecream', parts: [
      box(0, 1.3, 0, 4.4, 1.8, 2.2, C.cream, { spec: 0.6 }),
      box(1.99, 1.75, 0, 0.44, 0.62, 2.06, C.glass, { spec: 1 }),          // windscreen
      box(-0.5, 1.55, 0, 1.9, 0.72, 2.24, C.glass, { spec: 1 }),           // serving hatch
      box(-0.5, 2.02, 0, 2.1, 0.14, 2.5, C.pink),                            // awning
      cone(-0.5, 2.78, 0, 0.55, -1.1, C.wafer),                              // giant cone on the roof
      ico(-0.5, 3.4, 0, 0.6, C.pink), ico(-0.5, 3.95, 0, 0.18, C.tail),
      ...lights(2.2, -2.2, 0.85, 0.7, 2.2),
      ...wheels([1.4, -1.4], 1.0, 0.42),
    ] };
  }
  function truck(paint = pick(PAINTS), cargo = C.white) {
    return { kind: 'truck', parts: [
      box(0, 0.62, 0, 6.6, 0.3, 2.0, C.dark),
      box(2.45, 1.45, 0, 1.7, 1.9, 2.3, paint, { spec: 0.8 }),
      box(2.95, 1.95, 0, 0.72, 0.62, 2.34, C.glass, { spec: 1 }),
      box(-0.85, 1.75, 0, 4.8, 2.5, 2.4, cargo, { spec: 0.4 }),
      box(-0.85, 1.35, 0, 4.82, 0.3, 2.42, paint),
      ...lights(3.3, -3.25, 0.9, 0.75, 2.3),
      ...wheels([2.4, -1.6, -2.6], 1.0, 0.48, 0.4),
    ] };
  }
  function garbage() { // a bin lorry with junk sticking out of the top
    const g = truck(C.bin, [0.28, 0.55, 0.36]); g.kind = 'garbage';
    g.parts.push(box(-1.6, 3.15, 0.3, 0.8, 0.5, 0.7, C.cardboard), cyl(-0.4, 3.1, -0.4, 0.32, 0.5, C.tyre, {}, 'ring'),
      box(-2.4, 3.1, -0.2, 0.5, 0.4, 0.5, PAINTS[4]), ico(0.4, 3.05, 0.3, 0.3, PAINTS[5]));
    return g;
  }
  function fire() { // red engine, ladder on top, flashing light bar
    const parts = [
      box(0, 0.62, 0, 6.6, 0.3, 2.0, C.dark),
      box(2.45, 1.45, 0, 1.7, 1.9, 2.3, C.fire, { spec: 0.9 }),
      box(2.95, 1.95, 0, 0.72, 0.62, 2.34, C.glass, { spec: 1 }),
      box(-0.85, 1.35, 0, 4.8, 1.7, 2.4, C.fire, { spec: 0.9 }),
      box(-0.85, 1.05, 0, 4.82, 0.16, 2.42, C.chrome, { spec: 1 }),
      box(-0.6, 2.35, 0.45, 5.4, 0.12, 0.12, C.chrome, { spec: 1 }), box(-0.6, 2.35, -0.45, 5.4, 0.12, 0.12, C.chrome, { spec: 1 }),
      ...[-3, -2.2, -1.4, -0.6, 0.2, 1.0, 1.8].map(x => box(x, 2.35, 0, 0.1, 0.08, 0.9, C.chrome, { spec: 1 })),
      ...lights(3.3, -3.25, 0.9, 0.75, 2.3),
      ...wheels([2.4, -1.6, -2.6], 1.0, 0.48, 0.4),
    ];
    parts.push({ ...box(2.45, 2.5, 0.5, 0.4, 0.2, 0.5, [0.25, 0.45, 1]), blink: 0 }, { ...box(2.45, 2.5, -0.5, 0.4, 0.2, 0.5, [1, 0.2, 0.15]), blink: 0.5 });
    return { kind: 'fire', parts };
  }
  function bus(paint = Math.random() < 0.6 ? C.bus : pick(PAINTS)) {
    return { kind: 'bus', parts: [
      box(0, 1.7, 0, 8.4, 2.6, 2.5, paint, { spec: 0.7 }),
      box(-0.3, 2.25, 0, 7.2, 0.8, 2.54, C.glass, { spec: 1 }),
      box(4.05, 2.0, 0, 0.32, 1.5, 2.36, C.glass, { spec: 1 }),
      box(0, 1.2, 0, 8.42, 0.2, 2.52, C.white),
      box(4.21, 2.78, 0, 0.04, 0.3, 1.6, [1, 0.72, 0.2], { e: 1 }),       // destination sign
      ...lights(4.2, -4.2, 0.95, 0.85, 2.5),
      ...wheels([2.9, -2.9], 1.1, 0.52, 0.4),
    ] };
  }
  // a train: a locomotive and n-1 carriages, centred on x = 0
  function train(n = 4) {
    const L = 7, G = 0.5, total = n * L + (n - 1) * G, parts = [];
    for (let i = 0; i < n; i++) {
      const x = total / 2 - L / 2 - i * (L + G), loco = i === 0, col = loco ? C.loco : [0.3, 0.42, 0.6];
      parts.push(box(x, 1.85, 0, L, 2.5, 2.7, col, { spec: 0.7 }), box(x, 3.18, 0, L - 0.3, 0.2, 2.4, C.rail, { spec: 0.6 }),
        box(x, 0.45, 0, L - 1, 0.3, 2.2, C.dark), ...wheels([x + 2.4, x - 2.4], 1.0, 0.35, 0.3));
      if (loco) parts.push(box(x + 0.3, 2.35, 0, L - 0.4, 0.7, 2.74, C.glass, { spec: 1 }), box(x + L / 2, 1.2, 0, 0.1, 0.4, 2.4, C.dark),
        box(x + L / 2 + 0.03, 1.75, 0, 0.06, 0.35, 0.7, C.head, { e: 1 }), box(x + L / 2 + 0.03, 2.5, 0, 0.06, 0.9, 2.2, C.glass, { spec: 1 }));
      else parts.push(box(x, 2.35, 0, L - 0.8, 0.7, 2.74, C.glass, { spec: 1 }));
    }
    return { kind: 'train', parts };
  }

  // ---- roadside junk (fits a 2.4 x 2.4 cell footprint) ----
  const JUNK = {
    bins: () => [cyl(-0.45, 0.75, 0.2, 0.62, 1.5, C.bin), cyl(-0.45, 1.56, 0.2, 0.68, 0.12, C.dark), cyl(0.7, 0.6, -0.3, 0.5, 1.2, [0.3, 0.36, 0.5]), cyl(0.7, 1.26, -0.3, 0.55, 0.12, C.dark)],
    tyres: () => [0, 1, 2].map(i => cyl(0, 0.2 + 0.38 * i, 0, 0.95, 0.36, C.tyre, { spec: 0.3 }, 'ring')).concat([cyl(0, 1.0, 0, 0.45, 0.04, [0.02, 0.02, 0.02], {}, 'ring')]),
    cones: () => [[-0.75, -0.2], [0.75, 0.25], [0, 0.6]].flatMap(([x, z]) => [box(x, 0.05, z, 0.8, 0.1, 0.8, C.cone), cone(x, 0.55, z, 0.36, 0.9, C.cone, { spec: 0.4 }), cyl(x, 0.6, z, 0.2, 0.14, C.white, { spec: 0.4 }, 'ring')]),
    boxes: () => [box(-0.4, 0.6, 0.25, 1.2, 1.2, 1.2, C.cardboard, { spec: 0.1 }), box(0.55, 0.45, -0.4, 0.9, 0.9, 0.9, C.cardboard, { spec: 0.1 }), box(-0.2, 1.6, 0.1, 0.8, 0.8, 0.8, [0.72, 0.55, 0.36], { spec: 0.1 }), box(-0.4, 1.21, 0.25, 0.25, 0.02, 1.22, [0.86, 0.78, 0.6])],
    fridge: () => [box(0, 1.1, 0, 1.3, 2.2, 1.2, C.white, { spec: 0.8 }), box(0, 1.35, 0.61, 1.26, 0.04, 0.02, C.dark), box(0.45, 0.85, 0.63, 0.08, 0.5, 0.06, C.chrome, { spec: 1 }), box(0.45, 1.7, 0.63, 0.08, 0.3, 0.06, C.chrome, { spec: 1 })],
    sofa: () => [box(0, 0.45, 0.1, 2.4, 0.5, 1.1, C.sofa, { spec: 0.15 }), box(0, 0.95, -0.4, 2.4, 0.8, 0.3, C.sofa, { spec: 0.15 }), box(-1.1, 0.8, 0.1, 0.3, 0.4, 1.1, C.sofa, { spec: 0.15 }), box(1.1, 0.8, 0.1, 0.3, 0.4, 1.1, C.sofa, { spec: 0.15 }), box(0.5, 0.75, 0.25, 0.9, 0.12, 0.7, [0.6, 0.4, 0.8], { spec: 0.15 })],
  };
  const junk = kind => ({ kind, parts: JUNK[kind]() });

  // ---- floating junk to ride across a river: y = 0 is the water line, `deck` is the height you stand on ----
  // Things above the deck (a duck's head) are for looks only: the physics box stops at the deck.
  const WOOD = [0.62, 0.45, 0.28], WOOD2 = [0.48, 0.34, 0.2], YEL = [1, 0.84, 0.15];
  const FLOATS = { // ~12.5 long (three hops' worth) and ~3.3 across: the spider's legs span ~4.6 x 4
    pallet: () => { const L = 12.6, p = [box(0, 0.08, 1.2, L, 0.22, 0.32, WOOD2), box(0, 0.08, -1.2, L, 0.22, 0.32, WOOD2), box(0, 0.08, 0, L, 0.22, 0.32, WOOD2)];
      for (let x = -L / 2 + 0.3; x < L / 2; x += 0.75) p.push(box(x, 0.27, 0, 0.55, 0.16, 3.3, WOOD, { spec: 0.1 }));
      return { deck: 0.35, parts: p }; },
    doors: () => ({ deck: 0.28, parts: [-3.15, 3.15].flatMap((x, i) => { const c = i ? [0.78, 0.3, 0.25] : [0.25, 0.5, 0.78], h = c.map(v => Math.min(1, v + 0.1));
      return [box(x, 0.12, 0, 6.2, 0.32, 3.3, c, { spec: 0.3 }), box(x - 1.45, 0.29, 0, 2.5, 0.02, 2.5, h, { spec: 0.3 }), box(x + 1.45, 0.29, 0, 2.5, 0.02, 2.5, h, { spec: 0.3 }),
        ico(x + 2.75, 0.36, 1.2, 0.12, [0.85, 0.72, 0.3], { spec: 1 })]; }) }),
    mattress: () => ({ deck: 0.5, parts: [box(0, 0.2, 0, 12, 0.6, 3.4, [0.94, 0.95, 0.97], { spec: 0.15 }),
      ...[-1.2, -0.6, 0, 0.6, 1.2].map(z => box(0, 0.505, z, 12.02, 0.02, 0.16, [0.4, 0.55, 0.9], { spec: 0.15 }))] }),
    duck: () => ({ deck: 0.62, parts: [box(-0.5, 0.22, 0, 9.6, 0.8, 3.3, YEL, { spec: 0.6 }), box(-5.5, 0.5, 0, 0.6, 0.7, 1.6, YEL, { spec: 0.6 }),
      ico(3.6, 1.35, 0, 0.95, YEL, { spec: 0.6 }), box(4.6, 1.25, 0, 0.6, 0.22, 0.75, [1, 0.5, 0.1], { spec: 0.5 }),
      ico(4.15, 1.6, 0.58, 0.13, C.dark, { spec: 1 }), ico(4.15, 1.6, -0.58, 0.13, C.dark, { spec: 1 })] }),
    tubes: () => ({ deck: 0.4, parts: [-4.65, -1.55, 1.55, 4.65].flatMap(x => [cyl(x, 0.1, 0, 1.6, 0.6, C.tyre, { spec: 0.4 }, 'ring'), cyl(x, 0.41, 0, 0.7, 0.02, [0.12, 0.3, 0.5], {}, 'ring')])
      .concat([box(0, 0.32, 0, 10.5, 0.08, 0.5, WOOD2)]) }),
    crates: () => ({ deck: 0.65, parts: [-5, -2.5, 0, 2.5, 5].flatMap((x, i) => [box(x, 0.2, 0, 2.4, 0.9, 3.2, i % 2 ? WOOD : WOOD2, { spec: 0.1 }),
      box(x, 0.66, 0, 2.42, 0.03, 0.3, WOOD2), box(x, 0.66, 0, 0.3, 0.03, 3.22, WOOD2)]) }),
  };
  const raft = kind => { const m = FLOATS[kind](); m.kind = kind; return m; };

  // local bounds of a model, and its world box at (x, z) facing dir (wheels left out below `clear`, so feet slip under)
  function bounds(m) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const p of m.parts) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p.c[a] - p.e[a]); hi[a] = Math.max(hi[a], p.c[a] + p.e[a]); }
    m.lo = lo; m.hi = hi; m.len = hi[0] - lo[0]; m.w = hi[2] - lo[2]; m.h = hi[1];
    return m;
  }
  function placeBox(b, m, x, z, dir, clear = 0) {
    b.min[0] = dir > 0 ? x + m.lo[0] : x - m.hi[0]; b.max[0] = dir > 0 ? x + m.hi[0] : x - m.lo[0];
    b.min[2] = dir > 0 ? z + m.lo[2] : z - m.hi[2]; b.max[2] = dir > 0 ? z + m.hi[2] : z - m.lo[2];
    b.min[1] = Math.max(m.lo[1], clear); b.max[1] = m.hi[1];
    return b;
  }

  // push draw items for model m at (x, z) facing dir; roll = distance travelled (spins the wheels), t = time (blinkers),
  // y = height of the model's ground (or water) line
  function draw(g, out, m, x, z, dir = 1, roll = 0, t = 0, y = 0) {
    for (const p of m.parts) {
      const cx = x + dir * p.c[0], cy = y + p.c[1], cz = z + dir * p.c[2];
      if (p.m === 'wheel') {
        const a = -roll / p.r, ca = Math.cos(a), sa = Math.sin(a);
        out.push([g.M.oct, model([p.r * ca, p.r * sa, 0], [0, 0, p.w], [-p.r * sa, p.r * ca, 0], [cx, cy, cz]), C.tyre, { spec: 0.3 }]);
        const h = p.r * 0.55;
        out.push([g.M.hex, model([h * ca, h * sa, 0], [0, 0, p.w + 0.04], [-h * sa, h * ca, 0], [cx, cy, cz]), C.hub, { spec: 1 }]);
        continue;
      }
      let col = p.col, o = p.o;
      if (p.blink !== undefined) { const on = (t * 3 + p.blink) % 1 < 0.5; col = on ? p.col : p.col.map(v => v * 0.35); o = { e: on ? 1 : 0.15 }; }
      out.push([p.m === 'cyl' ? g.M.oct : g.M[p.m], model([p.s[0], 0, 0], [0, p.s[1], 0], [0, 0, p.s[2]], [cx, cy, cz]), col, o]);
    }
    return out;
  }

  const VEHICLES = { car: () => car(), taxi: () => car(C.taxi, true), icecream, truck: () => truck(), garbage, fire, bus: () => bus() };
  YS.cross = {
    C, PAINTS, VEHICLES, JUNK_KINDS: Object.keys(JUNK), FLOAT_KINDS: Object.keys(FLOATS), draw, placeBox,
    vehicle: kind => bounds(VEHICLES[kind]()), train: n => bounds(train(n)), junk: kind => bounds(junk(kind)), raft: kind => bounds(raft(kind)),
  };
})(globalThis.YS = globalThis.YS || {});
