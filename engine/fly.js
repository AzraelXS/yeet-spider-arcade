// YS engine · fly: the fly model, shared by the feeder's snack (a real, yucky fly) and the climb game's robot flies.
// YS.flyParts(g, f, s, o) -> draw items in frame f ({o, x, y, z}: z = nose, y = up), scaled by s.
// Options: body, eye, wing (colours, e.g. tagged with a paint finish), flap (wing lift in radians), eyeGlow.
// The pieces sit 0.08 up and forward of f.o, as the feeder's props have always drawn them.
(function (YS) {
  const { add, mul, inFrame } = YS.math;
  const FLY = [0.07, 0.07, 0.08], WING = [0.75, 0.88, 1], EYE = [0.8, 0.1, 0.1];
  YS.flyParts = (g, f, s = 1, o = {}) => {
    const body = o.body || FLY, eye = o.eye || EYE, wing = o.wing || WING, bodyO = o.bodyO || { spec: 0.5 };
    const at = (size, off) => inFrame(f, size.map(v => v * s), [off[0] * s, off[1] * s + 0.08, off[2] * s + 0.08]);
    const out = [
      [g.M.ico1, at([0.17, 0.13, 0.24], [0, 0.03, 0]), body, bodyO],
      [g.M.ico0, at([0.11, 0.1, 0.1], [0, 0.05, 0.25]), body, bodyO],
      [g.M.ico0, at([0.05, 0.05, 0.05], [0.06, 0.08, 0.32]), eye, { spec: 1, e: o.eyeGlow || 0 }],
      [g.M.ico0, at([0.05, 0.05, 0.05], [-0.06, 0.08, 0.32]), eye, { spec: 1, e: o.eyeGlow || 0 }],
    ];
    // wings hinge at the back's centre line and swing up by `flap` (0 = lying flat, as the snack has them)
    for (const side of [1, -1]) {
      const a = (o.flap || 0) * side, c = Math.cos(a), sn = Math.sin(a);
      const x = add(mul(f.x, c), mul(f.y, sn)), y = add(mul(f.x, -sn), mul(f.y, c));
      const hinge = add(f.o, add(add(mul(f.x, side * 0.04 * s), mul(f.y, 0.14 * s + 0.08)), mul(f.z, -0.02 * s + 0.08)));
      out.push([g.M.box, inFrame({ o: add(hinge, mul(x, side * 0.16 * s)), x, y, z: f.z }, [0.32 * s, 0.02 * s, 0.14 * s], [0, 0, 0]), wing, o.wingO || { e: 0.3 }]);
    }
    return out;
  };
})(globalThis.YS = globalThis.YS || {});
