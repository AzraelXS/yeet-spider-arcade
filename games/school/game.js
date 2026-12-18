// Minigame: Spider school. You are the teacher spider. Stand in the gold circle at the front of the class and
// whatever you do (wave, clap, flip, sing, sneeze...) the little spiders copy, one beat after you. Walk out of the
// circle and it's recess: the class runs about until you come back and call "Class, class!".
{
const { add, sub, mul, lerp, model, boxM, ball, seg, rng } = YS.math, P = YS.palette;
const canvas = document.getElementById('c');
const FOG = [0.99, 0.94, 0.85];
// the sun comes in steep over the window wall (the room has no ceiling): see `light` below
const g = YS.Gfx(canvas, { fog: FOG, fogK: 0.011, light: YS.math.norm([0.5, -1, 0.15]) });
if (!g) { document.getElementById('status').textContent = 'WebGL is not available in this browser.'; throw 0; }
const $ = id => document.getElementById(id);

// crayon box
const C = {
  red: [0.96, 0.3, 0.28], orange: [1, 0.6, 0.2], yellow: [1, 0.84, 0.25], green: [0.4, 0.8, 0.38], blue: [0.3, 0.6, 0.98],
  purple: [0.62, 0.45, 0.95], pink: [1, 0.5, 0.72], wood: [0.78, 0.56, 0.34], wood2: [0.72, 0.5, 0.3], wood3: [0.84, 0.62, 0.4],
  wallA: [1, 0.9, 0.62], wallB: [0.66, 0.88, 0.78], board: [0.16, 0.34, 0.27], chalk: [0.97, 0.97, 0.92], cream: [1, 0.97, 0.88],
  sky: [0.62, 0.86, 1], gold: [1, 0.78, 0.15], rug: [0.36, 0.55, 0.95], white: [1, 1, 1], dark: [0.2, 0.17, 0.15],
};
const CRAYONS = [C.red, C.orange, C.yellow, C.green, C.blue, C.purple, C.pink];

// ---- the room: walls on all four sides; the ones between you and the class are cut away ----
const RX = 11, RZ = 9, WT = 0.5, WH = 6;            // half-width, half-depth, wall thickness, height (drawn)
const CIRCLE = { x: 0, z: -5, r: 1.7 };              // the teacher's spot
const CLASS_C = [0, 0, 1.4];                         // middle of the class
const SEATS = [];
for (const [z, xs] of [[0, [-4.5, -1.5, 1.5, 4.5]], [2.8, [-4.5, -1.5, 1.5, 4.5]]]) for (const x of xs) SEATS.push({ x, z });
const DESK = { min: [5, 0, -8.6], max: [8.6, 1.5, -6.6], kind: 'desk' };
const SHELF = { min: [-RX, 0, -1.6], max: [-RX + 1.1, 2.4, 2.6], kind: 'shelf' };
const BLOCKS = [
  { at: [8.6, 7.1], s: 1, c: C.red }, { at: [9.7, 7.3], s: 1, c: C.blue }, { at: [9.1, 7.15], s: 1, c: C.yellow, y: 1 },
  { at: [-9.2, 7.2], s: 0.9, c: C.green }, { at: [-8.1, 7.6], s: 0.9, c: C.purple },
].map(b => ({ min: [b.at[0] - b.s / 2, b.y || 0, b.at[1] - b.s / 2], max: [b.at[0] + b.s / 2, (b.y || 0) + b.s, b.at[1] + b.s / 2], kind: 'block', c: b.c }));
// physics walls go up high so a yeeted spider stays in the room
const WALLS = [
  { min: [-RX - WT, 0, -RZ - WT], max: [RX + WT, 40, -RZ], n: [0, 0, 1] }, { min: [-RX - WT, 0, RZ], max: [RX + WT, 40, RZ + WT], n: [0, 0, -1] },
  { min: [-RX - WT, 0, -RZ], max: [-RX, 40, RZ], n: [1, 0, 0] }, { min: [RX, 0, -RZ], max: [RX + WT, 40, RZ], n: [-1, 0, 0] },
].map(b => Object.assign(b, { kind: 'wall' }));
const world = YS.World();
world.setBoxes([{ min: [-RX - 2, -1, -RZ - 2], max: [RX + 2, 0, RZ + 2], kind: 'floor' }, ...WALLS, DESK, SHELF, ...BLOCKS]);

// ---- spiders: you (the teacher, in your wardrobe outfit) and a class of little ones in random outfits ----
const CLIMB = { avoidKinds: [], climb: true };       // everyone climbs: up the desk, the shelf, the blocks and the walls
const teacher = { sp: YS.Spider(world, Object.assign({ walk: false }, CLIMB)), voice: { pitch: 1, type: 'triangle', pan: 0, vol: 0.3 }, kid: false };
teacher.sp.place([CIRCLE.x, 1.2, CIRCLE.z], 0);
teacher.sp.lookAt(CLASS_C);
const R0 = rng(Date.now() % 233280), KID = 0.55;
const kids = SEATS.map((seat, i) => {
  const sp = YS.Spider(world, Object.assign({ walk: false, scale: KID }, CLIMB));
  sp.st.gaitFreq = 3.4; sp.st.stride = 0.26;         // little legs scurry (long strides for their size, so they're quick back to class)
  sp.place([seat.x, 0.8, seat.z], Math.PI);
  sp.lookAt([CIRCLE.x, 0, CIRCLE.z]);
  const types = ['triangle', 'square', 'sine'];
  return {
    sp, seat, kid: true, look: YS.look.randomize(YS.look.fresh(), R0), state: 'sit', next: null,
    voice: { pitch: 1.45 + R0() * 0.65, type: types[Math.floor(R0() * 3)], pan: seat.x / 9, vol: 0.11 },
  };
});
const everyone = [teacher, ...kids];
for (const k of kids) k.look.web = null;
world.on('post', () => {                             // fell out of the world somehow: back to its spot
  for (const a of everyone) if (a.sp.centroid()[1] < -10) a.sp.place(a.kid ? [a.seat.x, 2, a.seat.z] : [CIRCLE.x, 2, CIRCLE.z]);
});

// ---- little floating bits: music notes, stars, sneeze drops ----
const puffs = [];
function puff(kind, p, n = 1, s = 1, x) {
  for (let i = 0; i < n; i++) {
    const r = () => Math.random() - 0.5;
    const v = kind === 'drop' ? add(mul(x, 4 + Math.random() * 3), [r() * 3, 1.5 + Math.random() * 2, r() * 3])
      : kind === 'note' ? [r() * 0.6, 1.4, r() * 0.6] : [r() * 3, 2 + Math.random() * 2, r() * 3];
    const col = kind === 'drop' ? [0.6, 0.85, 1] : kind === 'note' ? CRAYONS[((x | 0) % 7 + 7) % 7] : C.gold;
    puffs.push({ kind, p: p.slice(), v, s: s * (kind === 'drop' ? 0.07 : kind === 'note' ? 0.13 : 0.1), col, life: kind === 'note' ? 1.6 : 1, t: 0, spin: Math.random() * 6 });
  }
}
function puffParts() {
  const out = [];
  for (const q of puffs) {
    const k = Math.min(1, (q.life - q.t) * 4), s = q.s * k;
    if (q.kind === 'note') {                          // a round note head and its stem
      const sw = [Math.sin(q.t * 5 + q.spin) * 0.15, 0, 0], h = add(q.p, sw);
      out.push([g.M.ico1, model([s * 1.2, 0, 0], [0, s * 0.9, 0], [0, 0, s], h), q.col, { e: 0.5 }]);
      out.push([g.M.hex, seg(add(h, [s, 0, 0]), add(h, [s, s * 4, 0]), s * 0.25), q.col, { e: 0.5 }]);
    } else if (q.kind === 'star') {
      const a = q.t * 6 + q.spin, c = Math.cos(a) * s, d = Math.sin(a) * s;
      out.push([g.M.oct, model([c, 0, d], [0, s * 0.4, 0], [-d, 0, c], q.p), q.col, { e: 0.7 }]);
    } else out.push([g.M.ico0, ball(q.p, s), q.col, { e: 0.4 }]);
  }
  return out;
}

// ---- sounds + emotes ----
const sound = (name, a, ...args) => Sfx.play(name, a.voice, 0, ...args);
const EM = Emotes({ now: () => world.t, sound, puff });

// ---- the class: copying, recess, coming back ----
let mode = 'class', outT = 0, away = false, stars = 0, round = null, clownT = 14 + Math.random() * 10;
const horiz = sp => { const c = sp.centroid(); return [c[0], 0, c[2]]; };
const teacherInCircle = () => { const c = teacher.sp.centroid(); return Math.hypot(c[0] - CIRCLE.x, c[2] - CIRCLE.z) < CIRCLE.r && teacher.sp.st.air < 0.2; };
function goSeat(k) {
  k.state = 'return'; k.sp.st.home = null;
  k.sp.goTo(k.seat.x, k.seat.z, () => { k.state = 'sit'; k.sp.lookAt([CIRCLE.x, 0, CIRCLE.z]); }, 0.45);
}
function settle(k) {                                 // after an emote: back to what the class is doing
  if (mode === 'recess') { k.state = 'play'; k.restUntil = world.t + 0.3; return; }
  const c = horiz(k.sp);
  if (Math.hypot(c[0] - k.seat.x, c[2] - k.seat.z) > 0.9) goSeat(k); else { k.state = 'sit'; k.sp.st.target = null; k.sp.lookAt([CIRCLE.x, 0, CIRCLE.z]); }
}
// recess adventures: somewhere to go and climb about. On top of the desk, the shelf or a block, partway up a wall
// (under the bunting), or just across the room
const PLACES = [DESK, SHELF, ...BLOCKS];
const rnd = () => Math.random();
// (not one hidden in or behind the furniture: a wall spot behind the shelf, a block top under the yellow block)
const hidden = p => PLACES.some(b => p[1] < b.max[1] - 0.01 && [0, 2].every(a => p[a] > b.min[a] - 0.4 && p[a] < b.max[a] + 0.4));
function adventureSpot() {
  for (let i = 0; i < 8; i++) { const p = someSpot(); if (!hidden(p)) return p; }
  return [0, 0, 0];
}
function someSpot() {
  const u = rnd();
  if (u < 0.45) {                                     // on top of something
    const b = PLACES[Math.floor(rnd() * PLACES.length)], m = 0.3;
    return [b.min[0] + m + rnd() * (b.max[0] - b.min[0] - 2 * m), b.max[1], b.min[2] + m + rnd() * (b.max[2] - b.min[2] - 2 * m)];
  }
  if (u < 0.75) {                                     // up a wall (the back wall's middle is the chalkboard: allowed, it's chalk)
    const y = 1.2 + rnd() * 2.6, s = rnd() * 2 - 1;
    return [[s * (RX - 2), y, -RZ], [-RX, y, s * (RZ - 2)], [RX, y, s * (RZ - 2)], [s * (RX - 2), y, RZ]][Math.floor(rnd() * 4)];
  }
  return [(rnd() * 2 - 1) * (RX - 2), 0, (rnd() * 2 - 1) * (RZ - 2)];
}
function adventure(k) {
  const [x, y, z] = adventureSpot();
  k.sp.lookAt(null); k.sp.st.home = null;
  k.giveUp = world.t + 15;                           // (somewhere it can't quite get to: off somewhere else instead)
  k.sp.goTo(x, z, () => { k.restUntil = world.t + 0.8 + rnd() * 2.5; }, 0.5, y);
}
function startRecess() {
  mode = 'recess'; round = null; YS.ui.toast('Recess!', 1400);
  for (const k of kids) { k.next = null; if (k.em) continue; k.state = 'play'; k.sp.st.target = null; k.restUntil = world.t + rnd() * 0.8; }
}
function callClass() {
  mode = 'class'; sound('bell', teacher); YS.ui.toast('Class, class!', 1300);
  setTimeout(() => { if (mode !== 'class') return; YS.ui.toast('Yes, yes!', 1200); kids.forEach((k, i) => Sfx.play('hello', k.voice, i * 0.04)); }, 1100);
  for (const k of kids) { k.sp.st.home = null; if (!k.em) goSeat(k); }
}
// the teacher does something; if the class is watching, they copy it one beat later
function teach(name) {
  if (teacher.em) return;
  const em = EM.E[name], arg = em.arg ? em.arg() : undefined;
  EM.start(teacher, name, arg);
  $('hint').classList.add('gone');
  if (mode !== 'class' || !teacherInCircle()) { YS.ui.toast(mode === 'recess' ? "It's recess!" : 'Stand in the gold circle!', 1300); return; }
  const at = world.t + em.dur + 0.2, others = EM.LIST.filter(n => n !== name && n !== 'yeet' && n !== 'sing');
  let oops = 0;
  kids.forEach(k => {
    const silly = name !== 'sing' && Math.random() < 0.1; // there is always one...
    if (silly) oops++;
    k.next = { name: silly ? others[Math.floor(Math.random() * others.length)] : name, arg, at: at + Math.random() * 0.3, silly };
  });
  round = { name, oops, end: at + 0.3 + Math.max(...kids.map(k => EM.E[k.next.name].dur)) };
}

// ---- level scenery ----
const M = g.M;
const box = (min, max) => boxM({ min, max });
const flat = (x, z, rx, rz, y0, y1) => model([rx, 0, 0], [0, y1 - y0, 0], [0, 0, rz], [x, (y0 + y1) / 2, z]); // a disc on the floor (ring mesh)
const floorParts = [];
for (let z = -RZ, i = 0; z < RZ; z += 1.2, i++) floorParts.push([M.box, box([-RX, -0.5, z], [RX, 0, Math.min(RZ, z + 1.2)]), [C.wood, C.wood2, C.wood3][i % 3], { spec: 0.25 }]);
floorParts.push([M.ring, flat(CLASS_C[0], CLASS_C[2], 7.4, 3.4, 0, 0.006), C.rug, { spec: 0.05 }]);
floorParts.push([M.ring, flat(CLASS_C[0], CLASS_C[2], 7.0, 3.0, 0, 0.007), [0.48, 0.66, 1], { spec: 0.05 }]);
SEATS.forEach((s, i) => floorParts.push([M.ring, flat(s.x, s.z, 0.9, 0.9, 0, 0.011), CRAYONS[i % 7], { spec: 0.1 }]));
floorParts.push([M.ring, flat(CIRCLE.x, CIRCLE.z, CIRCLE.r + 0.15, CIRCLE.r + 0.15, 0, 0.008), C.gold, { spec: 0.4 }]);
floorParts.push([M.ring, flat(CIRCLE.x, CIRCLE.z, CIRCLE.r - 0.2, CIRCLE.r - 0.2, 0, 0.011), C.cream, { spec: 0.1 }]);

// wall decorations belong to their wall so they vanish with it
const wallDecor = [[], [], [], []];
const BW = wallDecor[0], LW = wallDecor[2], FW = wallDecor[1], RW = wallDecor[3];
const zb = -RZ + 0.06;                               // just in front of the back wall
BW.push([M.box, box([-4.6, 1.5, zb - 0.05], [4.6, 4.5, zb + 0.08]), C.wood2, { spec: 0.2 }]);        // chalkboard frame
BW.push([M.box, box([-4.4, 1.7, zb], [4.4, 4.3, zb + 0.12]), C.board, { spec: 0.1 }]);              // the board
BW.push([M.box, box([-4.5, 1.5, zb], [4.5, 1.62, zb + 0.35]), C.wood3, { spec: 0.2 }]);            // chalk tray
[[-3.6, C.chalk], [-3.2, C.pink], [-2.9, C.yellow]].forEach(([x, c]) => BW.push([M.box, box([x, 1.62, zb + 0.15], [x + 0.25, 1.69, zb + 0.24]), c, {}]));
// chalk doodles: a house, a sun, a smiley and a wavy line
const ch = (a, b, c = C.chalk) => BW.push([M.hex, seg([a[0], a[1], zb + 0.14], [b[0], b[1], zb + 0.14], 0.035), c, { e: 0.15 }]);
const poly = (pts, c) => pts.forEach((p, i) => i && ch(pts[i - 1], p, c));
poly([[-3.6, 2.1], [-3.6, 3.0], [-2.4, 3.0], [-2.4, 2.1], [-3.6, 2.1]]); poly([[-3.8, 3.0], [-3.0, 3.7], [-2.2, 3.0]]); poly([[-3.15, 2.1], [-3.15, 2.6], [-2.85, 2.6], [-2.85, 2.1]]);
const circ = (cx, cy, r, c, n = 14, a0 = 0, a1 = Math.PI * 2) => poly(Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; }), c);
circ(-0.6, 3.4, 0.42, C.yellow); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; ch([-0.6 + Math.cos(a) * 0.55, 3.4 + Math.sin(a) * 0.55], [-0.6 + Math.cos(a) * 0.8, 3.4 + Math.sin(a) * 0.8], C.yellow); }
circ(1.4, 2.9, 0.6, C.chalk); circ(1.4, 2.85, 0.33, C.chalk, 8, Math.PI * 1.15, Math.PI * 1.85);
BW.push([M.ico0, model([0.07, 0, 0], [0, 0.07, 0], [0, 0, 0.02], [1.2, 3.1, zb + 0.14]), C.chalk, { e: 0.15 }], [M.ico0, model([0.07, 0, 0], [0, 0.07, 0], [0, 0, 0.02], [1.6, 3.1, zb + 0.14]), C.chalk, { e: 0.15 }]);
poly(Array.from({ length: 13 }, (_, i) => [2.6 + i * 0.12, 2.5 + Math.sin(i * 1.1) * 0.18]), C.pink);
// a row of alphabet cards over the board, a clock, bunting along the top of the walls
for (let i = 0; i < 9; i++) {
  const x = -4.4 + i * 1.0;
  BW.push([M.box, box([x, 4.75, zb], [x + 0.8, 5.5, zb + 0.05]), C.white, {}]);
  BW.push([M.box, box([x + 0.22, 4.95, zb + 0.04], [x + 0.58, 5.3, zb + 0.07]), CRAYONS[i % 7], {}]);
}
const CLOCK = [7, 4.2];
BW.push([M.ring, model([0.75, 0, 0], [0, 0, 0.1], [0, 0.75, 0], [CLOCK[0], CLOCK[1], zb + 0.05]), C.red, { spec: 0.4 }]);
BW.push([M.ring, model([0.62, 0, 0], [0, 0, 0.12], [0, 0.62, 0], [CLOCK[0], CLOCK[1], zb + 0.06]), C.white, {}]);
function bunting(list, a, b, n) {
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, p = lerp(a, b, t), sag = Math.sin(t * Math.PI) * 0.35, d = YS.math.norm(sub(b, a));
    const top = add(p, [0, -sag, 0]);
    list.push([M.cone, model(mul(d, 0.28), [0, -0.55, 0], mul([d[2], 0, -d[0]], 0.02), add(top, [0, -0.28, 0])), CRAYONS[i % 7], { spec: 0.1 }]);
  }
  for (let i = 0; i < 16; i++) list.push([M.hex, seg(add(lerp(a, b, i / 16), [0, -Math.sin(i / 16 * Math.PI) * 0.35, 0]), add(lerp(a, b, (i + 1) / 16), [0, -Math.sin((i + 1) / 16 * Math.PI) * 0.35, 0]), 0.015), C.dark, {}]);
}
bunting(BW, [-RX + 0.3, 5.8, zb + 0.15], [-0.2, 5.8, zb + 0.15], 9); bunting(BW, [0.2, 5.8, zb + 0.15], [RX - 0.3, 5.8, zb + 0.15], 9);
// left wall: two big windows with a blue sky, the bookshelf under them; front and right walls: paintings
const xl = -RX + 0.06;
for (const z0 of [-6.5, 3.5]) {
  LW.push([M.box, box([xl, 2.2, z0 - 0.1], [xl + 0.1, 5.2, z0 + 3.1]), C.white, {}]);
  LW.push([M.box, box([xl + 0.05, 2.35, z0], [xl + 0.12, 5.05, z0 + 3]), C.sky, { e: 0.55 }]);
  LW.push([M.box, box([xl + 0.08, 2.35, z0 + 1.45], [xl + 0.16, 5.05, z0 + 1.55]), C.white, {}]);
  LW.push([M.box, box([xl + 0.08, 3.65, z0], [xl + 0.16, 3.75, z0 + 3]), C.white, {}]);
}
bunting(LW, [xl + 0.15, 5.8, -RZ + 0.3], [xl + 0.15, 5.8, RZ - 0.3], 16);
const art = (list, at, nrm, c) => {                   // a child's painting: paper, a sun and a green hill
  const [x, y, z] = at, ax = nrm[0] ? [0, 0, 1] : [1, 0, 0], o = (k, d = 0) => add(at, add(mul(ax, k), mul(nrm, d)));
  list.push([M.box, model(mul(ax, 1.5), [0, 1.1, 0], mul(nrm, 0.04), at), C.white, {}]);
  list.push([M.box, model(mul(ax, 1.4), [0, 0.3, 0], mul(nrm, 0.05), add(o(0, 0.01), [0, -0.35, 0])), C.green, {}]);
  list.push([M.ico0, model(mul(ax, 0.22), [0, 0.22, 0], mul(nrm, 0.04), add(o(0.4, 0.02), [0, 0.25, 0])), c, { e: 0.3 }]);
  list.push([M.box, model(mul(ax, 0.3), [0, 0.3, 0], mul(nrm, 0.05), add(o(-0.35, 0.02), [0, -0.1, 0])), C.red, {}]);
};
art(FW, [-6, 3.2, RZ - 0.06], [0, 0, -1], C.yellow); art(FW, [-2, 3.4, RZ - 0.06], [0, 0, -1], C.orange); art(FW, [3, 3.1, RZ - 0.06], [0, 0, -1], C.yellow);
art(RW, [RX - 0.06, 3.3, -3], [-1, 0, 0], C.yellow); art(RW, [RX - 0.06, 3.1, 1.5], [-1, 0, 0], C.pink); art(RW, [RX - 0.06, 3.4, 5.5], [-1, 0, 0], C.orange);
bunting(FW, [-RX + 0.3, 5.8, RZ - 0.15], [RX - 0.3, 5.8, RZ - 0.15], 16); bunting(RW, [RX - 0.15, 5.8, -RZ + 0.3], [RX - 0.15, 5.8, RZ - 0.3], 16);
const wallParts = [
  [M.box, box([-RX - WT, 0, -RZ - WT], [RX + WT, WH, -RZ]), C.wallA, { spec: 0.05 }],
  [M.box, box([-RX - WT, 0, RZ], [RX + WT, WH, RZ + WT]), C.wallA, { spec: 0.05 }],
  [M.box, box([-RX - WT, 0, -RZ], [-RX, WH, RZ]), C.wallB, { spec: 0.05 }],
  [M.box, box([RX, 0, -RZ], [RX + WT, WH, RZ]), C.wallB, { spec: 0.05 }],
];
// furniture: the teacher's desk with an apple, the bookshelf, toy blocks, a plant
const furniture = [
  [M.box, box([DESK.min[0], 1.3, DESK.min[2]], DESK.max), C.wood3, { spec: 0.3 }],
  [M.box, box([DESK.min[0] + 0.1, 0, DESK.min[2] + 0.1], [DESK.max[0] - 0.1, 1.3, DESK.max[2] - 0.1]), C.wood2, { spec: 0.2 }],
  [M.ico1, ball([7.4, 1.75, -7.4], 0.26), C.red, { spec: 0.9 }],
  [M.hex, seg([7.4, 1.95, -7.4], [7.45, 2.15, -7.4], 0.03), C.dark, {}],
  [M.ico0, model([0.14, 0, 0], [0, 0.03, 0], [0, 0, 0.07], [7.55, 2.1, -7.4]), C.green, {}],
  [M.box, box([5.6, 1.5, -8.2], [6.6, 1.62, -7.4]), C.blue, { spec: 0.2 }], [M.box, box([5.65, 1.62, -8.15], [6.55, 1.72, -7.45]), C.yellow, { spec: 0.2 }],
  [M.box, box(SHELF.min, SHELF.max), C.wood, { spec: 0.2 }],
  ...BLOCKS.map(b => [M.box, boxM(b), b.c, { spec: 0.35 }]),
  [M.cone, model([0.55, 0, 0], [0, -0.9, 0], [0, 0, 0.55], [-9.6, 0.45, -7.6]), C.orange, { spec: 0.2 }],
  ...[[0, 1.3, 0, 0.6], [-0.3, 1.7, 0.2, 0.45], [0.3, 1.8, -0.1, 0.5], [0, 2.2, 0, 0.4]].map(([x, y, z, r]) => [M.ico1, ball([-9.6 + x, y, -7.6 + z], r), C.green, { spec: 0.1 }]),
];
for (let i = 0, y = 0.15; y < 2.2; y += 0.75) for (let z = SHELF.min[2] + 0.1; z < SHELF.max[2] - 0.3; i++) {
  const w = 0.18 + (i * 7 % 5) * 0.04, h = 0.45 + (i * 3 % 4) * 0.06;
  furniture.push([M.box, box([SHELF.max[0] - 0.05, y, z], [SHELF.max[0] + 0.02, y + h, z + w]), CRAYONS[(i * 3) % 7], { spec: 0.2 }]);
  z += w + 0.03;
}
for (let y = 0.75; y < 2.3; y += 0.75) furniture.push([M.box, box([SHELF.max[0] - 0.05, y - 0.05, SHELF.min[2]], [SHELF.max[0] + 0.03, y, SHELF.max[2]]), C.wood3, {}]);
const clockHands = () => {                           // it tells the real time
  const d = new Date(), h = (d.getHours() % 12 + d.getMinutes() / 60) / 12 * Math.PI * 2, m = d.getMinutes() / 60 * Math.PI * 2, c = [CLOCK[0], CLOCK[1], zb + 0.2];
  return [[M.box, seg(c, add(c, [Math.sin(h) * 0.35, Math.cos(h) * 0.35, 0]), 0.05), C.dark, {}], [M.box, seg(c, add(c, [Math.sin(m) * 0.52, Math.cos(m) * 0.52, 0]), 0.035), C.dark, {}]];
};

// ---- camera + input ----
const cam = YS.Camera({ fov: 50, near: 0.5 });
const orbit = { yaw: 0.75, pitch: 0.55, dist: 18, tgt: [0, 0.5, -1.5] };
let marker = null;
function screenOf(p) { return cam.project(p, canvas.clientWidth, canvas.clientHeight); }
// a wall is drawn when the camera is on the room's side of it (the others are cut away so you can see in)
const wallShown = i => { const wl = WALLS[i]; return wl.n[0] ? (cam.eye[0] - (wl.n[0] > 0 ? -RX : RX)) * wl.n[0] > 0 : (cam.eye[2] - (wl.n[2] > 0 ? -RZ : RZ)) * wl.n[2] > 0; };
function boop(k) {
  if (k.em) return;
  Sfx.play(k.kid ? 'giggle' : 'boing', k.voice); puff('star', k.sp.centroid(), 4, k.sp.scale);
  if (k.sp.st.air < 0.1) k.sp.launch([0, k.kid ? 5.5 : 6, 0], [0, (Math.random() - 0.5) * 6, 0], 1);
}
function walkTeacher(x, z, y = 0) {                  // y: up on something, or up a wall
  EM.stop(teacher);
  const st = teacher.sp.st; st.look = null;
  marker = [x, y, z]; away = y > 0 || Math.hypot(x - CIRCLE.x, z - CIRCLE.z) > CIRCLE.r;
  teacher.sp.goTo(x, z, () => {
    marker = null; teacher.sp.st.walk = false;
    if (teacherInCircle()) teacher.sp.lookAt(CLASS_C);
  }, 0.7, y);
}
// where a tap lands: the nearest of the furniture, the walls you can see (up to where they're drawn) and the floor
function tapSpot(px, py) {
  const d = cam.ray(px, py, canvas.clientWidth, canvas.clientHeight), o = cam.eye;
  let best = Infinity, at = null;
  const hit = (b, top) => { const t = YS.rayBox(o, d, 200, b); if (t < best) { const p = add(o, mul(d, t)); if (p[1] <= top) { best = t; at = p; } } };
  for (const b of PLACES) hit(b, Infinity);
  WALLS.forEach((wl, i) => { if (wallShown(i)) hit(wl, WH - 0.6); });
  if (d[1] < -0.01) { const t = -o[1] / d[1]; if (t < best) { best = t; at = add(o, mul(d, t)); } }
  if (!at) return null;
  // keep it inside the room, off the very top edge of the walls
  at[0] = Math.max(-RX, Math.min(RX, at[0])); at[2] = Math.max(-RZ, Math.min(RZ, at[2])); at[1] = Math.max(0, at[1]);
  return at;
}
YS.Pointers(canvas, {
  drag(p, dx, dy, n) { if (n === 1) { orbit.yaw -= dx * 0.007; orbit.pitch = Math.max(0.15, Math.min(1.35, orbit.pitch + dy * 0.006)); } },
  zoomRange: [7, 32], zoom(f) { return orbit.dist = Math.max(7, Math.min(32, orbit.dist * f)); },
  tap(p) {
    $('hint').classList.add('gone');
    // a spider under the finger? boop it
    let best = null, bd = 48;
    for (const a of everyone) { const s = screenOf(a.sp.centroid()); if (!s) continue; const d = Math.hypot(s[0] - p.x, s[1] - p.y); if (d < bd) { bd = d; best = a; } }
    if (best) { boop(best); return; }
    const at = tapSpot(p.x, p.y); if (!at) return;
    const [x, y, z] = at;
    if (y < 0.05 && Math.hypot(x - CIRCLE.x, z - CIRCLE.z) < CIRCLE.r) walkTeacher(CIRCLE.x, CIRCLE.z); else walkTeacher(x, z, y);
  },
});

// ---- HUD: one big button per emote ----
const dock = $('emotes');
for (const name of EM.LIST) {
  const e = EM.E[name], b = document.createElement('button');
  b.innerHTML = `<span class="ic" aria-hidden="true">${e.icon}</span>${e.label}`;
  b.onclick = () => teach(name);
  dock.appendChild(b);
}
const home = document.createElement('button');
home.innerHTML = '<span class="ic" aria-hidden="true">⭐</span>To my circle'; home.className = 'circle';
home.onclick = () => walkTeacher(CIRCLE.x, CIRCLE.z);
dock.appendChild(home);
$('mute').onclick = () => { Sfx.muted = !Sfx.muted; $('mute').textContent = Sfx.muted ? '🔇' : '🔊'; $('mute').setAttribute('aria-pressed', Sfx.muted ? 'true' : 'false'); };
function hud() {
  const inC = teacherInCircle(), copying = kids.some(k => k.em || k.next);
  YS.ui.text('status', mode === 'recess' ? (teacher.sp.st.target && !away ? 'Walking back...' : 'Recess! Go back to your circle')
    : copying && !teacher.em ? "The class's turn!" : teacher.em ? 'Your turn!' : inC ? 'The class is watching you' : 'Go to the gold circle');
  YS.ui.text('stars', String(stars));
  dock.classList.toggle('busy', !!teacher.em);
}

// ---- loop ----
// the light (gfx.js YS.Lighting): sun shadows, sky in the shade, occlusion in the nooks. The walls throw shadows even
// while they're cut away for the camera, the window wall with holes where its two windows are, so their light lands
// on the floor beside it
const WINDOWS = [-6.5, 3.5].map(z0 => [z0, z0 + 3]), WIN_Y = [2.35, 5.05];
const leftWall = [], m = (min, max) => [M.box, box(min, max), C.wallB, {}];
let zz = -RZ;
for (const [z0, z1] of WINDOWS) { leftWall.push(m([-RX - WT, 0, zz], [-RX, WH, z0]), m([-RX - WT, 0, z0], [-RX, WIN_Y[0], z1]), m([-RX - WT, WIN_Y[1], z0], [-RX, WH, z1])); zz = z1; }
leftWall.push(m([-RX - WT, 0, zz], [-RX, WH, RZ]));
const roomCasters = [...floorParts, wallParts[0], wallParts[1], ...leftWall, wallParts[3], ...wallDecor.flat(), ...furniture];
const light = YS.Lighting(g, { fine: 4, up: 4 });
YS.loop(dt => {
  world.step(dt);
  const now = world.t;
  // emotes run; the class follows its turn
  EM.tick(teacher);
  for (const k of kids) {
    if (k.next && now >= k.next.at) { const n = k.next; k.next = null; EM.start(k, n.name, n.arg); if (n.silly) puff('star', k.sp.centroid(), 3, KID); }
    if (k.em && !EM.tick(k)) settle(k);
  }
  if (round && now > round.end) {
    stars++; YS.ui.toast(round.oops ? (round.oops > 1 ? 'Silly class!' : 'Somebody got it wrong!') : 'Great job, class!', 1300);
    if (!round.oops) for (const k of kids) puff('star', add(k.sp.centroid(), [0, 0.5, 0]), 2, KID);
    $('starcard').classList.remove('pop'); void $('starcard').offsetWidth; $('starcard').classList.add('pop');
    round = null;
  }
  // in class, little ones drift back to their spots; out of the circle for a bit, recess starts
  const inC = teacherInCircle();
  if (mode === 'class') {
    // you walked off: recess. Knocked out by your own flip or sneeze: you hurry back by yourself
    const tst = teacher.sp.st;
    if (!inC && !teacher.em && tst.air === 0 && tst.tone > 0.9) {
      outT += dt;
      if (away && outT > 1.2) startRecess(); else if (!away && !tst.target && outT > 0.4) walkTeacher(CIRCLE.x, CIRCLE.z);
    } else outT = 0;
    for (const k of kids) {
      if (k.em || k.next || k.state !== 'sit') continue;
      const c = horiz(k.sp), st = k.sp.st;
      if (Math.hypot(c[0] - k.seat.x, c[2] - k.seat.z) > 1 && st.air === 0 && st.tone > 0.9 && !st.inverted) goSeat(k);
    }
    // now and then a little one sneezes all by itself
    if (!teacher.em && !round && (clownT -= dt) < 0) {
      clownT = 15 + Math.random() * 15;
      const k = kids[Math.floor(Math.random() * kids.length)];
      if (!k.em && k.state === 'sit') EM.start(k, Math.random() < 0.6 ? 'sneeze' : 'hop');
    }
  } else {
    if (inC && !teacher.sp.st.target && !teacher.em) { teacher.sp.lookAt(CLASS_C); callClass(); }
    for (const k of kids) {
      const st = k.sp.st;
      if (mode !== 'recess' || k.state !== 'play' || k.em || st.air > 0 || st.tone < 0.9) continue;
      if (st.target ? now > k.giveUp : now > k.restUntil) adventure(k);
    }
  }
  // floaty bits
  for (let i = puffs.length - 1; i >= 0; i--) {
    const q = puffs[i]; q.t += dt; if (q.t > q.life) { puffs.splice(i, 1); continue; }
    if (q.kind !== 'note') q.v[1] -= (q.kind === 'drop' ? 14 : 5) * dt;
    q.p = add(q.p, mul(q.v, dt));
  }

  const R = world.renderPos();
  const tp = teacher.sp.centroid(R), want = lerp([tp[0], 0.6, tp[2]], [CLASS_C[0], 0.6, CLASS_C[2]], 0.45);
  orbit.tgt = lerp(orbit.tgt, want, 0.04);
  cam.follow(YS.orbit(orbit.tgt, orbit.yaw, orbit.pitch, orbit.dist), dt, Infinity);
  cam.update(g.resize(), dt);

  const parts = [];
  for (const a of everyone) {
    const st = a.sp.st, happy = a.em || (a === teacher && marker);
    parts.push(...YS.spiderParts(g, a.sp, R, { look: a.kid ? a.look : undefined, eye: happy ? P.eyeHappy : P.eye, squint: a.name === 'sneeze' && a.em && world.t - a.t0 < 1.2 ? 0.8 : 0 }));
  }
  const shown = WALLS.flatMap((wl, i) => wallShown(i) ? [wallParts[i], ...wallDecor[i]] : []);
  const lit = light.frame(cam, teacher.sp.centroid(R), [...roomCasters, ...parts], [...floorParts, ...shown, ...furniture, ...parts]);
  g.begin(cam);
  g.drawAll(floorParts);
  // the gold circle glows when the teacher isn't in it
  if (!inC) g.draw(M.ring, flat(CIRCLE.x, CIRCLE.z, CIRCLE.r + 0.15, CIRCLE.r + 0.15, 0, 0.0095), C.gold, { e: 0.35 + 0.3 * Math.sin(now * 5) });
  WALLS.forEach((wl, i) => {                         // cut away the walls between the camera and the room
    if (wallShown(i)) { g.draw(...wallParts[i]); g.drawAll(wallDecor[i]); if (i === 0) g.drawAll(clockHands()); }
  });
  g.drawAll(furniture);
  if (marker) { const y = marker[1] + 0.7 + 0.15 * Math.sin(now * 5); g.draw(M.cone, model([-0.22, 0, 0], [0, -0.45, 0], [0, 0, 0.22], [marker[0], y, marker[2]]), C.red, { e: 0.4 }); }
  if (!lit) g.shadows(parts);
  g.drawAll(parts);
  g.drawAll(puffParts());
  hud();
});
YS.school = { world, teacher, kids, EM, teach, walkTeacher, cam };     // for poking at from the console
}
