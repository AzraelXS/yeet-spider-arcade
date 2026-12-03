// YS engine · math: vectors (plain [x,y,z] arrays) and column-major 4x4 matrices
(function (YS) {
  const v3 = (x, y, z) => [x, y, z];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = a => Math.hypot(a[0], a[1], a[2]);
  const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const damp = (rate, dt) => 1 - Math.exp(-rate * dt); // frame-rate independent smoothing factor

  // ---- matrices ----
  function persp(fy, a, n, f) { const t = 1 / Math.tan(fy / 2); return [t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]; }
  function look(e, c, up = [0, 1, 0]) {
    const z = norm(sub(e, c)), x = norm(cross(up, z)), y = cross(z, x);
    return { m: [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1], x, y, z };
  }
  function mm(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
  // model matrix from three (scaled) orthogonal axis columns + translation
  const model = (X, Y, Z, T) => [X[0], X[1], X[2], 0, Y[0], Y[1], Y[2], 0, Z[0], Z[1], Z[2], 0, T[0], T[1], T[2], 1];
  // normal matrix for orthogonal-column models: column / |column|^2
  function nmat(m) { const o = []; for (let c = 0; c < 3; c++) { const v = [m[c * 4], m[c * 4 + 1], m[c * 4 + 2]], l2 = dot(v, v) || 1; o.push(v[0] / l2, v[1] / l2, v[2] / l2); } return o; }
  // unit-height prism from a to b with radius r
  function seg(a, b, r) {
    const Y = sub(b, a), yn = norm(Y), ref = Math.abs(yn[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const X = norm(cross(ref, yn)), Z = cross(X, yn);
    return model(mul(X, r), Y, mul(Z, r), lerp(a, b, 0.5));
  }
  // shape placed in a body frame {o,x,y,z}: scale s, offset off (both in frame axes)
  const inFrame = (f, s, off) => model(mul(f.x, s[0]), mul(f.y, s[1]), mul(f.z, s[2]),
    add(f.o, add(add(mul(f.x, off[0]), mul(f.y, off[1])), mul(f.z, off[2]))));
  const boxM = b => model([b.max[0] - b.min[0], 0, 0], [0, b.max[1] - b.min[1], 0], [0, 0, b.max[2] - b.min[2]], lerp(b.min, b.max, 0.5));
  const ball = (p, r) => model([r, 0, 0], [0, r, 0], [0, 0, r], p);
  const scaled = (p, sx, sy, sz) => model([sx, 0, 0], [0, sy, 0], [0, 0, sz], p);

  // deterministic RNG for decor
  function rng(seed = 7) { let s = seed; return () => (s = (s * 9301 + 49297) % 233280) / 233280; }

  YS.math = { v3, add, sub, mul, dot, cross, len, norm, lerp, clamp, damp, persp, look, mm, model, nmat, seg, inFrame, boxM, ball, scaled, rng };
})(globalThis.YS = globalThis.YS || {});
