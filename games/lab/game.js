// Minigame: Yeet lab — pick the spider up, flick to throw, watch it right itself and wander, climbing over the crates
// and up the rims as it goes.
{
const { add, sub, mul, len, boxM, model } = YS.math, P = YS.palette;
const canvas = document.getElementById('c');
const g = YS.Gfx(canvas, { fogK: 0.021 });
if (!g) { document.getElementById('status').textContent = 'WebGL is not available in this browser.'; throw 0; }

// ---- stage ----
const S = 14;
const BOXES = [
  { min: [-S, -1.6, -S], max: [S, 0, S], kind: 'floor' },
  { min: [-S, 0, -S], max: [S, 2.2, -S + 0.4], kind: 'rim' }, { min: [-S, 0, S - 0.4], max: [S, 2.2, S], kind: 'rim' },
  { min: [-S, 0, -S + 0.4], max: [-S + 0.4, 2.2, S - 0.4], kind: 'rim' }, { min: [S - 0.4, 0, -S + 0.4], max: [S, 2.2, S - 0.4], kind: 'rim' },
  { min: [5.3, 0, 3.9], max: [7.3, 1.4, 5.9], kind: 'crate' }, { min: [-7.9, 0, -6.5], max: [-5.4, 0.8, -4], kind: 'crate' },
  { min: [-7.54, 0.8, -6.14], max: [-6.04, 1.9, -4.64], kind: 'crate' }, { min: [6.3, 0, -8.5], max: [9.8, 0.5, -5.5], kind: 'crate' },
];
const world = YS.World({ maxSpeed: 90 });
world.setBoxes(BOXES);
const spider = YS.Spider(world, { home: { x: 0, z: 0, r: 10, soft: 2.5 }, climb: true }); // roams far enough to find the crates
spider.st.best = +YS.store.get('ys-lab-best') || 0; // the record is kept between visits
document.getElementById('best').textContent = `${spider.st.best.toFixed(1)} m`;
spider.place([0, 1.2, 0]);
let respawnAt = -1;
world.on('post', () => { // fell into the void: drop a fresh one from the sky
  if (spider.centroid()[1] < -30) { spider.place([(Math.random() - 0.5) * 6, 14, (Math.random() - 0.5) * 6], Math.random() * 6); respawnAt = world.t; }
});
const scenery = [
  ...YS.decorRocks(g, { rMin: 44, rMax: 68 }),
  ...BOXES.map(b => [g.M.box, boxM(b), b.kind === 'floor' ? P.concrete : b.kind === 'rim' ? P.orange : P.crate, b.kind === 'floor' ? { chk: 1, spec: 0.15 } : { spec: b.kind === 'rim' ? 0.5 : 0.25 }]),
  [g.M.box, boxM({ min: [-S + 1.5, -2.8, -S + 1.5], max: [S - 1.5, -1.5, S - 1.5] }), P.under, {}],
];

// ---- camera + interaction ----
const cam = YS.Camera({ fov: 50 });
const orbit = { yaw: 0.7, pitch: 0.42, dist: 13, tgt: [0, 0.8, 0] };
let grab = null, speed = 1;
const flick = YS.FlickTracker();
const hint = document.getElementById('hint');
function pick(x, y) {
  let best = -1, bd = 1e9;
  for (const i of spider.idx) {
    const s = cam.project(world.P[i].p, canvas.clientWidth, canvas.clientHeight); if (!s) continue;
    const d = Math.hypot(s[0] - x, s[1] - y) - (spider.body.includes(i) ? 14 : 0);
    if (d < bd) { bd = d; best = i; }
  }
  return bd < 46 ? best : -1;
}
YS.Pointers(canvas, {
  down(p, n) {
    if (n !== 1) return false;
    const i = pick(p.x, p.y); if (i < 0) return false;
    grab = { id: p.id, p0: world.P[i].p.slice() }; world.grab(i, grab.p0); flick.reset(grab.p0); hint.classList.add('gone');
    return true;
  },
  drag(p, dx, dy, n) {
    if (grab && grab.id === p.id) {
      const t = cam.planePoint(p.x, p.y, canvas.clientWidth, canvas.clientHeight, grab.p0); t[1] = Math.max(0.2, t[1]);
      world.moveGrab(t); flick.add(t);
    } else if (!grab && n === 1) { orbit.yaw -= dx * 0.007; orbit.pitch = Math.max(0.06, Math.min(1.45, orbit.pitch + dy * 0.006)); }
  },
  up(p) { if (grab && grab.id === p.id) { world.release(flick.velocity(80)); grab = null; } },
  zoomRange: [5, 40], zoom(f) { if (!grab) orbit.dist = Math.max(5, Math.min(40, orbit.dist * f)); return orbit.dist; },
});

// ---- HUD ----
const $ = id => document.getElementById(id);
$('walk').onclick = () => { spider.st.walk = !spider.st.walk; $('walk').textContent = spider.st.walk ? 'Sit' : 'Walk'; $('walk').setAttribute('aria-pressed', !spider.st.walk); };
$('yeet').onclick = () => { if (!spider.held()) spider.yeet(); };
$('slow').onclick = () => { speed = speed === 1 ? 0.25 : 1; $('slow').setAttribute('aria-pressed', speed !== 1); };
$('reset').onclick = () => { spider.place([0, 1.2, 0]); grab = null; };
let shownYeet = null;
function hud() {
  const st = spider.st, f = spider.frame();
  const climbing = st.riding && st.surf.n[1] < 0.8, onTop = !climbing && spider.centroid()[1] > 1;
  let s = spider.held() ? 'Held: legs flailing' : st.air > 0.15 ? 'Airborne' : st.stun > 0 ? 'Stunned' : climbing ? (st.walk ? 'Climbing' : 'Hanging on')
    : YS.math.dot(f.y, spider.up()) < 0.4 ? 'Righting itself' : onTop ? (st.walk ? 'Exploring up top' : 'Sitting up top') : st.walk ? 'Wandering' : 'Sitting tight';
  if (respawnAt > 0 && world.t - respawnAt < 2.5) s = 'Fell off the stage, dropping a new one';
  YS.ui.text('status', s);
  if (st.lastYeet && st.lastYeet !== shownYeet) {
    shownYeet = st.lastYeet;
    if (shownYeet.h > 0.6) {
      YS.ui.text('last', `${shownYeet.h.toFixed(1)} m high, ${shownYeet.air.toFixed(1)} s air`);
      YS.ui.text('best', `${st.best.toFixed(1)} m`);
      YS.store.best('ys-lab-best', +st.best.toFixed(1));
      YS.ui.toast(shownYeet.h >= st.best - 0.01 && shownYeet.h > 2 ? `New record: ${shownYeet.h.toFixed(1)} m` : `Yeet: ${shownYeet.h.toFixed(1)} m`, 1400);
    }
  }
}

// ---- loop ----
let first = true;
// the light: sun shadows, sky in the shade, occlusion in the nooks (gfx.js YS.Lighting)
const light = YS.Lighting(g, { fine: 4, up: 130 });
YS.loop(dt => {
  const aspect = g.resize();
  if (first) { orbit.dist = Math.min(24, 13 * Math.max(1, 0.85 / aspect)); first = false; }
  if (!grab) { // follow the spider, including way up into the sky
    const c = spider.centroid();
    orbit.tgt = YS.math.lerp(orbit.tgt, [Math.max(-16, Math.min(16, c[0])), Math.max(0.6, Math.min(120, c[1] * 0.85)), Math.max(-16, Math.min(16, c[2]))], 0.05);
  }
  cam.follow(YS.orbit(orbit.tgt, orbit.yaw, orbit.pitch, orbit.dist), dt, Infinity);
  cam.update(aspect, dt);
  world.step(dt * speed);
  const R = world.renderPos(), parts = YS.spiderParts(g, spider, R, { eye: spider.held() ? P.eyeAngry : P.eye, eyeGlow: spider.held() ? 1 : undefined });
  const lit = light.frame(cam, spider.centroid(R), [...scenery, ...parts]);
  g.begin(cam);
  g.drawAll(scenery);
  if (!lit && spider.centroid(R)[1] > -0.5) g.shadows(parts);
  g.drawAll(parts);
  hud();
});
}
