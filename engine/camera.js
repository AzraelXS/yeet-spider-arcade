// YS engine · camera: a smoothed eye/target rig with shake, orbit helper, projection and picking rays
(function (YS) {
  const { add, sub, mul, norm, lerp, look, persp, mm, damp } = YS.math;
  YS.Camera = function (opt = {}) {
    const cam = { fov: (opt.fov || 50) * Math.PI / 180, near: opt.near || 0.1, far: opt.far || 300, e: null, t: null, up: [0, 1, 0], eye: [0, 5, 10], VP: null, basis: null, shakeT: 0, shakeAmp: 0.4, aspect: 1 };
    // move toward a desired {e, t} at rate r (per second); r = Infinity snaps
    cam.follow = (want, dt, rate = 5) => {
      if (!cam.e || rate === Infinity) { cam.e = want.e.slice(); cam.t = want.t.slice(); return; }
      const k = damp(rate, dt); cam.e = lerp(cam.e, want.e, k); cam.t = lerp(cam.t, want.t, k);
    };
    cam.shake = (sec, amp = 0.4) => { cam.shakeT = sec; cam.shakeAmp = amp; };
    // call once per frame after follow(): builds VP for the renderer
    cam.update = (aspect, dt = 0) => {
      cam.aspect = aspect; cam.eye = cam.e.slice();
      if (cam.shakeT > 0) { cam.shakeT -= dt; const s = cam.shakeT * cam.shakeAmp; cam.eye = add(cam.eye, [(Math.random() - .5) * s, (Math.random() - .5) * s, (Math.random() - .5) * s]); }
      cam.basis = look(cam.eye, cam.t, cam.up);
      cam.VP = mm(persp(cam.fov, aspect, cam.near, cam.far), cam.basis.m);
      return cam;
    };
    // world point -> CSS pixel coords in an element of size (w, h); null if behind
    cam.project = (p, w, h) => {
      const m = cam.VP, x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], ww = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
      return ww > 0 ? [(x / ww * 0.5 + 0.5) * w, (0.5 - y / ww * 0.5) * h, ww] : null;
    };
    // CSS pixel -> world ray direction from the eye
    cam.ray = (px, py, w, h) => {
      const nx = px / w * 2 - 1, ny = 1 - py / h * 2, t = Math.tan(cam.fov / 2), b = cam.basis;
      return norm(add(add(mul(b.z, -1), mul(b.x, nx * t * cam.aspect)), mul(b.y, ny * t)));
    };
    // point on the camera-facing plane through p0 under a pixel
    cam.planePoint = (px, py, w, h, p0) => {
      const d = cam.ray(px, py, w, h), n = cam.basis.z, den = YS.math.dot(d, n) || 1e-6;
      return add(cam.eye, mul(d, YS.math.dot(sub(p0, cam.eye), n) / den));
    };
    return cam;
  };
  // eye position for an orbit around a target
  YS.orbit = (t, yaw, pitch, dist) => {
    const cp = Math.cos(pitch);
    return { e: add(t, [Math.sin(yaw) * cp * dist, Math.sin(pitch) * dist, Math.cos(yaw) * cp * dist]), t };
  };
})(globalThis.YS = globalThis.YS || {});
