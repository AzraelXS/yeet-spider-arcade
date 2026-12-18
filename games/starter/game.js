// Minigame: Starter — the smallest complete game. Tap the floor and the spider walks there.
// Copy games/starter/ to begin a new game; every piece below is the usual shape (see ENGINE.md).
{
const { boxM, model } = YS.math, P = YS.palette;
const canvas = document.getElementById('c');
const g = YS.Gfx(canvas);                               // renderer (null when the browser has no WebGL)
if (!g) { document.getElementById('status').textContent = 'WebGL is not available in this browser.'; throw 0; }

// ---- level: boxes are both the physics and the scenery ----
const S = 9, H = 0.8, T = 0.4;                        // floor half-size, fence height and thickness
const BOXES = [
  { min: [-S, -1, -S], max: [S, 0, S], kind: 'floor' },
  // a low fence: 'rim' and 'crate' boxes are seen and walked around by a wandering spider (spider.avoidKinds).
  // goTo() walks straight at its target, so keep the middle clear (or only send it where it can get to).
  { min: [-S, 0, -S], max: [S, H, -S + T], kind: 'rim' }, { min: [-S, 0, S - T], max: [S, H, S], kind: 'rim' },
  { min: [-S, 0, -S + T], max: [-S + T, H, S - T], kind: 'rim' }, { min: [S - T, 0, -S + T], max: [S, H, S - T], kind: 'rim' },
];
const world = YS.World();
world.setBoxes(BOXES);
const spider = YS.Spider(world, { home: { x: 0, z: 0, r: 5 } });  // home: wander, but stay near here
spider.place([0, 1.2, 0]);
world.on('post', () => { // game rules run every physics substep; here: yeeted off the stage -> put it back
  if (spider.centroid()[1] < -20) spider.place([0, 6, 0]);
});
const scenery = [
  ...YS.decorRocks(g, { rMin: 30, rMax: 50 }),
  ...BOXES.map(b => [g.M.box, boxM(b), b.kind === 'floor' ? P.concrete : P.orange, b.kind === 'floor' ? { chk: 1, spec: 0.15 } : { spec: 0.25 }]),
];

// ---- camera + input ----
const cam = YS.Camera({ fov: 50 });
const orbit = { yaw: 0.6, pitch: 0.5, dist: 12, tgt: [0, 0.6, 0] };
let marker = null;                                      // where the spider is heading
YS.Pointers(canvas, {
  drag(p, dx, dy, n) { if (n === 1) { orbit.yaw -= dx * 0.007; orbit.pitch = Math.max(0.1, Math.min(1.4, orbit.pitch + dy * 0.006)); } },
  zoomRange: [5, 30], zoom(f) { return orbit.dist = Math.max(5, Math.min(30, orbit.dist * f)); },
  tap(p) {                                              // tap -> point on the floor (y = 0) under the finger
    const d = cam.ray(p.x, p.y, canvas.clientWidth, canvas.clientHeight); if (d[1] > -0.01) return;
    const t = -cam.eye[1] / d[1], x = cam.eye[0] + d[0] * t, z = cam.eye[2] + d[2] * t;
    if (Math.abs(x) > S - 2 || Math.abs(z) > S - 2) return;  // inside the fence, with room for the legs
    marker = [x, 0, z];
    spider.goTo(x, z, () => { marker = null; spider.st.walk = false; YS.ui.toast('Made it!', 1000); });
    document.getElementById('hint').classList.add('gone');
  },
});

// ---- HUD ----
document.getElementById('hop').onclick = () => spider.yeet();
document.getElementById('reset').onclick = () => { marker = null; spider.place([0, 1.2, 0]); };
function hud() {
  const st = spider.st;
  YS.ui.text('status', st.air > 0.15 ? 'Wheee' : st.stun > 0 ? 'Dizzy' : marker ? 'On my way' : st.walk ? 'Wandering' : 'Waiting for a tap');
}

// ---- loop: step physics, move the camera, draw ----
// the light: sun shadows, sky in the shade, occlusion in the nooks (gfx.js YS.Lighting)
const light = YS.Lighting(g, { fine: 4 });
YS.loop(dt => {
  world.step(dt);
  const R = world.renderPos();                          // interpolated positions, smooth at any frame rate
  orbit.tgt = YS.math.lerp(orbit.tgt, spider.centroid(R), 0.05);
  cam.follow(YS.orbit(orbit.tgt, orbit.yaw, orbit.pitch, orbit.dist), dt, Infinity);
  cam.update(g.resize(), dt);
  const parts = YS.spiderParts(g, spider, R, { eye: marker ? P.eyeHappy : P.eye });  // dressed in the player's outfit
  const lit = light.frame(cam, spider.centroid(R), [...scenery, ...parts]);
  g.begin(cam);
  g.drawAll(scenery);
  if (marker) { const y = 0.6 + 0.15 * Math.sin(world.t * 5);  // a bobbing cone pointing down at the target
    g.draw(g.M.cone, model([-0.22, 0, 0], [0, -0.45, 0], [0, 0, 0.22], [marker[0], y, marker[2]]), P.orange, { e: 0.4 }); }
  if (!lit) g.shadows(parts);
  g.drawAll(parts);
  hud();
});
}
