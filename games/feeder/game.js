// Minigame: Feed the spider — it lives on a bouncy web. Pick snacks off the tray with tweezers,
// bring them to its face, and find out what it loves, hates, and what makes it spin.
{
const { add, sub, mul, dot, cross, len, norm, lerp, boxM, model, seg, ball, clamp } = YS.math, P = YS.palette;
const canvas = document.getElementById('c');
const g = YS.Gfx(canvas, { fogK: 0.018 });
const $ = id => document.getElementById(id);
if (!g) { $('status').textContent = 'WebGL is not available in this browser.'; throw 0; }

// ---- scene: lab floor, web on posts, snack table ----
const WEB_C = [0, 2.6, 0], WEB_R = 4.2, TRAY_Y = 1.45;
const BOXES = [
  { min: [-12, -1, -12], max: [12, 0, 12], kind: 'floor' },
  { min: [-2.2, 0, 3.9], max: [2.2, 1.35, 6.3], kind: 'table' },
  { min: [-2.05, 1.35, 4.0], max: [2.05, TRAY_Y, 6.2], kind: 'tray' },
];
const world = YS.World({ maxSpeed: 60 });
world.setBoxes(BOXES);
const web = YS.Web(world, { center: WEB_C, radius: WEB_R, rings: 7, spokes: 12 });
const spider = YS.Spider(world, { groundY: WEB_C[1] });
spider.st.walk = false;
spider.place([0, 3.6, 0], 0);

const SLOTS = [...[-1.35, -0.45, 0.45, 1.35].map(x => [x, TRAY_Y + 0.25, 4.55]), ...[-0.9, 0, 0.9].map(x => [x, TRAY_Y + 0.25, 5.6])];
// one prop per tray slot; what's in each slot is drawn at random from the FOODS pool (no doubles on the tray).
// Snacks the journal hasn't seen yet are 3x as likely, so new discoveries turn up sooner.
const foods = SLOTS.map(slot => ({ def: null, slot, prop: YS.Prop(world, { pos: slot, size: 0.2, r: 0.12, w: 4, fr: 0.7 }), state: 'tray', t: 0, still: 0 }));
function rollFood(f) {
  const used = new Set(foods.filter(o => o !== f && o.def).map(o => o.def.id));
  const pool = FOODS.filter(d => !used.has(d.id)), wt = d => (G.journal[d.id] ? 1 : 3);
  let r = Math.random() * pool.reduce((a, d) => a + wt(d), 0);
  for (const d of pool) if ((r -= wt(d)) < 0) return d;
  return pool[pool.length - 1] || f.def;
}
function restock(list) { for (const f of list) f.def = null; for (const f of list) f.def = rollFood(f); }

const rimNodes = web.ring[web.NR];
const scenery = [
  ...YS.decorRocks(g, { rMin: 40, rMax: 60 }),
  ...BOXES.map(b => [g.M.box, boxM(b), b.kind === 'floor' ? P.concrete : b.kind === 'table' ? P.crate : P.metal, b.kind === 'floor' ? { chk: 1, spec: 0.1 } : { spec: 0.4 }]),
  ...rimNodes.map((n, j) => [g.M.hex, seg(world.P[n].p, world.P[rimNodes[(j + 1) % rimNodes.length]].p, 0.09), P.metal, { spec: 1 }]),
  ...rimNodes.filter((_, j) => j % 2 === 0).map(n => [g.M.hex, seg(world.P[n].p, [world.P[n].p[0] * 1.08, 0, world.P[n].p[2] * 1.08], 0.1), P.orange, { spec: 0.6 }]),
];

// a napping ball slowly settles into the middle of the web instead of rolling off the edge
world.on('mid', () => {
  if (spider.st.pose !== 'ball') return;
  const c = spider.centroid();
  for (const i of spider.idx) { const pt = world.P[i]; pt.p[0] -= c[0] * 0.0015; pt.p[2] -= c[2] * 0.0015; pt.q[0] += (pt.p[0] - pt.q[0]) * 0.02; pt.q[2] += (pt.p[2] - pt.q[2]) * 0.02; }
});

// ---- game state ----
const G = { mode: 'idle', t: 0, belly: 0, journal: {}, fang: 0, swatted: false, cur: null, offWeb: 0, puffs: [], hover: null, grab: null };
window.__feed = { G, foods, spider, world, web, restock, get cam() { return cam; } };
restock(foods);
const flick = YS.FlickTracker();
const loved = () => Object.keys(G.journal).length;
function setMode(m) { G.mode = m; G.t = 0; }

// ---- camera ----
const cam = YS.Camera({ fov: 50 });
const view = { yaw: 0, pitch: 0.42, dist: 12 };
const camTarget = [0, 2.6, 2.4];

// ---- tweezers: dragging slides along a ramp plane from the tray up to the spider's mouth ----
function rampPoint(px, py) {
  const P0 = [0, TRAY_Y + 0.45, 5.0], P1 = add(spider.mouth(), [0, 0.1, 0]);
  let n = norm(cross([1, 0, 0], sub(P1, P0))); if (dot(n, sub(cam.eye, P0)) < 0) n = mul(n, -1);
  const d = cam.ray(px, py, canvas.clientWidth, canvas.clientHeight), den = dot(d, n);
  if (Math.abs(den) < 1e-4) return null;
  const p = add(cam.eye, mul(d, dot(sub(P0, cam.eye), n) / den));
  return [clamp(p[0], -4.5, 4.5), clamp(p[1], TRAY_Y + 0.35, 6), clamp(p[2], -2.5, 6.5)];
}
function pickFood(x, y) {
  let best = null, bd = 1e9;
  for (const f of foods) {
    if (f.state !== 'tray' && f.state !== 'free') continue;
    const s = cam.project(f.prop.centroid(), canvas.clientWidth, canvas.clientHeight); if (!s) continue;
    const d = Math.hypot(s[0] - x, s[1] - y); if (d < bd) { bd = d; best = f; }
  }
  return bd < 56 ? best : null;
}
YS.Pointers(canvas, {
  down(p, n) {
    if (n !== 1 || G.mode === 'sleep') return false;
    const f = pickFood(p.x, p.y); if (!f) return false;
    const i = f.prop.idx[2]; G.grab = { id: p.id, f };
    world.grab(i, world.P[i].p.slice()); f.state = 'held'; flick.reset(world.P[i].p.slice()); $('hint').classList.add('gone');
    return true;
  },
  drag(p, dx, dy, n) {
    if (G.grab && G.grab.id === p.id) { const t = rampPoint(p.x, p.y); if (t) { world.moveGrab(t); flick.add(t); } }
    else if (!G.grab && n === 1) { view.yaw = clamp(view.yaw - dx * 0.006, -0.9, 0.9); view.pitch = clamp(view.pitch + dy * 0.005, 0.12, 1.1); }
  },
  up(p) { if (G.grab && G.grab.id === p.id) { const f = G.grab.f; if (f.prop.holding()) { world.release(mul(flick.velocity(25), 1)); f.state = 'free'; f.t = 0; } G.grab = null; } },
  zoomRange: [7, 26], zoom(k) { return view.dist = clamp(view.dist * k, 7, 26); },
});
canvas.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !G.grab) { const r = canvas.getBoundingClientRect(); G.hover = rampPoint(e.clientX - r.left, e.clientY - r.top); } });
canvas.addEventListener('pointerleave', () => { G.hover = null; });
function tweezerParts(tip, closed) {
  const hd = norm([0.35, 1, 0.55]), H = add(tip, mul(hd, 2.6)), lt = norm(cross(hd, cam.basis.z)), gap = closed ? 0.05 : 0.24;
  return [
    [g.M.hex, seg(add(tip, mul(lt, gap / 2)), add(H, mul(lt, 0.12)), 0.035), P.pole, { spec: 1 }],
    [g.M.hex, seg(add(tip, mul(lt, -gap / 2)), add(H, mul(lt, -0.12)), 0.035), P.pole, { spec: 1 }],
    [g.M.box, model(mul(lt, 0.36), mul(hd, 0.5), mul(cross(lt, hd), 0.09), add(tip, mul(hd, 1.7))), P.orange, { spec: 0.5 }],
  ];
}

// ---- reactions ----
const fangTip = () => add(spider.mouth(), mul(spider.frame().z, 0.32));
function react(f) {
  if (f.prop.holding()) { world.release([0, 0, 0]); G.grab = null; }
  G.cur = f; const first = !G.journal[f.def.id];
  G.journal[f.def.id] = f.def.taste;
  spider.lookAt(null);
  if (f.def.taste === 'yuck') {
    setMode('reject'); G.swatted = false; f.state = 'free'; f.t = 0;
    spider.st.pose = 'flail'; YS.ui.toast(f.def.line || 'Yuck!', 1500);
  } else {
    setMode('eat'); f.state = 'eaten'; f.prop.kinematic(fangTip);
    YS.ui.toast('Nom!', 900);
  }
  if (first && loved() === FOODS.length) setTimeout(() => YS.ui.toast('Journal complete!', 2000), 1800);
  renderJournal();
}
const SUGAR_T = 4.2, SPARKLE = [[0.8, 0.4, 1], [1, 0.5, 0.85], [0.6, 0.9, 1], [1, 0.95, 0.5]];
function brain(dt) {
  G.t += dt;
  const mouth = spider.mouth(), st = spider.st;
  // the nearest snack in play
  let near = null, nd = 1e9;
  for (const f of foods) if (f.state === 'held' || f.state === 'free') { const d = len(sub(f.prop.centroid(), mouth)); if (d < nd) { nd = d; near = f; } }
  if (G.mode === 'idle') {
    if (near && near.state === 'held' && nd < 4.5) spider.lookAt(near.prop.centroid());
    else spider.lookAt([cam.eye[0], 0, cam.eye[2]]);
    if (near && nd < 0.75 && st.tone > 0.6 && st.pose === 'stand') react(near);
  } else if (G.mode === 'eat') {
    const f = G.cur; G.fang = Math.min(1, G.t / 0.25);
    f.prop.scale = 1 - clamp((G.t - 0.35) / 1.15, 0, 1);
    if (G.t > 1.6) {
      f.prop.hide(); f.state = 'gone'; f.t = 0; G.fang = 0;
      G.belly = Math.min(100, G.belly + f.def.belly);
      if (f.def.taste === 'spicy') { setMode('spicy'); YS.ui.toast('SPICY!', 1600); }
      else if (f.def.taste === 'sugar') { setMode('sugar'); G.hop = 0; YS.ui.toast('SUGAR RUSH!', 1600); }
      else setMode('happy');
    }
  } else if (G.mode === 'happy') {
    if (G.t < dt * 1.5) spider.launch([0, 5, 0], [0, 0, 0], 2); // a happy little bounce on the web
    st.walk = true; st.fwd = 0; st.gaitFreq = 3;
    if (G.t > 1.4) { st.walk = false; st.gaitFreq = 1.6; setMode(G.belly >= 100 ? 'sleep' : 'idle'); if (G.mode === 'sleep') fallAsleep(); }
  } else if (G.mode === 'spicy') {
    st.walk = true; st.fwd = 0; st.wander = 1.5; st.gaitFreq = 3.6;
    if (Math.random() < 0.5) G.puffs.push({ p: add(spider.frame().o, [(Math.random() - .5) * 0.6, 0.5, (Math.random() - .5) * 0.6]), t: 0 });
    if (G.t > 2.6) { st.wander = 0; st.gaitFreq = 1.6; st.walk = false; setMode('happy'); G.t = 0.5; }
  } else if (G.mode === 'sugar') {
    // it LOVES it, but the sugar makes it bonkers: frantic legs, ricocheting hops and spins around the web,
    // each hop nudged back toward the middle so it stays (mostly) on the web. Then a quick sugar crash.
    st.walk = true; st.fwd = 0; st.gaitFreq = 5.5; st.wander = Math.sin(G.t * 9) * 1.5;
    if (G.t < SUGAR_T && G.t >= G.hop && st.contacts > 0) { // only push off from a foothold, no mid-air double jumps
      const c = spider.centroid(), home = [-(c[0] - WEB_C[0]) * 1.2, 0, -(c[2] - WEB_C[2]) * 1.2];
      spider.launch([home[0] + (Math.random() - .5) * 3, 5.5 + Math.random() * 3.5, home[2] + (Math.random() - .5) * 3],
        [(Math.random() - .5) * 5, (Math.random() - .5) * 14, (Math.random() - .5) * 5], 3);
      G.hop = G.t + 0.38 + Math.random() * 0.3;
      if (Math.random() < 0.6) G.puffs.push({ p: add(spider.frame().o, [(Math.random() - .5) * 0.8, 0.3, (Math.random() - .5) * 0.8]), t: 0, c: SPARKLE[Math.floor(Math.random() * SPARKLE.length)] });
    }
    if (G.t > SUGAR_T) { st.wander = 0; st.gaitFreq = 1.6; st.walk = false; st.stun = 0.9; YS.ui.toast('...sugar crash', 1400); setMode('happy'); G.t = 0.5; }
  } else if (G.mode === 'reject') {
    const f = G.cur;
    if (!G.swatted && G.t > 0.12) { // the swat: send the snack flying away from the face
      G.swatted = true;
      const away = sub(f.prop.centroid(), spider.frame().o); away[1] = 0;
      const dir = len(away) > 0.1 ? norm(away) : spider.frame().z;
      f.prop.launch(add(mul(dir, 6 + Math.random() * 3), [(Math.random() - .5) * 3, 7, 0]));
    }
    if (G.t > 1.3) { st.pose = 'stand'; setMode('idle'); }
  }
  // snacks: thrown or swatted ones poof back to the tray once they settle or hit the floor
  for (const f of foods) {
    f.t += dt;
    if (f.state === 'free') {
      const c = f.prop.centroid(), slow = len(f.prop.velocity()) < 0.4;
      f.still = slow ? f.still + dt : 0;
      const onTray = Math.abs(c[0]) < 2.1 && c[2] > 3.9 && c[2] < 6.3 && c[1] < TRAY_Y + 0.6;
      if ((c[1] < 0.6 && f.t > 0.8) || (f.still > 2.5 && !onTray) || c[1] < -5) { f.prop.place(f.slot); f.state = 'tray'; }
      else if (f.still > 0.6 && onTray) f.state = 'tray';
    } else if (f.state === 'gone' && f.t > 3) { restock([f]); f.prop.place(f.slot); f.state = 'tray'; } // eaten: a fresh random snack
  }
  // fell off the web? hop back on
  const sc = spider.centroid();
  G.offWeb = sc[1] < 1.8 || Math.hypot(sc[0] - WEB_C[0], sc[2] - WEB_C[2]) > WEB_R + 0.6 ? G.offWeb + dt : 0;
  if (G.offWeb > 1.5) { const zz = G.mode === 'sleep'; spider.place([0, 3.8, 0], 0, zz); spider.st.pose = zz ? 'ball' : 'stand'; G.offWeb = 0; YS.ui.toast('Back on the web!', 1200); }
}
function fallAsleep() {
  spider.st.pose = 'ball'; spider.lookAt(null); YS.ui.toast('Zzz...', 1800);
  setTimeout(() => { $('stitle').textContent = 'Belly full!'; $('ssub').textContent = `It curled up for a nap. You've found ${loved()} of ${FOODS.length} snack reactions.`; $('sleepy').hidden = false; }, 2000);
}
$('wake').onclick = () => { $('sleepy').hidden = true; G.belly = 0; spider.st.pose = 'stand'; setMode('idle'); YS.ui.toast('Morning!', 1000); };
$('snacks').onclick = () => {
  const fresh = foods.filter(f => f.state !== 'eaten' && !(G.mode === 'reject' && f === G.cur));
  for (const f of fresh) { if (f.prop.holding()) world.release(); f.prop.place(f.slot); f.state = 'tray'; }
  restock(fresh); G.grab = null;
};
$('jbtn').onclick = () => { renderJournal(); G.sleepyWasOpen = !$('sleepy').hidden; $('sleepy').hidden = true; $('journal').hidden = false; };
$('jclose').onclick = () => { $('journal').hidden = true; if (G.sleepyWasOpen && G.mode === 'sleep') $('sleepy').hidden = false; };
const VERDICT = { love: 'Loved it', yuck: 'Yuck!', spicy: 'Spicy!', sugar: 'SUGAR RUSH!' };
function renderJournal() {
  $('jlist').innerHTML = FOODS.map(d => `<li class="${G.journal[d.id] || 'unknown'}"><span>${G.journal[d.id] ? d.name : '???'}</span><b>${G.journal[d.id] ? VERDICT[G.journal[d.id]] : 'Not tried'}</b></li>`).join('');
  YS.ui.text('jcount', `${loved()}/${FOODS.length}`);
}
renderJournal();

// ---- main loop ----
let first = true;
// the light: sun shadows, sky in the shade, occlusion in the nooks (gfx.js YS.Lighting)
const light = YS.Lighting(g, { fine: 4 });
YS.loop((dt, now) => {
  const aspect = g.resize();
  if (first) { view.dist = Math.min(24, 12 * Math.max(1, 0.85 / aspect)); first = false; }
  cam.follow(YS.orbit(camTarget, view.yaw, view.pitch, view.dist), dt, 8);
  cam.update(aspect, dt);
  brain(dt);
  world.step(dt);
  const R = world.renderPos();

  // spider look per mood
  const m = G.mode, st = spider.st;
  const look = m === 'reject' ? { eye: P.eyeAngry, squint: 0.6, eyeGlow: 1 }
    : m === 'spicy' ? { eye: P.orange, squint: 0.35, eyeGlow: 1 }
    : m === 'sugar' ? { eye: SPARKLE[Math.floor(G.t * 8) % SPARKLE.length], squint: 0, eyeGlow: 1 }
    : m === 'eat' || m === 'happy' ? { eye: P.eyeHappy, squint: 0.5, eyeGlow: 1 }
    : m === 'sleep' ? { eyeGlow: 0.06, squint: 0.9 }
    : { eyeGlow: st.look && G.grab ? 1 : undefined };
  const parts = YS.spiderParts(g, spider, R, { ...look, fang: G.fang });
  const items = [];
  for (const f of foods) if (!f.prop.hidden && f.prop.scale > 0.02) items.push(...f.def.draw(g, f.prop.frameOf(R), f.prop.scale));
  // glug: blobs travelling from the snack into the spider while it drinks
  if (m === 'eat' && G.t > 0.3 && G.t < 1.5) for (let k = 0; k < 3; k++) { const a = ((G.t * 2.2 + k / 3) % 1); items.push([g.M.ico0, ball(lerp(fangTip(), spider.frameOf(R).o, a), 0.06), G.cur.def.id === 'jelly' ? jellyCol(k / 3 - a * 0.5, performance.now() / 1000) : G.cur.def.id === 'popsicle' ? [0.72, 0.42, 0.98] : P.eye, { e: 1 }]); }
  G.puffs = G.puffs.filter(p => (p.t += dt) < 1.1);
  for (const p of G.puffs) items.push([g.M.ico0, ball(add(p.p, [0, p.t * 1.6, 0]), 0.08 + p.t * 0.18), p.c || P.white, { e: 0.7 - p.t * 0.5 }]);
  // tweezers: on the held snack, following the mouse, or parked beside the tray
  const held = G.grab && G.grab.f.prop.holding();
  const tip = held ? R[world.grabbed] : G.hover || [2.9, TRAY_Y + 0.5, 5.4];
  const tw = tweezerParts(tip, held);

  const webParts = web.parts(g, R), lit = light.frame(cam, spider.centroid(R), [...scenery, ...webParts, ...parts, ...items, ...tw]);
  g.begin(cam);
  g.drawAll(scenery);
  g.drawAll(webParts);
  if (!lit) g.shadows(items.concat(parts));
  g.drawAll(parts); g.drawAll(items); g.drawAll(tw);

  // HUD
  YS.ui.text('status', { idle: held ? (len(sub(R[world.grabbed], spider.mouth(R))) < 4.5 ? 'Ooh, what is that?' : 'Bring it to the spider’s face') : 'Grab a snack with the tweezers', eat: 'Nom nom nom', happy: 'Delicious!', spicy: 'SPICY!', sugar: 'WHEEEEE!', reject: (G.cur && G.cur.def.line) || 'Yuck!', sleep: 'Full. Zzz...' }[m]);
  $('belly').style.width = G.belly + '%';
});
}
