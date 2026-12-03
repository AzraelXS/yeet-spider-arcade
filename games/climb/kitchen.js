// climb · kitchen: the level. Every shape is both what you see and what you stick to.
(function (YS) {
  const X = 30, Z = 22, H = 32, W = 2;
  const C = {
    floor: [0.5, 0.42, 0.34], wall: [0.42, 0.52, 0.55], ceil: [0.6, 0.6, 0.57], cab: [0.28, 0.4, 0.44], top: [0.74, 0.71, 0.66], wood: [0.5, 0.31, 0.18],
    steel: [0.6, 0.64, 0.68], red: [0.78, 0.2, 0.16], yellow: [0.95, 0.75, 0.2], orange: [1, 0.5, 0.12], green: [0.4, 0.62, 0.25], dark: [0.15, 0.16, 0.18], cream: [0.9, 0.86, 0.76], blue: [0.25, 0.42, 0.7],
  };
  const box = (x0, y0, z0, x1, y1, z1, c, o) => ({ type: 'box', min: [x0, y0, z0], max: [x1, y1, z1], c, o });
  const cyl = (x, y, z, r, h, c, o) => ({ type: 'cyl', c: [x, y, z], r, h, col: c, o });
  const sph = (x, y, z, r, c, o) => ({ type: 'sph', c: [x, y, z], r, col: c, o });
  const solids = [
    box(-X, -W, -Z, X, 0, Z, C.floor, { chk: 1 }),
    box(-X, H, -Z, X, H + W, Z, C.ceil, { e: 0.35 }),
    box(-X - W, -W, -Z - W, -X, H + W, Z + W, C.wall, { e: 0.28 }), box(X, -W, -Z - W, X + W, H + W, Z + W, C.wall, { e: 0.28 }),
    box(-X, -W, -Z - W, X, H + W, -Z, C.wall, { e: 0.28 }), box(-X, -W, Z, X, H + W, Z + W, C.wall, { e: 0.28 }),
    // counter along the back wall, upper cabinets, a shelf, the fridge
    box(-X, 0, -Z, 14, 12, -13, C.cab), box(-X, 12, -Z, 14, 13, -12, C.top, { chk: 1 }),
    box(-28, 19, -Z, -8, 27, -16.5, C.cab), box(-3, 19, -Z, 13, 19.6, -17, C.wood),
    box(16, 0, -Z, 28, 24, -11, C.steel, { spec: 0.8 }),
    // on the counter and the shelf
    box(-27, 13, -20, -22, 17, -16, C.steel, { spec: 0.8 }), cyl(-16, 13, -16, 1.4, 2.8, C.red), cyl(6, 13, -17, 2.8, 3.4, C.steel, { spec: 0.9 }),
    box(-12, 13, -20.5, -8, 18, -18.8, C.yellow), sph(-18.6, 14.3, -19.8, 1.3, C.orange), sph(-20, 14.2, -17.5, 1.2, C.green),
    cyl(0, 19.6, -19.5, 1.1, 2.6, C.cream), cyl(4, 19.6, -19.5, 1.3, 3.4, C.blue), cyl(9, 19.6, -19.5, 1.1, 2.2, C.yellow),
    // table, what is on it, and a chair
    box(-13, 10, 1, 13, 10.8, 13, C.wood), ...[[-12, 2], [10.8, 2], [-12, 10.8], [10.8, 10.8]].map(([x, z]) => box(x, 0, z, x + 1.2, 10, z + 1.2, C.wood)),
    box(-8, 10.8, 4, -3, 11.8, 8, C.blue), box(-7.6, 11.8, 4.4, -3.4, 12.6, 7.6, C.red), cyl(5, 10.8, 7, 1.4, 3, C.cream),
    box(-3, 6, 16, 5, 6.7, 21, C.wood), ...[[-3, 16], [4.2, 16], [-3, 20.2], [4.2, 20.2]].map(([x, z]) => box(x, 0, z, x + 0.8, 6, z + 0.8, C.wood)), box(-3, 6.7, 20.2, 5, 14, 21, C.wood),
    // lamp over the table, a pipe up the wall, wall shelves to leap between
    cyl(0, 23, 7, 0.2, 9, C.dark), cyl(0, 20.5, 7, 3.2, 2.5, C.yellow, { e: 0.45 }),
    cyl(-28.6, 0, 8, 0.6, H, C.steel, { spec: 0.8 }), box(X - 5, 9, -2, X, 9.7, 6, C.wood), box(X - 4, 17, 6, X, 17.7, 15, C.wood), box(-X, 15, -4, -X + 4, 15.7, 4, C.wood),
  ];
  for (const s of solids) if (s.type === 'box') s.col = s.c;
  // thin lines on walls and ceiling, only drawn: without them there is nothing to judge speed by
  const lines = [], t = 0.04, lw = 0.06, S = 4, wc = [0.34, 0.43, 0.46], cc = [0.5, 0.5, 0.48];
  const ln = (a, b, c) => lines.push({ min: a, max: b, col: c, o: { e: 0.15 } });
  for (let y = S; y < H; y += S) {
    for (const s of [-1, 1]) {
      ln([s > 0 ? X - t : -X, y - lw, -Z], [s > 0 ? X : -X + t, y + lw, Z], wc);
      ln([-X, y - lw, s > 0 ? Z - t : -Z], [X, y + lw, s > 0 ? Z : -Z + t], wc);
    }
  }
  for (let z = -Z + 2; z < Z; z += S) { ln([-X, H - t, z - lw], [X, H, z + lw], cc); for (const s of [-1, 1]) ln([s > 0 ? X - t : -X, 0, z - lw], [s > 0 ? X : -X + t, H, z + lw], wc); }
  for (let x = -X + 2; x < X; x += S) { ln([x - lw, H - t, -Z], [x + lw, H, Z], cc); for (const s of [-1, 1]) ln([x - lw, 0, s > 0 ? Z - t : -Z], [x + lw, H, s > 0 ? Z : -Z + t], wc); }
  YS.KITCHEN = { solids, lines, start: [-5, 13.7, -13.6] };
})(globalThis.YS = globalThis.YS || {});
