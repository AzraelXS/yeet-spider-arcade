// YS engine · spider view: the robot spider's look, built on its (interpolated) particle positions.
// Returns draw items; games can recolour via opts and add accessories in the body frame.
(function (YS) {
  const { inFrame, seg, ball } = YS.math;
  YS.spiderParts = (g, spider, R, opts = {}) => {
    const P = YS.palette, f = spider.frameOf(R), M = g.M, out = [];
    const metal = opts.metal || P.metal, accent = opts.accent || P.orange;
    const eyeC = opts.eye || P.eye, eyeE = opts.eyeGlow ?? (0.25 + 0.75 * spider.st.tone);
    out.push([M.ico1, inFrame(f, [0.62, 0.3, 0.74], [0, 0.02, 0.05]), metal, { spec: 1 }]);   // thorax
    out.push([M.oct, inFrame(f, [0.5, 0.1, 0.62], [0, 0.29, 0.05]), accent, { spec: 0.6 }]);  // armour plate
    out.push([M.ico1, inFrame(f, [0.52, 0.42, 0.66], [0, 0.16, -1.02]), metal, { spec: 1 }]); // abdomen
    out.push([M.box, inFrame(f, [0.62, 0.1, 0.22], [0, 0.5, -1.0]), accent, { spec: 0.5 }]);  // stripe
    out.push([M.ico0, inFrame(f, [0.18, 0.18, 0.18], [0, 0.62, -0.88]), P.joint, { spec: 1 }]);
    out.push([M.box, inFrame(f, [0.36, 0.24, 0.34], [0, 0.06, 0.88]), P.dark, { spec: 0.8 }]); // head
    const squint = opts.squint || 0; // 0 open .. 1 slits (angry/happy squint)
    [[-0.1, 0.12], [0.1, 0.12], [-0.17, 0.0], [0.17, 0.0]].forEach(([x, y], i) => {
      const r = i < 2 ? 0.065 : 0.045;
      out.push([M.ico0, inFrame(f, [r, r * (1 - 0.7 * squint), 0.04], [x, 0.06 + y, 1.06]), eyeC, { e: eyeE }]);
    });
    if (opts.fang) { // feeding spike: 0 retracted .. 1 fully out
      const a = opts.fang, base = YS.math.add(f.o, YS.math.add(YS.math.mul(f.z, 1.02), YS.math.mul(f.y, -0.1)));
      const tip = YS.math.add(base, YS.math.add(YS.math.mul(f.z, 0.15 + 0.55 * a), YS.math.mul(f.y, -0.05 * a)));
      out.push([M.hex, seg(base, tip, 0.035), P.joint, { spec: 1 }]);
    }
    for (const L of spider.legs) {
      const h = R[L.hip], k = R[L.knee], a = R[L.ankle], ft = R[L.foot];
      out.push([M.ico0, ball(h, .15), P.joint, { spec: 1 }]);
      out.push([M.hex, seg(h, k, 0.085), metal, { spec: 1 }]);
      out.push([M.ico0, ball(k, .11), P.joint, { spec: 1 }]);
      out.push([M.hex, seg(k, a, 0.07), accent, { spec: 0.6 }]);
      out.push([M.ico0, ball(a, .09), P.joint, { spec: 1 }]);
      out.push([M.hex, seg(a, ft, 0.05), P.dark, { spec: 0.8 }]);
      out.push([M.ico0, ball(ft, .085), P.dark, { spec: 0.8 }]);
    }
    return out;
  };
})(globalThis.YS = globalThis.YS || {});
