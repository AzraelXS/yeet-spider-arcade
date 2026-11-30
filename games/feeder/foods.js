// Feed the spider · the snack menu. Each food: what the spider thinks (taste), how full it gets,
// what it says when it hates it, and how it looks (drawn in the prop's frame, s = shrink while eaten).
// Want a new snack? Add an entry here: taste is 'love' | 'yuck' | 'spicy' | 'sugar'.
// This is a pool: the tray shows a random handful (one per slot), so the menu can grow past the tray size.
(function (root) {
  const { inFrame, add, mul } = root.YS.math;
  // draw helper: mesh scaled and offset in a frame, all multiplied by s. `long` swaps x/y so prisms lie along x:
  // size and off are both given in the mesh's own axes (y = along the prism), so pieces stay lined up end to end.
  // The 0.08 lift is always along the prop's up (f.y), which is fr.x when lying down.
  const piece = (g, f, s, mesh, size, off, col, o = {}, long = false) => {
    const fr = long ? { o: f.o, x: f.y, y: f.x, z: f.z } : f;
    return [g.M[mesh], inFrame(fr, size.map(v => v * s), [off[0] * s + (long ? 0.08 : 0), off[1] * s + (long ? 0 : 0.08), off[2] * s + 0.08]), col, o];
  };
  // like piece, but the shape is tilted by `ang` radians in the frame's x-y plane (for curves and slopes).
  // Prisms and cones run along their local y, so a rod pointing at angle a (from +x) uses ang = a - 90deg.
  const tilt = (g, f, s, mesh, size, off, ang, col, o = {}) => {
    const c = Math.cos(ang), sn = Math.sin(ang);
    const x = add(mul(f.x, c), mul(f.y, sn)), y = add(mul(f.x, -sn), mul(f.y, c));
    const o2 = add(f.o, add(add(mul(f.x, off[0] * s), mul(f.y, off[1] * s + 0.08)), mul(f.z, off[2] * s + 0.08)));
    return [g.M[mesh], inFrame({ o: o2, x, y, z: f.z }, size.map(v => v * s), [0, 0, 0]), col, o];
  };
  // a gable-roof wedge (triangle in x-y, extruded along z) for carton tops; built once per renderer
  const wedge = g => g.M.wedge || (g.M.wedge = g.mesh([
    [[-.5, -.5, .5], [.5, -.5, .5], [0, .5, .5]], [[-.5, -.5, -.5], [0, .5, -.5], [.5, -.5, -.5]],
    [[-.5, -.5, -.5], [.5, -.5, -.5], [.5, -.5, .5]], [[-.5, -.5, -.5], [.5, -.5, .5], [-.5, -.5, .5]],
    [[-.5, -.5, -.5], [-.5, -.5, .5], [0, .5, .5]], [[-.5, -.5, -.5], [0, .5, .5], [0, .5, -.5]],
    [[.5, -.5, -.5], [0, .5, -.5], [0, .5, .5]], [[.5, -.5, -.5], [0, .5, .5], [.5, -.5, .5]]]));
  const C = {
    battery: [1, 0.46, 0.1], black: [0.1, 0.1, 0.12], steel: [0.72, 0.75, 0.8], chili: [0.9, 0.14, 0.1], flame: [1, 0.82, 0.2],
    jelly: [0.35, 1, 0.85], can: [0.2, 0.55, 0.42], fly: [0.07, 0.07, 0.08], wing: [0.75, 0.88, 1], green: [0.15, 0.45, 0.16], stem: [0.55, 0.75, 0.35],
    shrimp: [1, 0.5, 0.36], shrimpPale: [1, 0.74, 0.6], shrimpTail: [0.92, 0.3, 0.2],
    carton: [0.95, 0.96, 0.98], milkBlue: [0.2, 0.45, 0.95], cap: [0.95, 0.3, 0.25],
    grape: [0.48, 0.14, 0.78], grapeLight: [0.72, 0.42, 0.98], stick: [0.86, 0.7, 0.45], sugar: [1, 0.95, 1],
  };
  const D = Math.PI / 180;
  // glow jelly follows the arcade web colour (YS.look); plain cyan without the look module
  const jellyWeb = () => (root.YS.look ? root.YS.look.current.web : null);
  const jellyCol = (phase, t) => { const v = jellyWeb(), L = root.YS.look; return v && L ? (v === 'rainbow' ? L.hsv((t || 0) * 0.18 + phase, 0.8, 1) : L.colour(v)) : C.jelly; };
  const jellyName = () => { const v = jellyWeb(), L = root.YS.look; return v && L && L.NAMES[v] ? `${L.NAMES[v]} glow jelly` : 'Glow jelly'; };
  root.jellyCol = jellyCol;
  // shrimp: a curled C of shell segments (head at the top right, tail fan at the bottom), lying on its side
  function shrimp(g, f, s) {
    const out = [], R0 = 0.2, cy = 0.02, N = 7;
    const at = (th, r = R0) => [Math.cos(th) * r, cy + Math.sin(th) * r];
    for (let k = 0; k < N; k++) {
      const th = (70 + k * 36) * D, [x, y] = at(th), taper = 1 - k * 0.075;
      out.push(tilt(g, f, s, 'ico1', [0.11, 0.085 * taper, 0.09 * taper], [x, y, 0], th + 90 * D, k % 2 ? C.shrimpPale : C.shrimp, { spec: 0.5 }));
      if (k >= 1 && k <= 4) for (const z of [-0.045, 0.045]) { // little legs on the inside of the curl
        const [lx, ly] = at(th, R0 - 0.1);
        out.push(tilt(g, f, s, 'hex', [0.012, 0.08, 0.012], [lx, ly, z], th - 90 * D, C.shrimpPale));
      }
    }
    const tTh = 302 * D, [tx, ty] = at(tTh, R0 - 0.01); // tail fan
    for (const z of [-0.06, 0, 0.06]) out.push(tilt(g, f, s, 'ico0', [0.12, 0.025, 0.055], [tx + 0.03, ty - 0.04, z], tTh + 70 * D, C.shrimpTail, { spec: 0.4 }));
    const hd = [Math.sin(70 * D), -Math.cos(70 * D)], [hx, hy] = at(70 * D); // the way the face points
    for (const z of [-0.06, 0.06]) out.push(piece(g, f, s, 'ico0', [0.032, 0.032, 0.032], [hx + hd[0] * 0.06, hy + hd[1] * 0.06 + 0.04, z], C.black, { spec: 1 }));
    for (const [a, z] of [[25, -0.03], [42, 0.03]]) { // feelers, swept up and forward
      const L = 0.36, ang = a * D;
      out.push(tilt(g, f, s, 'hex', [0.011, L, 0.011], [hx + hd[0] * 0.07 + Math.cos(ang) * L / 2, hy + hd[1] * 0.07 + Math.sin(ang) * L / 2, z], ang - 90 * D, C.shrimpPale));
    }
    return out;
  }
  // milk carton: white box, blue label band with a white drop, gable roof, sealed fin and a little red cap
  function milk(g, f, s) {
    wedge(g);
    return [
      piece(g, f, s, 'box', [0.28, 0.4, 0.28], [0, 0.02, 0], C.carton, { spec: 0.4 }),
      piece(g, f, s, 'box', [0.29, 0.16, 0.29], [0, 0.0, 0], C.milkBlue, { spec: 0.4 }),
      piece(g, f, s, 'ico0', [0.045, 0.055, 0.02], [0, 0.0, 0.145], C.carton, { e: 0.3 }),
      piece(g, f, s, 'ico0', [0.045, 0.055, 0.02], [0, 0.0, -0.145], C.carton, { e: 0.3 }),
      piece(g, f, s, 'wedge', [0.28, 0.14, 0.28], [0, 0.29, 0], C.carton, { spec: 0.4 }),
      piece(g, f, s, 'box', [0.03, 0.06, 0.28], [0, 0.39, 0], C.carton, { spec: 0.4 }),
      tilt(g, f, s, 'hex', [0.035, 0.03, 0.035], [0.085, 0.3, 0.07], -45 * D, C.cap, { spec: 0.6 }),
    ];
  }
  // grape popsicle: a flat slab lying on its side with a stepped (low-poly) rounded tip, frosty stripes,
  // a few sugar sparkles and a wooden stick out the back
  function popsicle(g, f, s) {
    return [
      piece(g, f, s, 'box', [0.34, 0.09, 0.22], [0.06, 0, 0], C.grape, { spec: 0.7 }),
      piece(g, f, s, 'box', [0.06, 0.085, 0.16], [0.26, 0, 0], C.grape, { spec: 0.7 }),
      piece(g, f, s, 'box', [0.03, 0.08, 0.09], [0.3, 0, 0], C.grape, { spec: 0.7 }),
      piece(g, f, s, 'box', [0.26, 0.095, 0.035], [0.07, 0, 0.055], C.grapeLight, { spec: 0.9 }),
      piece(g, f, s, 'box', [0.18, 0.095, 0.03], [0.03, 0, -0.06], C.grapeLight, { spec: 0.9 }),
      piece(g, f, s, 'box', [0.24, 0.025, 0.07], [-0.21, 0, 0], C.stick, { spec: 0.15 }),
      piece(g, f, s, 'ico0', [0.025, 0.025, 0.025], [0.16, 0.05, -0.02], C.sugar, { e: 0.8 }),
      piece(g, f, s, 'ico0', [0.02, 0.02, 0.02], [-0.02, 0.05, 0.08], C.sugar, { e: 0.8 }),
      piece(g, f, s, 'ico0', [0.02, 0.02, 0.02], [0.24, 0.045, 0.05], C.sugar, { e: 0.8 }),
    ];
  }
  root.FOODS = [
    { id: 'battery', name: 'Battery', taste: 'love', belly: 20, draw: (g, f, s) => [
      piece(g, f, s, 'oct', [0.17, 0.6, 0.17], [0, 0.05, 0], C.battery, { spec: 0.7 }, true),
      piece(g, f, s, 'oct', [0.175, 0.2, 0.175], [0, -0.15, 0], C.black, { spec: 0.6 }, true),
      piece(g, f, s, 'hex', [0.07, 0.1, 0.07], [0, 0.4, 0], C.steel, { spec: 1 }, true)] },
    { id: 'bolt', name: 'Bolt', taste: 'love', belly: 15, draw: (g, f, s) => [
      piece(g, f, s, 'hex', [0.2, 0.12, 0.2], [0, -0.28, 0], C.steel, { spec: 1 }, true),
      piece(g, f, s, 'hex', [0.08, 0.55, 0.08], [0, 0.05, 0], C.steel, { spec: 1 }, true)] },
    // glow jelly is what spider webs are spun from, so it comes in the web's colour (arcade lore).
    // Rainbow web = a layered rainbow jelly mould whose colour bands flow upward.
    { id: 'jelly', get name() { return jellyName(); }, taste: 'love', belly: 25, draw: (g, f, s) => {
      const t = performance.now() / 1000, wob = 1 + Math.sin(t * 6) * 0.06, v = jellyWeb();
      if (v !== 'rainbow') return [
        piece(g, f, s, 'ico1', [0.27 * wob, 0.22 / wob, 0.27 * wob], [0, 0.04, 0], jellyCol(0), { e: 0.55, spec: 1 }),
        piece(g, f, s, 'ico0', [0.12, 0.1, 0.12], [0.05, 0.06, 0.04], [1, 1, 1], { e: 0.8 })];
      const out = [], N = 6, Hh = 0.36, base = -0.13;
      for (let k = 0; k < N; k++) { // stepped dome: each slice a hue, narrower toward the top
        const y0 = k / N, r = 0.29 * Math.sqrt(1 - Math.pow((k + 0.5) / N, 2) * 0.85) * wob;
        out.push(piece(g, f, s, 'ring', [r, Hh / N * 1.02 / wob, r], [0, base + (y0 + 0.5 / N) * Hh / wob, 0], jellyCol(-k / N * 0.85, t), { e: 0.6, spec: 1 }));
      }
      out.push(piece(g, f, s, 'ico0', [0.07, 0.05, 0.07], [0.07, base + Hh * 0.85, 0.1], [1, 1, 1], { e: 0.9 })); // shine
      out.push(piece(g, f, s, 'ico1', [0.05, 0.05, 0.05], [0, base + Hh / wob + 0.03, 0], [1, 1, 1], { e: 1 })); // sparkle on top
      return out;
    } },
    { id: 'oilcan', name: 'Oil can', taste: 'love', belly: 30, draw: (g, f, s) => [
      piece(g, f, s, 'box', [0.36, 0.4, 0.28], [0, 0.04, 0], C.can, { spec: 0.6 }),
      piece(g, f, s, 'box', [0.38, 0.06, 0.3], [0, 0.26, 0], C.steel, { spec: 1 }),
      piece(g, f, s, 'cone', [0.07, 0.3, 0.07], [0.12, 0.4, 0], C.steel, { spec: 1 })] },
    { id: 'chili', name: 'Spicy battery', taste: 'spicy', belly: 25, draw: (g, f, s) => [
      piece(g, f, s, 'oct', [0.17, 0.6, 0.17], [0, 0.05, 0], C.chili, { spec: 0.7 }, true),
      piece(g, f, s, 'oct', [0.18, 0.12, 0.18], [0, 0.05, 0], C.flame, { e: 0.4 }, true),
      piece(g, f, s, 'hex', [0.07, 0.1, 0.07], [0, 0.4, 0], C.steel, { spec: 1 }, true)] },
    { id: 'fly', name: 'Fly', taste: 'yuck', line: 'Ew, organic!', draw: (g, f, s) => [
      piece(g, f, s, 'ico1', [0.17, 0.13, 0.24], [0, 0.03, 0], C.fly, { spec: 0.5 }),
      piece(g, f, s, 'ico0', [0.11, 0.1, 0.1], [0, 0.05, 0.25], C.fly, { spec: 0.5 }),
      piece(g, f, s, 'ico0', [0.05, 0.05, 0.05], [0.06, 0.08, 0.32], [0.8, 0.1, 0.1], { spec: 1 }),
      piece(g, f, s, 'ico0', [0.05, 0.05, 0.05], [-0.06, 0.08, 0.32], [0.8, 0.1, 0.1], { spec: 1 }),
      piece(g, f, s, 'box', [0.32, 0.02, 0.14], [0.2, 0.14, -0.02], C.wing, { e: 0.3 }),
      piece(g, f, s, 'box', [0.32, 0.02, 0.14], [-0.2, 0.14, -0.02], C.wing, { e: 0.3 })] },
    { id: 'broccoli', name: 'Broccoli', taste: 'yuck', line: 'Yuck, a tiny tree!', draw: (g, f, s) => [
      piece(g, f, s, 'hex', [0.08, 0.3, 0.08], [0, -0.06, 0], C.stem, { spec: 0.2 }),
      piece(g, f, s, 'ico0', [0.17, 0.15, 0.17], [0, 0.16, 0], C.green, { spec: 0.2 }),
      piece(g, f, s, 'ico0', [0.13, 0.12, 0.13], [0.13, 0.1, 0.05], C.green, { spec: 0.2 }),
      piece(g, f, s, 'ico0', [0.13, 0.12, 0.13], [-0.12, 0.11, -0.04], C.green, { spec: 0.2 })] },
    { id: 'shrimp', name: 'Shrimp', taste: 'yuck', line: 'Ew, a sea bug!', draw: shrimp },
    { id: 'milk', name: 'Milk carton', taste: 'yuck', line: 'Ew, it came out of a cow!', draw: milk },
    { id: 'popsicle', name: 'Grape popsicle', taste: 'sugar', belly: 15, draw: popsicle },
  ];
})(globalThis);
