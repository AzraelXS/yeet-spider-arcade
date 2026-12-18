// Minigame: Yeet golf — aim, timed power, a club physically whacks the curled-up spider in bullet time.
{
const { add, sub, mul, dot, cross, len, norm, lerp, boxM, model, seg, ball } = YS.math, P = YS.palette;
const canvas = document.getElementById('c');
const g = YS.Gfx(canvas, { fog: [0.07, 0.1, 0.15], fogK: 0.0085 });
const $ = id => document.getElementById(id);
if (!g) { $('status').textContent = 'WebGL is not available in this browser.'; throw 0; }

// ---- hole 1: a long floating island, cup near the far end ----
const PAR = 3, ISL = { x0: -16, x1: 16, z0: -10, z1: 110 }, CUP = { x: 3, z: 92, s: 1.6, depth: 1.4 }, D = 1.6;
const WORLD = [
  { min: [ISL.x0, -D, ISL.z0], max: [CUP.x - CUP.s, 0, ISL.z1], kind: 'floor' },
  { min: [CUP.x + CUP.s, -D, ISL.z0], max: [ISL.x1, 0, ISL.z1], kind: 'floor' },
  { min: [CUP.x - CUP.s, -D, ISL.z0], max: [CUP.x + CUP.s, 0, CUP.z - CUP.s], kind: 'floor' },
  { min: [CUP.x - CUP.s, -D, CUP.z + CUP.s], max: [CUP.x + CUP.s, 0, ISL.z1], kind: 'floor' },
  { min: [CUP.x - CUP.s, -D, CUP.z - CUP.s], max: [CUP.x + CUP.s, -CUP.depth, CUP.z + CUP.s], kind: 'floor' },
  { min: [-10, 0, 40], max: [-5, 2.2, 44], kind: 'crate' },
  { min: [5, 0, 58], max: [9.5, 1.2, 63], kind: 'crate' },
  { min: [-4, 0, 74], max: [-1, 1.6, 77], kind: 'crate' },
];
const TEE = [0, 1.1, 0], cupC = [CUP.x, 0, CUP.z];
const world = YS.World({ maxSpeed: 120 });
world.setBoxes(WORLD);
const spider = YS.Spider(world, { pose: 'ball', build: 'ball' }); // wadded up in a round forcefield: it rolls like a golf ball
g.green = [CUP.x, CUP.z, 10];

const scenery = [
  ...YS.decorRocks(g, { count: 18, rMin: 120, rMax: 180, size: [6, 18], cz: 50, y: [-20, 20] }),
  ...WORLD.map(b => [g.M.box, boxM(b), b.kind === 'floor' ? P.turf : P.crate, b.kind === 'floor' ? { chk: 2, spec: 0.1 } : { spec: 0.25 }]),
  [g.M.box, boxM({ min: [ISL.x0 + 2, -D - 3, ISL.z0 + 2], max: [ISL.x1 - 2, -D + 0.1, ISL.z1 - 2] }), [0.16, 0.14, 0.13], {}],
  [g.M.hex, seg([CUP.x, -CUP.depth, CUP.z], [CUP.x, 7, CUP.z], 0.08), P.pole, { spec: 1, e: 0.3 }],
  ...[[-1, -1, 1, -1], [-1, 1, 1, 1], [-1, -1, -1, 1], [1, -1, 1, 1]].map(([x0, z0, x1, z1]) => [g.M.box, boxM({ min: [CUP.x + Math.min(x0, x1) * CUP.s - 0.08, 0, CUP.z + Math.min(z0, z1) * CUP.s - 0.08], max: [CUP.x + Math.max(x0, x1) * CUP.s + 0.08, 0.05, CUP.z + Math.max(z0, z1) * CUP.s + 0.08] }), P.white, { e: 0.6 }]),
  ...[-2.5, 2.5].map(x => [g.M.box, model([0.5, 0, 0], [0, 0.3, 0], [0, 0, 0.5], [x, 0.15, -1.5]), P.orange, { spec: 0.5 }]),
];
function flag(now) {
  const wave = Math.sin(now / 300) * 0.15;
  return [g.M.box, model([Math.sin(wave) * 2.6, 0, Math.cos(wave) * 0.3], [0, 1.5, 0], [-Math.cos(wave) * 0.08, 0, Math.sin(wave) * 0.08 + 0.02], [CUP.x + Math.sin(wave) * 1.3, 6.2, CUP.z]), P.orange, { e: 0.75 }];
}
function clubParts(cp) {
  return [
    [g.M.ico1, ball(cp.pivot, 0.22), P.eye, { e: 0.8 }],
    [g.M.hex, seg(cp.pivot, add(cp.c, mul(cp.up, cp.hh * 0.6)), 0.06), P.pole, { spec: 1 }],
    [g.M.box, model(mul(cp.lat, cp.hw * 2), mul(cp.up, cp.hh * 2), mul(cp.n, cp.ht * 2), cp.c), P.metal, { spec: 1 }],
    [g.M.box, model(mul(cp.lat, cp.hw * 1.7), mul(cp.up, cp.hh * 1.5), mul(cp.n, 0.03), add(cp.c, mul(cp.n, cp.ht))), P.orange, { spec: 0.5 }],
  ];
}

// ---- game state ----
const G = { state: 'aim', strokes: 0, yaw: 0, club: 0, power: 0, meterT0: 0, swing: null, lastRest: TEE.slice(), restT: 0, flightT: 0, ts: 1, slowUntil: -1, sparks: null, zoom: 1, camMode: 'chase' };
window.__golf = G; window.__world = world; window.__spider = spider;
const SCORE = { '-3': 'Albatross', '-2': 'Eagle', '-1': 'Birdie', '0': 'Par', '1': 'Bogey', '2': 'Double bogey', '3': 'Triple bogey' };
const clubFor = d => d > 55 ? 0 : d > 16 ? 1 : 2;
const aimVec = () => [Math.sin(G.yaw), 0, Math.cos(G.yaw)];
const meterNow = () => { const x = ((performance.now() - G.meterT0) / 1000 * 0.9) % 2; return x < 1 ? x : 2 - x; };
function setClub(i) { G.club = i; document.querySelectorAll('#clubs button').forEach((b, j) => b.setAttribute('aria-pressed', j === i)); }
function readyToAim(c) {
  G.state = 'aim'; G.lastRest = c.slice(); G.camMode = 'chase'; world.colliders.length = 0;
  G.yaw = Math.atan2(CUP.x - c[0], CUP.z - c[2]);
  setClub(clubFor(Math.hypot(CUP.x - c[0], CUP.z - c[2])));
}
function newGame() {
  spider.st.pose = 'ball'; spider.place(TEE, 0.4, true);
  G.strokes = 0; G.ts = 1; G.slowUntil = -1; $('result').hidden = true; readyToAim(TEE); cam.e = null;
}

// ---- while aiming, the ball sits up and turns its face to where it's aimed (a round ball would rest any old way):
// a gentle couple on its body particles, like the spider's own self-righting ----
world.on('mid', DT => {
  if (G.state !== 'aim' && G.state !== 'meter') return;
  const f = spider.frame(), k = 80 * DT * DT, P_ = world.P; // strong enough to lift it off the lean it would rest on
  const up = sub([0, 1, 0], f.y), face = sub(aimVec(), f.z);
  for (let a = 0; a < 3; a++) {
    P_[spider.TOP].p[a] += up[a] * k; P_[spider.BOT].p[a] -= up[a] * k;
    P_[spider.FRONT].p[a] += face[a] * k; P_[spider.BACK].p[a] -= face[a] * k;
  }
});

// ---- input ----
YS.Pointers(canvas, {
  drag(p, dx, dy, n) { if (n === 1 && (G.state === 'aim' || G.state === 'meter')) { G.yaw -= dx * 0.004; $('hint').classList.add('gone'); } },
  zoomRange: [0.5, 3], zoom(f) { return G.zoom = Math.max(0.5, Math.min(3, G.zoom * f)); },
});
$('clubs').innerHTML = Club.CLUBS.map((c, i) => `<button data-i="${i}" aria-pressed="false">${c.name}</button>`).join('');
$('clubs').addEventListener('click', e => { const b = e.target.closest('button'); if (b && (G.state === 'aim' || G.state === 'meter')) setClub(+b.dataset.i); });
$('swing').addEventListener('click', () => {
  if (G.state === 'aim') { G.state = 'meter'; G.meterT0 = performance.now(); $('hint').classList.add('gone'); }
  else if (G.state === 'meter') {
    G.power = Math.max(0.05, meterNow());
    G.swing = Club.swing(spider.centroid(), aimVec(), Club.CLUBS[G.club], G.power, world.t, spider);
    world.colliders.length = 0; world.colliders.push(G.swing);
    G.slowUntil = -1; G.camMode = 'chase'; G.strokes++; G.state = 'swing'; G.flightT = 0; G.restT = 0;
  }
});
$('again').addEventListener('click', newGame);
window.addEventListener('keydown', e => { if (e.code === 'Space') { e.preventDefault(); $('swing').click(); } if (e.code === 'ArrowLeft') G.yaw += 0.03; if (e.code === 'ArrowRight') G.yaw -= 0.03; });

// ---- shot preview (ballistic, no drag) ----
function preview(c0, power) {
  const sw = Club.swing(c0, aimVec(), Club.CLUBS[G.club], power, 0), V = mul(sw.launch(), 0.95), gy = world.gravity;
  const T = (V[1] + Math.sqrt(V[1] * V[1] + 2 * -gy * Math.max(0.01, c0[1] - 0.45))) / -gy, N = 34, pts = [];
  for (let i = 1; i <= N; i++) { const t = T * i / N; pts.push([c0[0] + V[0] * t, c0[1] + V[1] * t + 0.5 * gy * t * t, c0[2] + V[2] * t]); }
  return { pts, sw };
}

// ---- camera ----
const cam = YS.Camera({ fov: 55, far: 600 });
function camWant(c, now, aspect) {
  const a = aimVec(), up = [0, 1, 0], z = G.zoom * Math.max(1, 0.8 / aspect);
  if (G.state === 'holed') { const t = now / 1000 * 0.35; return [{ e: add(cupC, [Math.sin(t) * 9 * z, 5 * z, Math.cos(t) * 9 * z]), t: add(cupC, [0, 0.3, 0]) }, 2]; }
  if (G.camMode === 'impact' && G.swing) {
    const lat = norm(cross(up, G.swing.aim));
    return [{ e: add(add(c, mul(lat, 3.4)), add(mul(up, 0.7), mul(G.swing.aim, -1.4))), t: add(c, mul(G.swing.aim, -0.5)) }, 14];
  }
  if (G.state === 'oob') return [{ e: cam.e, t: c }, 3];
  if (G.state === 'flight' || G.state === 'swing') {
    const v = spider.velocity(), hv = [v[0], 0, v[2]], dir = len(hv) > 2 ? norm(hv) : (G.swing ? G.swing.aim : a);
    return [{ e: add(add(c, mul(dir, -11 * z)), mul(up, 4.5 * z)), t: add(c, mul(v, 0.12)) }, G.state === 'swing' ? 6 : 3.5];
  }
  const lat = norm(cross(up, a));
  return [{ e: add(add(add(c, mul(a, -8 * z)), mul(up, 4.6 * z)), mul(lat, -2.6 * z)), t: add(c, mul(a, 9)) }, 5];
}

// ---- HUD ----
function hud(c) {
  const d = Math.hypot(CUP.x - c[0], CUP.z - c[2]);
  YS.ui.text('status', { aim: 'Drag to aim, then swing', meter: 'Tap again to set power', swing: G.camMode === 'impact' ? 'WHACK' : 'Swinging', flight: spider.st.stun > 0 ? 'Bonk, stunned' : 'In flight', oob: 'Into the abyss', holed: 'In the cup!' }[G.state]);
  YS.ui.text('strokes', String(G.strokes));
  YS.ui.text('pin', G.state === 'holed' ? 'In' : `${Math.round(d)} m`);
  if (G.state === 'meter') { $('meter').hidden = false; $('fill').style.width = (meterNow() * 100).toFixed(1) + '%'; } else if (G.state !== 'swing') $('meter').hidden = true;
  YS.ui.text('swing', G.state === 'meter' ? 'Hit!' : 'Swing');
  const can = G.state === 'aim' || G.state === 'meter';
  $('swing').disabled = !can; document.querySelectorAll('#clubs button').forEach(b => b.disabled = !can);
}

// ---- main loop ----
newGame();
// the light: sun shadows, sky in the shade, occlusion in the nooks (gfx.js YS.Lighting)
const light = YS.Lighting(g, { fine: 5, up: 60 });
YS.loop((dt, now) => {
  const aspect = g.resize(), sw = G.swing;
  // slow-mo: bullet time just before the club meets the spider, hold through contact, ramp back
  if (G.state === 'swing' && sw) {
    const cp = sw.pose(world.t), cNow = spider.centroid();
    const gap = dot(sub(cNow, cp.c), sw.aim) - 1.0, tti = gap / Math.max(1, sw.vHead);
    if (sw.club.slow && sw.power > 0.12 && sw.phase(world.t) === 'down' && sw.hitT < 0 && tti < 0.03 + dt * 1.3 && G.slowUntil < 0) { G.ts = 0.035; G.camMode = 'impact'; G.slowUntil = 1e9; }
    if (sw.hitT > 0) {
      if (G.slowUntil === 1e9) {
        G.slowUntil = sw.hitT + 0.045; cam.shake(0.35);
        G.sparks = { p: sub(cNow, mul(sw.aim, 0.9)), t0: now, dirs: Array.from({ length: 14 }, () => norm([Math.random() - .5, Math.random() - .2, Math.random() - .5])) };
      }
      if (world.t > G.slowUntil) { G.state = 'flight'; G.camMode = 'chase'; }
    }
    if (sw.done(world.t) && sw.hitT < 0) { YS.ui.toast('Whiff!'); readyToAim(spider.centroid()); }
  }
  if (G.state !== 'swing' || G.camMode !== 'impact') G.ts += (1 - G.ts) * (1 - Math.exp(-dt * 2.2));
  if (G.state !== 'swing' && G.slowUntil !== -1 && G.ts > 0.98) G.slowUntil = -1;
  world.step(dt * G.ts);
  if (sw && sw.done(world.t)) world.colliders.length = 0;

  const R = world.renderPos(), c = spider.centroid(R);
  if (G.state === 'flight') {
    G.flightT += dt * G.ts;
    const inCup = Math.abs(c[0] - CUP.x) < CUP.s && Math.abs(c[2] - CUP.z) < CUP.s && c[1] < -0.15, v = len(spider.velocity());
    if (inCup) {
      G.state = 'holed'; spider.st.pose = 'flail';
      const rel = G.strokes - PAR, rec = YS.store.best('ys-golf-best', G.strokes), name = G.strokes === 1 ? 'Hole in one!' : (SCORE[rel] || (rel > 0 ? `+${rel}` : `${rel}`));
      setTimeout(() => { $('rtitle').textContent = name; $('rsub').textContent = `${G.strokes} stroke${G.strokes > 1 ? 's' : ''} on a par ${PAR}` + (rec ? ' · your best ever!' : ''); $('result').hidden = false; }, 1600);
    } else if (c[1] < -12) {
      G.state = 'oob'; G.strokes++; YS.ui.toast('Into the abyss: +1 stroke', 1800);
      setTimeout(() => { spider.place(add(G.lastRest, [0, 0.4, 0]), G.yaw, true); readyToAim(G.lastRest); }, 1700);
    } else if ((v < 0.5 && spider.st.contacts > 0 && G.flightT > 0.4) ? (G.restT += dt * G.ts) > 0.8 : (G.restT = 0, G.flightT > 25)) {
      readyToAim(spider.centroid());
    }
  }
  const [want, rate] = camWant(c, now, aspect);
  cam.follow(want, dt, rate); cam.update(aspect, dt);

  // draw: scenery, flag, preview arc / club, sparks, spider + shadows
  const extras = [flag(now)];
  let clubPose = null;
  if (G.state === 'swing' && sw) clubPose = sw.pose(world.renderTime());
  else if (G.state === 'aim' || G.state === 'meter') {
    const pv = preview(spider.centroid(), G.state === 'meter' ? Math.max(0.05, meterNow()) : 1);
    clubPose = pv.sw.pose(0);
    pv.pts.forEach((p, i) => { if (i % 2 === 0 || i > pv.pts.length - 3) extras.push([g.M.ico0, ball(p, i === pv.pts.length - 1 ? 0.2 : 0.11), P.white, { e: G.state === 'meter' ? 0.9 : 0.5 }]); });
    const L = pv.pts[pv.pts.length - 1];
    extras.push([g.M.ring, model([0.9, 0, 0], [0, 0.04, 0], [0, 0, 0.9], [L[0], 0.03, L[2]]), P.orange, { e: 0.7 }]);
  }
  if (G.sparks) { const a = (now - G.sparks.t0) / 900; if (a < 1) G.sparks.dirs.forEach((d, i) => extras.push([g.M.ico0, ball(add(G.sparks.p, mul(d, a * (1.2 + (i % 3) * 0.5))), 0.07 * (1 - a) + 0.02), i % 2 ? P.white : P.orange, { e: 1 }])); else G.sparks = null; }
  const held = spider.st.pose === 'flail';
  const parts = YS.spiderParts(g, spider, R, { eye: held ? P.orange : P.eye, ball: true }).concat(clubPose ? clubParts(clubPose) : []);
  const lit = light.frame(cam, c, [...scenery, ...extras, ...parts]);
  g.begin(cam);
  g.drawAll(scenery); g.drawAll(extras);
  if (!lit && c[1] > -0.5) g.shadows(parts);
  g.drawAll(parts);
  hud(c);
});
}
