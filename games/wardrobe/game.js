// Spider dress-up · the wardrobe and the arcade's front door. Everything here edits YS.look;
// every other game in the arcade draws whatever YS.look says.
{
const { add, sub, mul, len, boxM, seg, clamp } = YS.math, P = YS.palette, LK = YS.look;
const canvas = document.getElementById('c');
const $ = id => document.getElementById(id);
const g = YS.Gfx(canvas, { fogK: 0.02 });
if (!g) { $('status').textContent = 'WebGL is not available in this browser.'; throw 0; }

// ---- scene: a small bouncy web stage on posts ----
const WEB_C = [0, 2.2, 0], WEB_R = 3.3;
const BOXES = [{ min: [-12, -1, -12], max: [12, 0, 12], kind: 'floor' }];
const world = YS.World({ maxSpeed: 60 });
world.setBoxes(BOXES);
const web = YS.Web(world, { center: WEB_C, radius: WEB_R, rings: 6, spokes: 12 });
const spider = YS.Spider(world, { groundY: WEB_C[1] });
spider.st.walk = false;
spider.place([0, 3.1, 0], 0);
const rim = web.ring[web.NR];
const scenery = [
  ...YS.decorRocks(g, { rMin: 34, rMax: 56 }),
  [g.M.box, boxM(BOXES[0]), P.concrete, { chk: 1, spec: 0.1 }],
  ...rim.map((n, j) => [g.M.hex, seg(world.P[n].p, world.P[rim[(j + 1) % rim.length]].p, 0.09), P.metal, { spec: 1 }]),
  ...rim.filter((_, j) => j % 2 === 0).map(n => [g.M.hex, seg(world.P[n].p, [world.P[n].p[0] * 1.08, 0, world.P[n].p[2] * 1.08], 0.1), P.orange, { spec: 0.6 }]),
];

// ---- wardrobe data: tabs and what each offers ----
const NAMES = LK.NAMES;
// Every tab works the same way: pick the thing (a button, or tap it on the spider), then tap a colour and it goes on.
const TABS = [
  { id: 'paint', label: 'Paint', hint: 'Pick a part (or tap it on the spider), then a colour' },
  { id: 'shirt', label: 'Shirt', hint: 'Front legs are for sleeves' },
  { id: 'pants', label: 'Pants', hint: 'Four back legs, four leg holes!' },
  { id: 'socks', label: 'Socks', hint: 'Socks on all eight feet!' },
  { id: 'shoes', label: 'Shoes', hint: 'Eight feet, eight shoes' },
  { id: 'hat', label: 'Hats', hint: 'Every spider needs a hat' },
  { id: 'hair', label: 'Hair', hint: 'Real jumping spiders are fuzzy. Robot ones can be too!' },
  { id: 'face', label: 'Face', hint: 'Mix and match: tap again to take it off' },
  { id: 'web', label: 'Web', hint: 'Webs are spun from glow jelly. Pick its colour!' },
];
const ITEMS = {
  shirt: [['none', 'No shirt'], ['tee', 'T-shirt'], ['long', 'Long sleeves'], ['tank', 'Vest']],
  pants: [['none', 'No pants'], ['shorts', 'Shorts'], ['long', 'Pants'], ['bell', 'Bell-bottoms']],
  socks: [['none', 'No socks'], ['plain', 'Plain'], ['stripes', 'Stripy'], ['dots', 'Dotty']],
  shoes: [['none', 'No shoes'], ['sneaker', 'Sneakers'], ['boot', 'Boots'], ['flipper', 'Flippers'], ['clown', 'Clown shoes']],
  hair: [['none', 'No hair'], ['tufts', 'Knee tufts'], ['fuzzy', 'Fuzzy'], ['spiky', 'Spiky']],
  hat: [['none', 'No hat'], ['top', 'Top hat'], ['party', 'Party hat'], ['beanie', 'Beanie'], ['crown', 'Crown'], ['propeller', 'Propeller'], ['cowboy', 'Cowboy'], ['bow', 'Big bow']],
  face: [['googly', 'Googly eyes'], ['shades', 'Shades'], ['stache', 'Mustache'], ['bowtie', 'Bow tie']],
};
// the parts of the spider the Paint tab colours: [key, button, what the status line calls it]
const PARTS = [['body', 'Body', 'the body'], ['plate', 'Stripes', 'the stripes'], ['spots', 'Spots', 'the spots'], ['band', 'Band', 'the band'],
  ['legs', 'All legs', 'all the legs'], ['joints', 'Joints', 'the joints'], ['eyes', 'Eyes', 'the eyes'], ['chels', 'Chels', 'the chels'],
  ['palps', 'Palps', 'the palps'], ['palptips', 'Palp tips', 'the palp tips']];
const PATTERNS = [['plain', 'Plain'], ['stripes', 'Stripy'], ['dots', 'Dotty'], ['stars', 'Stars'], ['hearts', 'Hearts']]; // for shirts and pants
// socks, shirts and pants have two colours: the cloth, and its cuffs, stripes, dots...
const SECOND = { plain: 'Cuffs', stripes: 'Stripes', dots: 'Dots', stars: 'Stars', hearts: 'Hearts' };
const TWO = { socks: L => L.socks.style, shirt: L => L.shirt.pat, pants: L => L.pants.pat }; // which SECOND each has now
const WEAR_FIRST = { shirt: 'tee', pants: 'shorts', shoes: 'sneaker', hat: 'party', hair: 'fuzzy', socks: 'plain' }; // a colour with nothing on puts this on
const SHOW_OFF = { shirt: 2, pants: 2.5 }; // tabs whose things are best seen from behind: how far it turns from facing you (radians)
const CHEERS = ['Fancy!', 'Ooh la la!', 'So stylish!', 'Looking good!', 'Fabulous!', 'Wow!', 'Snazzy!', 'Dashing!'];
const FINISH_LABELS = [['', 'Glossy'], ['metal', 'Metal'], ['chrome', 'Mirror'], ['pearl', 'Iridescent']];
const UI = { tab: 'paint', part: 'body', leg: 0, second: false, last: '#ff4fa3', min: false };
window.__dress = { UI, spider, world, web, LK, get cam() { return cam; } };

// ---- changing the outfit: copy, change, save, celebrate ----
const conf = [];
function change(fn, cheer = true) {
  const L = JSON.parse(JSON.stringify(LK.current)); fn(L); LK.set(L);
  if (cheer) celebrate();
  renderDock();
}
// the heading that shows off what's being chosen (from the camera), and a hop with a twirl to get there: shuffling
// all the way round takes seconds. False if it's nearly there already, or busy
const facing = c => Math.atan2(cam.eye[0] - c[0], cam.eye[2] - c[2]) + (UI.min ? 0 : SHOW_OFF[UI.tab] || 0);
function twirl() {
  const z = spider.frame().z, turn = facing(spider.centroid()) - Math.atan2(z[0], z[2]), a = Math.atan2(Math.sin(turn), Math.cos(turn));
  if (Math.abs(a) < 0.9 || spider.st.air > 0 || spider.held()) return false;
  spider.launch([0, 6.5, 0], [0, a / 0.5, 0]); // half a second in the air
  return true;
}
function celebrate(big) {
  const st = spider.st, c = spider.centroid();
  if (st.air === 0 && !spider.held()) spider.launch([0, big ? 12 : 4.5, 0], [0, big ? 9 : 0, 0], big ? 3 : 1.2);
  for (let i = 0; i < (big ? 46 : 22); i++) {
    const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 3;
    conf.push({ p: add(c, [0, 0.6, 0]), v: [Math.cos(a) * s, 4 + Math.random() * 4, Math.sin(a) * s], c: LK.hsv(Math.random(), 0.75, 1), t: 0 });
  }
  if (big || Math.random() < 0.55) YS.ui.toast(CHEERS[Math.floor(Math.random() * CHEERS.length)], 1100);
}

// tap targets on the spider: screen-space nearest of a few anchor points per part
let lastR = null;
function hitPart(x, y) {
  if (!lastR) return null;
  const R = lastR, f = spider.frameOf(R), L = LK.current, W = canvas.clientWidth, H = canvas.clientHeight;
  const at = (o) => add(f.o, add(add(mul(f.x, o[0]), mul(f.y, o[1])), mul(f.z, o[2])));
  const cand = [
    ['body', at([0, 0.5, 0.2])], ['body', at([0, 0, -1.15])], ['body', at([0.6, 0.15, 0.1])], ['body', at([-0.6, 0.15, 0.1])],
    ['plate', at([0.62, -0.2, 0.3])], ['plate', at([-0.62, -0.2, 0.3])], ['plate', at([0.4, 0.38, -1.0])], ['plate', at([-0.4, 0.38, -1.0])],
    ['spots', at([0, 0.53, -1.02])], ['spots', at([0.28, 0.45, -1.47])], ['spots', at([-0.28, 0.45, -1.47])], ['spots', at([0, 0.32, -1.8])],
    ['band', at([0, 0.34, -0.38])], ['band', at([0.32, 0.2, -0.45])], ['band', at([-0.32, 0.2, -0.45])],
    ['eyes', at([0.155, 0.15, 0.86])], ['eyes', at([-0.155, 0.15, 0.86])],
    ['chels', at([0.11, -0.3, 0.85])], ['chels', at([-0.11, -0.3, 0.85])],
    ['palps', at([0.36, -0.08, 0.93])], ['palps', at([-0.36, -0.08, 0.93])],
    ['palptips', at([0.33, -0.34, 1.13])], ['palptips', at([-0.33, -0.34, 1.13])],
  ];
  if (L.hat.style !== 'none') cand.push(['hat', at([0, 0.8, 0.48])]);
  if (L.shirt.style !== 'none') cand.push(['shirt', at([0, 0.38, -0.03])], ['shirt', at([0.62, -0.1, 0.4])], ['shirt', at([-0.62, -0.1, 0.4])]);
  if (L.pants.style !== 'none') for (const p of [[0.56, 0, -1.1], [-0.56, 0, -1.1], [0.4, 0, -1.7], [-0.4, 0, -1.7], [0, -0.1, -2.05], [0.5, 0, -0.75], [-0.5, 0, -0.75]]) cand.push(['pants', at(p)]);
  spider.legs.forEach((g2, l) => {
    // what a leg wears: nothing (0), cloth to above the knee (1) or to the ankle (2)
    const w = g2.k < 2 ? 'shirt' : 'pants', clad = { tee: 1, shorts: 1, long: 2, bell: 2 }[L[w].style] || 0;
    cand.push([clad ? w : 'leg', YS.math.lerp(R[g2.hip], R[g2.knee], clad ? 0.35 : 0.6), l], [clad > 1 ? w : 'leg', YS.math.lerp(R[g2.knee], R[g2.ankle], 0.5), l]);
    cand.push([clad > 1 ? w : 'joints', R[g2.knee], l], ['joints', R[g2.ankle], l]);
    const foot = L.shoes.style !== 'none' ? 'shoes' : L.socks.style !== 'none' ? 'socks' : 'leg';
    cand.push([foot, R[g2.foot], l]);
    if (L.socks.style !== 'none') cand.push(['socks', YS.math.lerp(R[g2.ankle], R[g2.foot], 0.4), l]);
  });
  let best = null, bd = 1e9;
  for (const [kind, p, leg] of cand) {
    const s = cam.project(p, W, H); if (!s) continue;
    const d = Math.hypot(s[0] - x, s[1] - y) + s[2] * 0.4; // nearer to the camera wins ties
    if (d < bd) { bd = d; best = { kind, leg }; }
  }
  if (best && bd < 46) return best;
  // missed the spider: did the tap land on the web?
  const ray = cam.ray(x, y, W, H);
  if (ray[1] < -1e-3) {
    const tt = (WEB_C[1] - cam.eye[1]) / ray[1], q = add(cam.eye, mul(ray, tt));
    if (Math.hypot(q[0] - WEB_C[0], q[2] - WEB_C[2]) < WEB_R) return { kind: 'web' };
  }
  return null;
}

// ---- dock: tabs, then what to wear, then which part, then its colour ----
const onSecond = L => UI.second && !!TWO[UI.tab] && L[UI.tab].style !== 'none';
// what the colour row colours right now: what to call it, and how to read and write it on an outfit
function target() {
  const T = UI.tab;
  if (T === 'paint') {
    const k = UI.part, pal = { palps: 'col', palptips: 'col2' }[k];
    if (k === 'leg') return { name: 'this leg', get: L => L.legs[UI.leg], set: (L, c) => { L.legs[UI.leg] = c; } };
    if (k === 'legs') return { name: 'all the legs', get: L => L.legs.every(v => v === L.legs[0]) ? L.legs[0] : null, set: (L, c) => { L.legs = L.legs.map(() => c); } };
    const name = PARTS.find(p => p[0] === k)[2];
    if (pal) return { name, get: L => L.palps[pal], set: (L, c) => { L.palps[pal] = c; } };
    return { name, get: L => L[k], set: (L, c) => { L[k] = c; } };
  }
  if (T === 'web') return { name: 'the web', get: L => L.web, set: (L, c) => { L.web = c; } };
  if (T === 'face') return { name: 'the face things', get: L => L.face.col, set: (L, c) => { L.face.col = c; } };
  const k = onSecond(LK.current) ? 'col2' : 'col';
  return { name: k === 'col2' ? `the ${SECOND[TWO[T](LK.current)].toLowerCase()}` : 'the ' + TABS.find(t => t.id === T).label.toLowerCase(),
    get: L => L[T][k], set: (L, c) => { L[T][k] = c; if (L[T].style === 'none') L[T].style = WEAR_FIRST[T]; } };
}
// a swatch keeps the current finish and sparkle; the finish row keeps the current colour (webs stay plain)
function pickSwatch(base) {
  const p = LK.parse(target().get(LK.current));
  setColour(UI.tab === 'web' ? base : LK.join(base, p.fin, p.glit));
}
function pickFinish(fin, glit) {
  const p = LK.parse(target().get(LK.current));
  setColour(LK.join(p.base || UI.last, fin, glit)); // a part still in robot colours gets the last colour picked
}
function setColour(c) { UI.last = LK.parse(c).base; const t = target(); change(L => t.set(L, c)); }
// pick what the colours go on; the status line says what's picked
function pickPart(tab, part, leg) {
  UI.tab = tab; UI.min = false;
  if (tab === 'paint') { UI.part = part; if (part === 'leg') UI.leg = leg; }
  UI.second = part === 'col2';
  sayPicked(); renderDock();
}
function sayPicked() { YS.ui.text('status', UI.min ? MIN_HINT : UI.tab === 'paint' || onSecond(LK.current) ? `Now tap a colour for ${target().name}` : TABS.find(t => t.id === UI.tab).hint); }
function btn(label, on, pressed) {
  const b = document.createElement('button'); b.textContent = label; b.onclick = on;
  if (pressed !== undefined) b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
  return b;
}
function renderDock() {
  const L = LK.current, tabs = $('tabs'), items = $('items'), sw = $('sw');
  tabs.replaceChildren(...TABS.map(t => {
    const b = btn(t.label, () => { UI.min = UI.tab === t.id && !UI.min; if (UI.tab !== t.id) UI.second = false; UI.tab = t.id; sayPicked(); renderDock(); twirl(); });
    b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', UI.tab === t.id ? 'true' : 'false'); return b;
  }));
  $('dock').classList.toggle('min', UI.min);
  $('dockt').textContent = UI.min ? 'Wardrobe ▴' : 'Hide ▾';
  $('dockt').setAttribute('aria-expanded', UI.min ? 'false' : 'true');
  const T = UI.tab, wear = [], parts = [];
  // what to wear (or, in Paint, whole-spider looks)
  if (T === 'paint') {
    wear.push(btn('Rainbow legs', () => change(L2 => { L2.legs = L2.legs.map((_, i) => LK.SWATCHES[i % 8]); })));
    wear.push(btn('Robot colours', () => change(L2 => { L2.body = L2.plate = L2.eyes = L2.chels = L2.spots = L2.band = L2.joints = null; L2.palps = { col: null, col2: null }; L2.legs = L2.legs.map(() => null); })));
  } else if (T === 'face') {
    for (const [k, label] of ITEMS.face) wear.push(btn(label, () => change(L2 => { L2.face[k] = !L2.face[k]; }), L.face[k]));
  } else if (T === 'web') {
    wear.push(btn('Glow (normal)', () => change(L2 => { L2.web = null; }), L.web === null));
  } else {
    for (const [k, label] of ITEMS[T]) wear.push(btn(label, () => { change(L2 => { L2[T].style = k; }); sayPicked(); }, L[T].style === k));
  }
  // which part the colours go on, where there's more than one
  if (T === 'paint') {
    for (const [k, label] of PARTS) {
      parts.push(btn(label, () => pickPart('paint', k), UI.part === k));
      if (k === 'legs' && UI.part === 'leg') parts.push(btn('This leg', () => {}, true));
    }
  } else if (TWO[T] && L[T].style !== 'none') {
    parts.push(btn(TABS.find(t => t.id === T).label, () => pickPart(T, 'col'), !onSecond(L)), btn(SECOND[TWO[T](L)], () => pickPart(T, 'col2'), onSecond(L)));
  }
  const pats = ITEMS[T] && L[T].pat && L[T].style !== 'none' ? PATTERNS : [];
  $('pats').replaceChildren(...pats.map(([k, label]) => btn(label, () => { change(L2 => { L2[T].pat = k; }); sayPicked(); }, L[T].pat === k)));
  $('pats').hidden = !pats.length;
  items.replaceChildren(...wear);
  $('parts').replaceChildren(...parts); $('parts').hidden = !parts.length;
  const cur = LK.parse(target().get(L)), plainWeb = T === 'web';
  sw.setAttribute('aria-label', `Colours for ${target().name}`);
  sw.className = 'swatches' + (cur.fin ? ' fin-' + cur.fin : '') + (cur.glit ? ' glit' : '');
  sw.replaceChildren(...LK.SWATCHES.map(c => {
    const b = document.createElement('button'); b.className = 'sw' + (c === 'rainbow' || c === 'candy' ? ' ' + c : '');
    if (c[0] === '#') b.style.backgroundColor = c;
    b.setAttribute('aria-label', NAMES[c] || c); b.setAttribute('aria-pressed', cur.base === c ? 'true' : 'false'); b.title = NAMES[c] || c;
    b.onclick = () => pickSwatch(c); return b;
  }));
  $('fin').hidden = plainWeb;
  if (!plainWeb) $('fin').replaceChildren(
    ...FINISH_LABELS.map(([k, label]) => btn(label, () => pickFinish(k, cur.glit), cur.fin === k)),
    Object.assign(btn('✨ Sparkles', () => pickFinish(cur.fin, !cur.glit), cur.glit), { className: 'spark' }));
  if ($('name') !== document.activeElement) $('name').value = L.name;
}
// fold the wardrobe down to its tabs to see the spider; tapping a tab (or the handle) opens it again
const MIN_HINT = 'Tap a tab to open the wardrobe again';
$('dockt').onclick = () => { UI.min = !UI.min; sayPicked(); renderDock(); twirl(); };
LK.onChange(() => { if (!$('items').contains(document.activeElement) && !$('parts').contains(document.activeElement)) renderDock(); });
let nameT = 0;
$('name').addEventListener('input', e => { clearTimeout(nameT); const v = e.target.value; nameT = setTimeout(() => change(L => { L.name = v; }, false), 250); });
$('name').addEventListener('change', () => celebrate());

// ---- surprise me: a random goofy outfit and a big show-off jump ----
$('surprise').onclick = () => {
  change(L => LK.randomize(L), false);
  celebrate(true);
};

// ---- play menu: links carry the outfit in the hash too, in case storage is blocked ----
function openPlay() {
  const nm = LK.current.name.trim();
  $('ptitle').textContent = nm ? `${nm} wants to play!` : "Let's play!";
  for (const a of document.querySelectorAll('a.game')) a.href = LK.href(a.dataset.page);
  $('playmenu').hidden = false;
}
$('play').onclick = () => { $('shelf').hidden = true; openPlay(); };
$('pclose').onclick = () => { $('playmenu').hidden = true; };

// ---- my spiders: a shelf of saved outfits (this browser's, or the player's on the home server). Save (same name = update), tap to wear, two-tap delete ----
const SHELF_KEY = 'ys.shelf.v1', SHELF_MAX = 40;
const shelf = (() => {
  let list = [];
  try { const raw = JSON.parse(YS.store.get(SHELF_KEY) || '[]'); if (Array.isArray(raw)) list = raw.filter(x => x && typeof x.id === 'string').map(x => ({ id: x.id, look: LK.clean(x.look) })).slice(0, SHELF_MAX); } catch (e) { /* unreadable: start empty */ }
  const store = () => YS.store.set(SHELF_KEY, JSON.stringify(list));
  return { list: () => list, store, set: l => { list = l; return store(); } };
})();
// two outfits are the same spider-look if everything but the save time matches
const sameLook = (a, b) => JSON.stringify({ ...a, t: 0 }) === JSON.stringify({ ...b, t: 0 });
const dotCol = (v, def) => { const b = LK.parse(v).base; return b === 'rainbow' || b === 'candy' ? null : b || def; };
const dotKind = (v, def) => { const b = LK.parse(v || def).base; return b === 'rainbow' || b === 'candy' ? ' ' + b : ''; };
const DEF = { body: '#3b4049', plate: '#ff761a', eyes: '#59ffeb', chels: '#2fd08a' };
let delArm = null;
function shelfNote(msg) { $('snote').textContent = msg; }
function renderShelf() {
  const list = shelf.list(), cur = LK.current, nm = cur.name.trim();
  const match = nm && list.find(e => e.look.name.trim().toLowerCase() === nm.toLowerCase());
  $('ssave').textContent = match ? (sameLook(match.look, cur) ? `${nm} is saved` : `Update ${nm}`) : 'Save this spider';
  $('ssave').disabled = !!match && sameLook(match.look, cur);
  $('slist').replaceChildren(...(list.length ? list.map(e => {
    const li = document.createElement('li'), L = e.look;
    const wear = btn('', () => wearSpider(e)); wear.className = 'wear';
    const dots = document.createElement('span'); dots.className = 'dots';
    for (const [v, d] of [[L.body, DEF.body], [L.plate, DEF.plate], [L.chels, DEF.chels], [L.eyes, DEF.eyes]]) {
      const dd = document.createElement('i'); dd.className = 'dot' + dotKind(v, d);
      const c = dotCol(v, d); if (c && c !== 'rainbow') dd.style.background = c; dots.append(dd);
    }
    const name = document.createElement('span'); name.textContent = L.name || 'Spider';
    wear.append(dots, name);
    if (sameLook(L, cur)) { const w = document.createElement('small'); w.textContent = 'wearing'; wear.append(w); }
    wear.setAttribute('aria-label', `Wear ${L.name || 'Spider'}`);
    const del = btn(delArm === e.id ? 'Delete?' : '✕', () => {
      if (delArm !== e.id) { delArm = e.id; renderShelf(); return; }
      delArm = null; shelf.set(shelf.list().filter(x => x.id !== e.id)); shelfNote(`${L.name || 'Spider'} went back in the box.`); renderShelf();
    });
    del.className = 'del' + (delArm === e.id ? ' sure' : ''); del.setAttribute('aria-label', delArm === e.id ? `Really delete ${L.name}?` : `Delete ${L.name}`);
    li.append(wear, del); return li;
  }) : [Object.assign(document.createElement('li'), { className: 'empty', textContent: 'No spiders saved yet. Dress one up and save it!' })]));
}
function saveSpider() {
  const list = shelf.list().slice();
  let nm = LK.current.name.trim();
  if (!nm) { // unnamed: give it the next free "Spider N" and name the spider on stage too
    let n = 1; const taken = new Set(list.map(e => e.look.name.trim().toLowerCase()));
    while (taken.has(`spider ${n}`)) n++;
    nm = `Spider ${n}`; change(L => { L.name = nm; }, false);
  }
  const look = LK.clean(LK.current), i = list.findIndex(e => e.look.name.trim().toLowerCase() === nm.toLowerCase());
  if (i >= 0) list[i] = { id: list[i].id, look };
  else {
    if (list.length >= SHELF_MAX) { shelfNote(`The shelf is full (${SHELF_MAX})! Delete one to make room.`); return; }
    list.unshift({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), look });
  }
  const ok = shelf.set(list);
  shelfNote(ok ? (i >= 0 ? `${nm} updated!` : `${nm} is on the shelf!`) : 'Saved for now, but this browser won’t keep it after closing.');
  delArm = null; renderShelf(); celebrate(true);
}
function wearSpider(e) {
  delArm = null; LK.set(e.look); renderDock(); $('shelf').hidden = true; celebrate(true);
  YS.ui.toast(`Hi, ${e.look.name || 'Spider'}!`, 1400);
}
$('shelfbtn').onclick = () => { delArm = null; shelfNote('Change the name to save a new spider.'); renderShelf(); $('playmenu').hidden = true; $('shelf').hidden = false; };
$('ssave').onclick = saveSpider;
$('sclose').onclick = () => { delArm = null; $('shelf').hidden = true; };
LK.onChange(() => { if (!$('shelf').hidden) renderShelf(); });
window.__dress.shelf = shelf;
// opened from disk: saves here stay in this browser's file:// storage, which the home server (server.py) can't see.
// This carries the shelf and the outfit over in the address; players.js on the server's front page takes them in.
const HOME_ARCADE = 'http://localhost:8000/';
if (location.protocol === 'file:') {
  $('ssend').hidden = false;
  $('ssend').onclick = () => { location.href = HOME_ARCADE + '#bring=' + encodeURIComponent(JSON.stringify({ shelf: shelf.list(), look: LK.current })); };
}

// ---- camera + input: drag to spin around, pinch/wheel/slider to zoom, tap to paint or tickle ----
const cam = YS.Camera({ fov: 46 });
const view = { yaw: 0.35, pitch: 0.32, dist: 7.2 };
let lastDrag = -9;
YS.Pointers(canvas, {
  drag(p, dx, dy, n) { if (n !== 1) return; view.yaw -= dx * 0.008; view.pitch = clamp(view.pitch + dy * 0.005, 0.05, 1.15); lastDrag = performance.now() / 1000; },
  zoomRange: [3.6, 14], zoom(k) { return view.dist = clamp(view.dist * k, 3.6, 14); },
  tap(p) { // tapping the spider (or its web) picks that part, in its own tab, with a little hop
    const hit = hitPart(p.x, p.y); if (!hit) return;
    const tab = { hat: 'hat', shirt: 'shirt', pants: 'pants', socks: 'socks', shoes: 'shoes', web: 'web' }[hit.kind];
    pickPart(tab || 'paint', TWO[tab] ? 'col' : hit.kind, hit.leg);
    if (!twirl() && spider.st.air === 0 && !spider.held()) spider.launch([0, 3, 0], [0, 0, 0], 1);
  },
});

renderDock();
sayPicked();

// ---- main loop ----
let offWeb = 0, first = true;
// the light: sun shadows, sky in the shade, occlusion in the nooks (gfx.js YS.Lighting)
const light = YS.Lighting(g, { fine: 3 });
YS.picture.button($('name')); // the picture settings' cog
YS.loop(dt => {
  const aspect = g.resize();
  if (first) { view.dist = Math.min(12, 7.2 * Math.max(1, 0.8 / aspect)); first = false; }
  // keep the spider centred in the space between the top bar and the wardrobe dock (and its handle),
  // backing the camera off when that space is a small slice of the screen, as on a phone held upright
  const H = canvas.clientHeight || 1, dock = $('dock');
  const dockH = H - dock.getBoundingClientRect().top + $('dockt').offsetHeight, topH = document.querySelector('.top').offsetHeight + 8;
  // the zoom slider goes in that space too
  const zTop = Math.round((topH + H - dockH) / 2) + 'px', zH = Math.round(Math.max(120, Math.min(250, H - dockH - topH - 16))) + 'px', rs = document.documentElement.style;
  if (rs.getPropertyValue('--zoom-top') !== zTop) rs.setProperty('--zoom-top', zTop);
  if (rs.getPropertyValue('--zoom-h') !== zH) rs.setProperty('--zoom-h', zH);
  const free = Math.max(0.2, (H - dockH - topH) / H), dist = view.dist * clamp(0.62 / free, 1, 1.8);
  const lift = (dockH - topH) / 2 / (H / 2) * dist * Math.tan(cam.fov / 2);
  const tgt = [0, WEB_C[1] + 0.75, 0], o = YS.orbit(tgt, view.yaw, view.pitch, dist);
  const up = [-Math.sin(view.pitch) * Math.sin(view.yaw), Math.cos(view.pitch), -Math.sin(view.pitch) * Math.cos(view.yaw)];
  const shift = mul(up, -lift);
  cam.follow({ e: add(o.e, shift), t: add(o.t, shift) }, dt, 10);
  cam.update(aspect, dt);

  // after a moment of stillness the spider shuffles round to face you, or to show off what you're choosing
  const st = spider.st, t = performance.now() / 1000;
  if (t - lastDrag > 1.2 && st.air === 0 && st.pose === 'stand') {
    const c = spider.centroid(), h = facing(c);
    spider.lookAt([c[0] + Math.sin(h) * 9, 0, c[2] + Math.cos(h) * 9]);
  }
  else if (st.look) spider.lookAt(null);
  world.step(dt);
  offWeb = spider.centroid()[1] < WEB_C[1] - 0.8 ? offWeb + dt : 0;
  if (offWeb > 1.2) { spider.place([0, 3.3, 0], 0); offWeb = 0; YS.ui.toast('Back on stage!', 1000); }

  const R = world.renderPos(); lastR = R;
  const parts = YS.spiderParts(g, spider, R, {});
  const fx = [];
  for (let i = conf.length - 1; i >= 0; i--) {
    const c = conf[i]; c.t += dt; c.v[1] -= 14 * dt; c.p = add(c.p, mul(c.v, dt));
    if (c.t > 1.4 || c.p[1] < 0) { conf.splice(i, 1); continue; }
    fx.push([g.M.ico0, YS.math.ball(c.p, 0.06), c.c, { e: 0.8 }]);
  }
  const webParts = web.parts(g, R), all = [...scenery, ...webParts, ...parts, ...fx], lit = light.frame(cam, spider.centroid(R), all);
  g.begin(cam);
  g.drawAll(scenery);
  g.drawAll(webParts);
  if (!lit) g.shadows(parts);
  g.drawAll(parts); g.drawAll(fx);
});
}
