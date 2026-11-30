// Yeet golf · clubs: a kinematic swing on an arc; the face is a thin box tilted back by the club's loft.
// Club.swing() returns a YS.World collider: on first contact it launches the spider (predictable aim),
// with backspin (or putter topspin) and leg jiggle supplying the chaos.
(function (root) {
  const { add, mul, cross, norm } = root.YS.math;
  const CLUBS = [
    { id: 'driver', name: 'Driver', loft: 14, vmax: 38, slow: true },
    { id: 'wedge', name: 'Wedge', loft: 48, vmax: 24, slow: true },
    { id: 'putter', name: 'Putter', loft: 9, vmax: 13, slow: false, topspin: true },
    { id: 'yeeter', name: 'Yeeter', loft: 62, vmax: 100, slow: true },
  ];
  const SMASH = 1.15, L = 2.4, BACK = 0.55, HOLD = 0.1, END = 2.2, ADDR = 1.3;
  const ease = x => x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x);

  // c0: ball centre at address, aim: unit horizontal, power 0..1, t0: world time the swing starts,
  // spider: the YS.Spider to launch on contact (optional, for preview-only swings)
  function swing(c0, aim, club, power, t0, spider) {
    const up = [0, 1, 0], lr = club.loft * Math.PI / 180;
    const n = norm(add(mul(aim, Math.cos(lr)), mul(up, Math.sin(lr))));
    const lat = norm(cross(up, aim)), fu = cross(n, lat);
    const pivot = add(add(c0, mul(aim, -ADDR)), mul(up, L));
    const vHead = club.vmax * Math.max(0.04, power);
    const thB = -(0.7 + 1.5 * power), om = Math.max(0.8, vHead / L);
    const tDown = t0 + BACK + HOLD, tEnd = tDown + (END - thB) / om;
    const theta = t => t < t0 ? 0 : t < t0 + BACK ? thB * ease((t - t0) / BACK) : t < tDown ? thB : Math.min(END, thB + om * (t - tDown));
    const sw = {
      club, power, aim, vHead, tDown, tEnd, hitT: -1,
      pose(t) {
        const th = theta(t), dth = t >= tDown && t <= tEnd ? om : 0;
        const c = add(pivot, add(mul(aim, L * Math.sin(th)), mul(up, -L * Math.cos(th))));
        const v = mul(add(mul(aim, Math.cos(th)), mul(up, Math.sin(th))), dth * L);
        return { c, v, n, lat, up: fu, hw: 0.8, hh: 0.5, ht: 0.12, pivot, theta: th };
      },
      active: t => t >= tDown && t <= tEnd && sw.hitT < 0,
      done: t => t > tEnd + 0.25,
      phase: t => t < tDown ? 'back' : t <= tEnd ? 'down' : 'after',
      launch: () => mul(n, vHead * SMASH),
      spin: () => club.topspin ? mul(lat, vHead * 0.6) : mul(lat, -(2 + vHead * Math.sin(lr) * 0.35)),
      onHit(idxs, w) { sw.hitT = w.t; if (spider) spider.launch(sw.launch(), sw.spin(), 3); },
    };
    return sw;
  }
  root.Club = { CLUBS, swing, L };
  if (typeof module !== 'undefined') module.exports = root.Club;
})(globalThis);
