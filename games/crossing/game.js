// Minigame: Spider crossing — hop the spider across lanes of traffic, rail lines and roadside junk.
// The world is a grid: columns across (x), rows going forward (-z). Each hop is a real physics launch aimed from
// wherever the spider actually is to the next cell's centre, so it never drifts off the grid. Vehicles are boxes
// that move with time; touching one yeets the spider, and it drops back onto the last grass strip it stood on.
// Levels are made a few groups of lanes at a time and stack end to end; each ends on a finish line.
{
const { add, sub, mul, dot, cross, norm, model, lerp, clamp, boxM } = YS.math, P = YS.palette, X = YS.cross;
const canvas = document.getElementById('c');
const g = YS.Gfx(canvas, { fogK: 0.016 });
if (!g) { document.getElementById('status').textContent = 'WebGL is not available in this browser.'; throw 0; }

// ---- grid ----
const CW = 4, D = 4, COLS = 3;            // column width, row depth, columns go -COLS..COLS
const XW = 46;                             // lanes run from -XW to XW; vehicles wrap around out of sight
const EDGE = COLS * CW + CW / 2;           // the playable strip is |x| < EDGE
const HOP_T = 0.5, GRAV = 22;              // hop flight time (s) and the world's gravity
const cellX = c => c * CW, rowZ = r => -r * D;
const R = Math.random, pick = a => a[Math.floor(R() * a.length)];
const COL = { grassA: [0.3, 0.56, 0.3], grassB: [0.34, 0.62, 0.33], road: [0.2, 0.21, 0.24], line: [0.92, 0.9, 0.8], kerb: [0.6, 0.62, 0.66],
  gravel: [0.36, 0.32, 0.3], sleeper: [0.4, 0.28, 0.2], steel: [0.7, 0.73, 0.78], leaf: [0.2, 0.45, 0.25], leaf2: [0.26, 0.52, 0.28], trunk: [0.42, 0.3, 0.2] };

// ---- level generation ----
const rows = [], levels = [];
function grassRow(i, level, finish = false) { return { i, type: 'grass', level, finish, junk: [] }; }
function roadRow(i, k, dir) {
  const speed = Math.min(14, (2.8 + R() * 3.2) * (1 + 0.13 * (k - 1)));
  const kinds = speed > 5.5 ? ['car', 'car', 'car', 'taxi', 'icecream'] : ['bus', 'truck', 'garbage', 'fire', 'icecream', 'car', 'car'];
  const row = { i, type: 'road', dir, speed, vehicles: [] }, minGap = Math.max(4.5, 12 - 0.8 * k);
  let x = -XW + R() * 6;
  for (;;) {
    const m = X.vehicle(pick(kinds));
    if (x + m.len + minGap > XW) break;   // leave at least minGap where the lane wraps round too
    row.vehicles.push({ m, x0: x + m.len / 2, box: { min: [0, 0, 0], max: [0, 0, 0], kind: 'vehicle' } });
    x += m.len + minGap + R() * 10;
  }
  return row;
}
function railRow(i, k) {
  const period = 8 + R() * 5, m = X.train(3 + Math.floor(R() * 3));
  return { i, type: 'rail', dir: R() < 0.5 ? 1 : -1, speed: 30 + 2 * k, period, phase: R() * period, m, box: { min: [0, -50, 0], max: [0, -50, 0], kind: 'vehicle' } };
}
function addJunk(row, n) {
  const free = [];
  for (let c = -COLS; c <= COLS; c++) free.push(c);
  for (let j = 0; j < n && free.length > 3; j++) {
    const c = free.splice(Math.floor(R() * free.length), 1)[0], m = X.junk(pick(X.JUNK_KINDS));
    row.junk.push({ col: c, m, box: X.placeBox({ min: [0, 0, 0], max: [0, 0, 0], kind: 'junk' }, m, cellX(c), rowZ(row.i), 1) });
  }
}
function genLevel(k) {
  let i = k === 1 ? 0 : levels[k - 2].end;
  const start = i;
  if (k === 1) rows[0] = grassRow(0, 1);
  const groups = Math.min(2 + k, 7);
  for (let gi = 0; gi < groups; gi++) {
    if (k >= 2 && R() < 0.22) { i++; rows[i] = railRow(i, k); }
    else {
      const n = 1 + Math.floor(R() * Math.min(k + 1, 4));
      let dir = R() < 0.5 ? 1 : -1;
      for (let j = 0; j < n; j++) { i++; rows[i] = roadRow(i, k, dir); dir = -dir; }
    }
    i++; const last = gi === groups - 1;
    rows[i] = grassRow(i, k, last);
    if (!last && R() < 0.4 + 0.08 * k) addJunk(rows[i], 1 + Math.floor(R() * Math.min(3, k)));
  }
  levels.push({ k, start, end: i });
  floor.min[2] = rowZ(i + 30);
}

// ---- moving things: positions are a function of time, so physics and drawing agree ----
const wrap = x => ((x + XW) % (2 * XW) + 2 * XW) % (2 * XW) - XW;
const vehX = (row, v, t) => wrap(v.x0 + row.dir * row.speed * t);
function trainAt(row, t) { // {x, active, warn}: the train crosses once per period, with a warning before it
  const u = ((t + row.phase) % row.period + row.period) % row.period, span = 2 * XW + row.m.len;
  return { x: row.dir * (-XW - row.m.len / 2 + u * row.speed), active: u * row.speed < span, warn: u > row.period - 2.5 || u * row.speed < span };
}

// ---- physics ----
const floor = { min: [-XW - 12, -1, 0], max: [XW + 12, 0, 4 * D], kind: 'floor' };
const world = YS.World({ maxSpeed: 90 });
const spider = YS.Spider(world, { avoidKinds: [] });        // no wandering eyes: the player steers
spider.st.walk = false;
genLevel(1); genLevel(2);

let cur = { col: 0, row: 0 }, check = { col: 0, row: 0 };  // logical cell, and where to come back to after a bonk
let hopAt = -9, queued = null, landed = true, dropping = false;
let bonked = false, bonkUntil = 0, lastHit = -9, bonks = 0, level = 1, maxRow = 0, cheerUntil = 0, near = [];
let best = 0; try { best = +localStorage.getItem('ys-crossing-best') || 0; } catch (e) {}
const bestAtStart = best;
spider.place([0, 1.2, 0], Math.PI);

function activeRows(c) { // rows close enough to matter for physics
  const r = Math.round(-c[2] / D), out = [];
  for (let i = r - 2; i <= r + 2; i++) if (rows[i]) out.push(rows[i]);
  return out;
}
world.on('pre', () => {
  const t = world.t;
  for (const row of near) {
    const z = rowZ(row.i);
    if (row.type === 'road') for (const v of row.vehicles) X.placeBox(v.box, v.m, vehX(row, v, t), z, row.dir, 0.25);
    if (row.type === 'rail') { const tr = trainAt(row, t); if (tr.active) X.placeBox(row.box, row.m, tr.x, z, row.dir, 0.25); else row.box.min[1] = row.box.max[1] = -50; }
  }
  // hit test: any body particle touching a vehicle box
  for (const row of near) {
    if (row.type === 'grass') continue;
    const list = row.type === 'road' ? row.vehicles.map(v => v.box) : [row.box];
    for (const b of list) for (const i of spider.body) {
      const p = world.P[i].p, r = world.P[i].r + 0.1;
      if (p[0] > b.min[0] - r && p[0] < b.max[0] + r && p[1] > b.min[1] - r && p[1] < b.max[1] + r && p[2] > b.min[2] - r && p[2] < b.max[2] + r) { bonk(row); return; }
    }
  }
});
// keep it upright and facing forward (-z). Each hop's spin does most of it (see hop); on the ground, a gentle twist on
// the head and tail with a little damping holds the heading. It stays off in the air so the damping can't eat the hop's spin.
// fixSpin(T): the angular velocity that turns the body from its current orientation to upright-facing-forward in T seconds
const GOAL = { x: [-1, 0, 0], y: [0, 1, 0], z: [0, 0, -1] };
function fixSpin(T) {
  const f = spider.frame();
  let v = [0, 0, 0], tr = 0;
  for (const k of ['x', 'y', 'z']) { v = add(v, mul(cross(f[k], GOAL[k]), 0.5)); tr += dot(f[k], GOAL[k]); }
  const s = Math.hypot(v[0], v[1], v[2]);   // |v| = sin(angle), trace = 1 + 2 cos(angle)
  return s < 1e-6 ? [0, 0, 0] : mul(v, Math.atan2(s, (tr - 1) / 2) / s / T);
}
const LET_GO = 0.12; // s after a launch when the feet don't grip, so a foot still pressed down can't pivot it into a nose-dive
world.on('mid', DT => {
  if (bonked || spider.held()) return;
  if (world.t - hopAt < LET_GO) { for (const i of spider.legParts) world.P[i].frMul = 0; return; }
  if (!spider.st.contacts) return;
  const F = world.P[spider.FRONT], B = world.P[spider.BACK], f = spider.frame();
  const fz = norm([f.z[0], 0, f.z[2]]), fx = norm([f.x[0], 0, f.x[2]]), err = sub([0, 0, -1], fz), k = 14 * DT * DT;
  for (let a = 0; a < 3; a++) { F.p[a] += err[a] * k; B.p[a] -= err[a] * k; }
  const rel = dot(sub(sub(F.p, F.q), sub(B.p, B.q)), fx) * 0.04;
  for (let a = 0; a < 3; a++) { F.q[a] += fx[a] * rel / 2; B.q[a] -= fx[a] * rel / 2; }
});

const BONK_WORDS = ['BONK!', 'Beep beep!', 'Yeeted!', 'Honk honk!', 'Splat... nope, bounce!', 'Wheee!'];
function bonk(row) {
  if (world.t - lastHit < 0.5) return;
  lastHit = world.t;
  if (!bonked) { bonks++; bonkUntil = world.t + 2.4; YS.ui.toast(row.type === 'rail' ? 'CHOO CHOO!' : pick(BONK_WORDS), 1300); }
  bonked = true; queued = null; dropping = false;
  const sp = Math.min(row.speed, 16);   // thrown faster than the vehicle, so it isn't caught again straight away
  spider.launch([row.dir * (sp * 1.4 + 4 + R() * 3), 9 + sp * 0.5 + R() * 3, (R() - 0.5) * 6], [(R() - 0.5) * 14, (R() - 0.5) * 10, (R() - 0.5) * 14], 5);
  cam.shake(0.35, 0.6);
}
function respawn() {
  bonked = false; cur = { ...check }; dropping = true; landed = false; hopAt = world.t;
  spider.place([cellX(cur.col), 4.5, rowZ(cur.row)], Math.PI);
}

// ---- hopping ----
const blocked = (c, r) => rows[r] && rows[r].type === 'grass' && rows[r].junk.some(j => j.col === c);
const ready = () => landed && !bonked && !dropping && world.t - hopAt > HOP_T * 0.8;
function hop(dc, dr) {
  hideHint();
  if (bonked || dropping) return;
  if (!ready()) { queued = [dc, dr]; return; }
  const c = cur.col + dc, r = cur.row + dr, ctr = spider.centroid();
  if (Math.abs(c) > COLS || r < 0 || !rows[r] || blocked(c, r)) { // can't go there: a little hop on the spot
    spider.launch([(cellX(cur.col) - ctr[0]) * 2, 3.5, (rowZ(cur.row) - ctr[2]) * 2], fixSpin(0.32));  // ~0.32 s in the air
    YS.ui.toast(blocked(c, r) ? 'Junk in the way!' : Math.abs(c) > COLS ? 'Edge of the road!' : 'No going back!', 900);
  } else {
    cur = { col: c, row: r };
    // with a spin that lands it upright and facing forward: whatever it drifted or tipped by is undone in the flight
    spider.launch([(cellX(c) - ctr[0]) / HOP_T, GRAV * HOP_T / 2, (rowZ(r) - ctr[2]) / HOP_T], fixSpin(HOP_T));
  }
  hopAt = world.t; landed = false;
}
function onLand() {
  landed = true; dropping = false;
  const row = rows[cur.row];
  if (row.type === 'grass') check = { ...cur };
  if (cur.row > maxRow) {
    maxRow = cur.row;
    if (maxRow > best) { if (best === bestAtStart && bestAtStart > 0) YS.ui.toast('New best!', 1200); best = maxRow; try { localStorage.setItem('ys-crossing-best', best); } catch (e) {} }
  }
  if (row.finish && row.level === level) levelUp();
}
function levelUp() {
  level++; genLevel(level + 1); cheerUntil = world.t + 2.2;
  YS.ui.toast(`Level ${level}!`, 1800);
  confetti(spider.centroid());
}
world.on('post', () => {
  if (bonked) { if (world.t > bonkUntil) respawn(); return; }
  if (spider.centroid()[1] < -15) { respawn(); return; }
  if (!landed && world.t - hopAt > 0.25 && spider.st.contacts > 0) onLand();
  if (queued && ready()) { const q = queued; queued = null; hop(q[0], q[1]); }   // a tap during a hop: go as soon as it lands
});

// ---- confetti for a cleared level ----
const bits = [];
function confetti(c) {
  for (let i = 0; i < 70; i++) {
    const a = R() * Math.PI * 2, s = 2 + R() * 6;
    bits.push({ p: add(c, [0, 1, 0]), v: [Math.cos(a) * s, 8 + R() * 8, Math.sin(a) * s], col: pick(X.PAINTS), life: 2 + R(), spin: R() * 6 });
  }
}

// ---- static scenery, built once per row ----
const kerb = (z, items) => items.push([g.M.box, boxM({ min: [-XW, 0, z - 0.18], max: [XW, 0.06, z + 0.18] }), COL.kerb, { spec: 0.2 }]);
function tree(items, x, z) {
  const s = 0.8 + R() * 0.5;
  items.push([g.M.hex, model([0.25, 0, 0], [0, 1.2 * s, 0], [0, 0, 0.25], [x, 0.6 * s, z]), COL.trunk, {}]);
  items.push([g.M.cone, model([1.5 * s, 0, 0], [0, 2 * s, 0], [0, 0, 1.5 * s], [x, 2.0 * s, z]), COL.leaf, { spec: 0.15 }]);
  items.push([g.M.cone, model([1.05 * s, 0, 0], [0, 1.6 * s, 0], [0, 0, 1.05 * s], [x, 3.0 * s, z]), COL.leaf2, { spec: 0.15 }]);
}
function rowStatic(i) {
  const row = rows[i] || (rows[i] = i < 0 ? grassRow(i, 0) : null);
  if (!row) return null;
  if (row.items) return row;
  const z = rowZ(i), items = [], shadow = [], type = row.type, next = rows[i + 1], prev = rows[i - 1];
  const ground = type === 'grass' ? (i % 2 ? COL.grassA : COL.grassB) : type === 'road' ? COL.road : COL.gravel;
  items.push([g.M.box, boxM({ min: [-XW - 12, -1, z - D / 2], max: [XW + 12, 0, z + D / 2] }), ground, { spec: type === 'road' ? 0.25 : 0.1 }]);
  if (type === 'road') {
    if (next && next.type === 'road') for (let x = -XW; x < XW; x += 4) items.push([g.M.box, boxM({ min: [x, 0, z - D / 2 - 0.08], max: [x + 2, 0.01, z - D / 2 + 0.08] }), COL.line, { spec: 0.2 }]);
    if (!next || next.type !== 'road') kerb(z - D / 2, items);
    if (!prev || prev.type !== 'road') kerb(z + D / 2, items);
  }
  if (type === 'rail') {
    for (let x = -36; x <= 36; x += 1.6) items.push([g.M.box, boxM({ min: [x - 0.25, 0, z - 1.6], max: [x + 0.25, 0.08, z + 1.6] }), COL.sleeper, { spec: 0.1 }]);
    for (const s of [-0.75, 0.75]) items.push([g.M.box, boxM({ min: [-XW, 0.08, z + s - 0.08], max: [XW, 0.2, z + s + 0.08] }), COL.steel, { spec: 1 }]);
    for (const s of [-1, 1]) { // crossing signal posts at the edges of the playable strip
      const x = s * (EDGE + 1);
      items.push([g.M.hex, model([0.12, 0, 0], [0, 3, 0], [0, 0, 0.12], [x, 1.5, z + 1.8]), COL.kerb, { spec: 0.6 }]);
      items.push([g.M.box, model([1.2, 0, 0], [0, 0.4, 0], [0, 0, 0.15], [x, 2.6, z + 1.8]), P.dark, {}]);
      shadow.push(items[items.length - 2]);
    }
  }
  if (type === 'grass') {
    for (const j of row.junk) { const it = X.draw(g, [], j.m, cellX(j.col), z, 1); items.push(...it); shadow.push(...it); }
    for (const s of [-1, 1]) for (let n = 0; n < 2; n++) if (R() < 0.8) tree(items, s * (EDGE + 3 + R() * 18), z + (R() - 0.5) * 2);
    if (row.finish) { // finish line: two posts and a chequered banner high over the strip
      for (const s of [-1, 1]) items.push([g.M.hex, model([0.2, 0, 0], [0, 5.6, 0], [0, 0, 0.2], [s * EDGE, 2.8, z]), P.pole, { spec: 0.8 }]);
      for (let n = 0; n < 14; n++) for (let m = 0; m < 2; m++)
        items.push([g.M.box, model([EDGE * 2 / 14, 0, 0], [0, 0.45, 0], [0, 0, 0.1], [-EDGE + (n + 0.5) * EDGE * 2 / 14, 5.15 + m * 0.45, z]), (n + m) % 2 ? P.white : P.dark, { spec: 0.3 }]);
      for (let n = 0; n < 14; n++) items.push([g.M.box, model([0.9, 0, 0], [0, 0.03, 0], [0, 0, 0.9], [-EDGE + (n + 0.5) * EDGE * 2 / 14, 0.01, z]), n % 2 ? P.white : P.dark, {}]);
    }
  }
  row.items = items; row.shadow = shadow;
  return row;
}

// ---- camera + input ----
const cam = YS.Camera({ fov: 45 });
let camT = [0, 0.5, -3];
let hintGone = false;
const hint = document.getElementById('hint');
function hideHint() { if (!hintGone) { hintGone = true; hint.classList.add('gone'); } }
YS.Pointers(canvas, {
  tap() { hop(0, 1); },
  up(p) {
    const dx = p.x - p.x0, dy = p.y - p.y0;
    if (Math.hypot(dx, dy) < 30) return;
    if (Math.abs(dx) > Math.abs(dy)) hop(Math.sign(dx), 0); else hop(0, dy < 0 ? 1 : -1);
  },
});
const KEYS = { ArrowUp: [0, 1], w: [0, 1], ' ': [0, 1], ArrowDown: [0, -1], s: [0, -1], ArrowLeft: [-1, 0], a: [-1, 0], ArrowRight: [1, 0], d: [1, 0] };
addEventListener('keydown', e => {
  const k = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (!k || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.closest && e.target.closest('button, a') && (e.key === ' ' || e.key === 'Enter')) return; // let buttons be buttons
  e.preventDefault(); hop(k[0], k[1]);
});
const $ = id => document.getElementById(id);
$('fwd').onclick = () => hop(0, 1); $('back').onclick = () => hop(0, -1);
$('left').onclick = () => hop(-1, 0); $('right').onclick = () => hop(1, 0);

// ---- HUD ----
function hud() {
  const st = spider.st;
  let warn = false;
  for (let i = cur.row - 1; i <= cur.row + 2; i++) if (rows[i] && rows[i].type === 'rail' && trainAt(rows[i], world.t).warn) warn = true;
  YS.ui.text('status', bonked ? 'Bonk! Back to the grass...' : dropping ? 'Dropping back in' : world.t < cheerUntil ? `Level ${level}: faster traffic!`
    : warn ? 'Train coming!' : !landed ? 'Hop!' : rows[cur.row].type === 'grass' ? 'Safe on the grass' : 'Watch the traffic!');
  YS.ui.text('lvl', String(level)); YS.ui.text('rows', String(maxRow)); YS.ui.text('bonks', String(bonks)); YS.ui.text('best', String(best));
  return st;
}

// ---- loop ----
const tint = [0.02, 0.03, 0.05];
YS.loop(dt => {
  const c0 = spider.centroid();
  near = activeRows(c0);
  world.setBoxes([floor, ...near.flatMap(r => r.type === 'grass' ? r.junk.map(j => j.box) : r.type === 'road' ? r.vehicles.map(v => v.box) : [r.box])]);
  world.step(dt);
  const Rp = world.renderPos(), rt = world.renderTime(), c = spider.centroid(Rp);

  // camera: behind and above, looking a few rows ahead; frames more width on narrow screens
  const aspect = g.resize(), dist = clamp(13 / (Math.tan(cam.fov / 2) * aspect), 20, 38);
  const follow = bonked ? [clamp(c[0], -16, 16), c[2]] : [cellX(cur.col), rowZ(cur.row)];
  camT = lerp(camT, [follow[0] * (aspect < 1 ? 0.75 : 0.45), 0.5, follow[1] - 4], YS.math.damp(4, dt));
  cam.follow(YS.orbit(camT, 0.22, 0.95, dist), dt, Infinity);
  cam.update(aspect, dt);

  // gather the scene: rows from a few behind to well ahead
  const r0 = Math.round(-camT[2] / D) - 6, r1 = r0 + 22, scenery = [], dyn = [], shadow = [];
  for (let i = r0; i <= r1; i++) {
    const row = rowStatic(i); if (!row) continue;
    scenery.push(...row.items); shadow.push(...row.shadow);
    const z = rowZ(i);
    if (row.type === 'road') for (const v of row.vehicles) {
      const x = vehX(row, v, rt); if (Math.abs(x - camT[0]) > 40) continue;
      X.draw(g, dyn, v.m, x, z, row.dir, x * row.dir, rt);
    }
    if (row.type === 'rail') {
      const tr = trainAt(row, rt);
      if (tr.active) X.draw(g, dyn, row.m, tr.x, z, row.dir, tr.x * row.dir, rt);
      for (const s of [-1, 1]) for (const k of [-1, 1]) { // the signal lamps: alternate red flashes while a train is due
        const on = tr.warn && ((rt * 2.5 + (k > 0 ? 0.5 : 0)) % 1 < 0.5);
        dyn.push([g.M.oct, model([0.22, 0, 0], [0, 0, 0.1], [0, 0.22, 0], [s * (EDGE + 1) + k * 0.4, 2.6, rowZ(i) + 1.9]), on ? [1, 0.15, 0.1] : [0.25, 0.08, 0.08], { e: on ? 1 : 0.1 }]);
      }
    }
  }
  const happy = world.t < cheerUntil;
  const parts = YS.spiderParts(g, spider, Rp, { eye: bonked ? P.eyeAngry : happy ? P.eyeHappy : P.eye, squint: bonked || happy ? 0.6 : 0 });
  for (let i = bits.length - 1; i >= 0; i--) {
    const b = bits[i]; b.v[1] -= GRAV * 0.5 * dt; b.p = add(b.p, mul(b.v, dt)); b.life -= dt;
    if (b.life <= 0 || b.p[1] < 0) { bits.splice(i, 1); continue; }
    const a = rt * 5 + b.spin;
    dyn.push([g.M.box, model([0.25 * Math.cos(a), 0.25 * Math.sin(a), 0], [0, 0, 0.12], [-0.06 * Math.sin(a), 0.06 * Math.cos(a), 0], b.p), b.col, { e: 0.6 }]);
  }

  g.begin(cam);
  g.drawAll(scenery);
  g.shadows(shadow.concat(dyn, parts));
  g.drawAll(dyn);
  g.drawAll(parts);
  g.blended(() => { // dim the ground outside the playable strip
    const z0 = rowZ(r1) - D / 2, z1 = rowZ(r0) + D / 2;
    for (const s of [-1, 1]) g.draw(g.M.box, boxM({ min: [s > 0 ? EDGE : -XW - 12, 0, z0], max: [s > 0 ? XW + 12 : -EDGE, 0.03, z1] }), tint, { alpha: 0.38 });
  });
  hud();
});
}
