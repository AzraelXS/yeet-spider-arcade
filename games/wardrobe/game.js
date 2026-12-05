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
const TABS = [
  { id: 'paint', label: 'Paint', hint: 'Pick a colour, then tap a part of the spider' },
  { id: 'socks', label: 'Socks', hint: 'Socks on all eight feet!' },
  { id: 'shoes', label: 'Shoes', hint: 'Eight feet, eight shoes' },
  { id: 'hat', label: 'Hats', hint: 'Every spider needs a hat' },
  { id: 'hair', label: 'Hair', hint: 'Real jumping spiders are fuzzy. Robot ones can be too!' },
  { id: 'face', label: 'Face', hint: 'Mix and match: tap again to take it off' },
  { id: 'web', label: 'Web', hint: 'Webs are spun from glow jelly. Pick its colour!' },
];
const ITEMS = {
  socks: [['none', 'No socks'], ['plain', 'Plain'], ['stripes', 'Stripy'], ['dots', 'Dotty']],
  shoes: [['none', 'No shoes'], ['sneaker', 'Sneakers'], ['boot', 'Boots'], ['flipper', 'Flippers'], ['clown', 'Clown shoes']],
  hair: [['none', 'No hair'], ['tufts', 'Knee tufts'], ['fuzzy', 'Fuzzy'], ['spiky', 'Spiky']],
  hat: [['none', 'No hat'], ['top', 'Top hat'], ['party', 'Party hat'], ['beanie', 'Beanie'], ['crown', 'Crown'], ['propeller', 'Propeller'], ['cowboy', 'Cowboy'], ['bow', 'Big bow']],
  face: [['googly', 'Googly eyes'], ['shades', 'Shades'], ['stache', 'Mustache'], ['bowtie', 'Bow tie']],
};
const CHEERS = ['Fancy!', 'Ooh la la!', 'So stylish!', 'Looking good!', 'Fabulous!', 'Wow!', 'Snazzy!', 'Dashing!'];
const FINISH_LABELS = [['', 'Glossy'], ['metal', 'Metal'], ['chrome', 'Mirror'], ['pearl', 'Iridescent']];
const UI = { tab: 'paint', paint: '#ff4fa3', sock2: false, min: false };
window.__dress = { UI, spider, world, web, LK, get cam() { return cam; } };

// ---- changing the outfit: copy, change, save, celebrate ----
const conf = [];
function change(fn, cheer = true) {
  const L = JSON.parse(JSON.stringify(LK.current)); fn(L); LK.set(L);
  if (cheer) celebrate();
  renderDock();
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

// ---- paint: what a tap or a chip paints ----
function paint(kind, leg) {
  const c = UI.paint;
  change(L => {
    if (kind === 'leg') L.legs[leg] = c;
    else if (kind === 'legs') L.legs = L.legs.map(() => c);
    else if (kind === 'body') L.body = c;
    else if (kind === 'plate') L.plate = c;
    else if (kind === 'chels') L.chels = c;
    else if (kind === 'palps') L.palps.col = c;
    else if (kind === 'palptips') L.palps.col2 = c;
    else if (kind === 'eyes') L.eyes = c;
    else if (kind === 'spots') L.spots = c;
    else if (kind === 'band') L.band = c;
    else if (kind === 'joints') L.joints = c;
    else if (kind === 'hat') L.hat.col = c;
    else if (kind === 'socks') L.socks.col = c;
    else if (kind === 'shoes') L.shoes.col = c;
    else if (kind === 'web') L.web = c;
  });
}
// tap targets on the spider: screen-space nearest of a few anchor points per part
let lastR = null;
function pickPart(x, y) {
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
  spider.legs.forEach((g2, l) => {
    cand.push(['leg', YS.math.lerp(R[g2.hip], R[g2.knee], 0.6), l], ['leg', YS.math.lerp(R[g2.knee], R[g2.ankle], 0.5), l]);
    cand.push(['joints', R[g2.knee], l], ['joints', R[g2.ankle], l]);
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

// ---- dock ----
function tabTarget() { // the colour the swatch row currently shows as picked
  const L = LK.current;
  return { paint: UI.paint, socks: UI.sock2 ? L.socks.col2 : L.socks.col, shoes: L.shoes.col, hat: L.hat.col, hair: L.hair.col, face: L.face.col, web: L.web }[UI.tab];
}
// a swatch keeps the current finish and sparkle; the finish row keeps the current colour (webs stay plain)
function pickSwatch(base) {
  const p = LK.parse(tabTarget());
  pickColour(UI.tab === 'web' ? base : LK.join(base, p.fin, p.glit));
}
function pickFinish(fin, glit) {
  const p = LK.parse(tabTarget());
  pickColour(LK.join(p.base || UI.paint.split('.')[0], fin, glit));
}
function pickColour(c) {
  if (UI.tab === 'paint') { UI.paint = c; renderDock(); return; }
  change(L => {
    if (UI.tab === 'socks') { if (UI.sock2) L.socks.col2 = c; else L.socks.col = c; if (L.socks.style === 'none') L.socks.style = 'plain'; }
    else if (UI.tab === 'shoes') { L.shoes.col = c; if (L.shoes.style === 'none') L.shoes.style = 'sneaker'; }
    else if (UI.tab === 'hat') { L.hat.col = c; if (L.hat.style === 'none') L.hat.style = 'party'; }
    else if (UI.tab === 'hair') { L.hair.col = c; if (L.hair.style === 'none') L.hair.style = 'fuzzy'; }
    else if (UI.tab === 'face') L.face.col = c;
    else if (UI.tab === 'web') L.web = c;
  });
}
function btn(label, on, pressed) {
  const b = document.createElement('button'); b.textContent = label; b.onclick = on;
  if (pressed !== undefined) b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
  return b;
}
function renderDock() {
  const L = LK.current, tabs = $('tabs'), items = $('items'), sw = $('sw');
  tabs.replaceChildren(...TABS.map(t => {
    const b = btn(t.label, () => { UI.min = UI.tab === t.id && !UI.min; UI.tab = t.id; YS.ui.text('status', UI.min ? MIN_HINT : t.hint); renderDock(); });
    b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', UI.tab === t.id ? 'true' : 'false'); return b;
  }));
  $('dock').classList.toggle('min', UI.min);
  $('dockt').textContent = UI.min ? 'Wardrobe ▴' : 'Hide ▾';
  $('dockt').setAttribute('aria-expanded', UI.min ? 'false' : 'true');
  const T = UI.tab, row = [];
  if (T === 'paint') {
    row.push(btn('Body', () => paint('body')), btn('Stripes', () => paint('plate')), btn('Spots', () => paint('spots')), btn('Band', () => paint('band')), btn('All legs', () => paint('legs')), btn('Joints', () => paint('joints')), btn('Eyes', () => paint('eyes')), btn('Chels', () => paint('chels')), btn('Palps', () => paint('palps')), btn('Palp tips', () => paint('palptips')));
    row.push(btn('Rainbow legs', () => change(L2 => { L2.legs = L2.legs.map((_, i) => LK.SWATCHES[i % 8]); })));
    row.push(btn('Robot colours', () => change(L2 => { L2.body = L2.plate = L2.eyes = L2.chels = L2.spots = L2.band = L2.joints = null; L2.palps = { col: null, col2: null }; L2.legs = L2.legs.map(() => null); })));
  } else if (T === 'face') {
    for (const [k, label] of ITEMS.face) row.push(btn(label, () => change(L2 => { L2.face[k] = !L2.face[k]; }), L.face[k]));
  } else if (T === 'web') {
    row.push(btn('Glow (normal)', () => change(L2 => { L2.web = null; }), L.web === null));
    const n = document.createElement('span'); n.className = 'note'; n.textContent = 'Or tap the web in Paint'; row.push(n);
  } else {
    for (const [k, label] of ITEMS[T]) row.push(btn(label, () => change(L2 => { L2[T].style = k; }), L[T].style === k));
    if (T === 'socks') {
      row.push(btn('Colour 1', () => { UI.sock2 = false; renderDock(); }, !UI.sock2));
      row.push(btn('Colour 2', () => { UI.sock2 = true; renderDock(); }, UI.sock2));
    }
  }
  items.replaceChildren(...row);
  const cur = LK.parse(tabTarget()), plainWeb = T === 'web';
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
$('dockt').onclick = () => { UI.min = !UI.min; YS.ui.text('status', UI.min ? MIN_HINT : TABS.find(t => t.id === UI.tab).hint); renderDock(); };
LK.onChange(() => { if (!$('items').contains(document.activeElement)) renderDock(); });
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
  tap(p) {
    const hit = pickPart(p.x, p.y);
    if (UI.tab === 'paint' && hit) { paint(hit.kind, hit.leg); return; }
    if (hit && hit.kind !== 'web') { celebrate(); return; }
    if (hit && hit.kind === 'web') { UI.tab = 'web'; YS.ui.text('status', TABS.find(t => t.id === 'web').hint); renderDock(); }
  },
});

renderDock();
YS.ui.text('status', TABS[0].hint);

// ---- main loop ----
let offWeb = 0, first = true;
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

  // after a moment of stillness the spider shuffles round to face you
  const st = spider.st, t = performance.now() / 1000;
  if (t - lastDrag > 1.2 && st.air === 0 && st.pose === 'stand') spider.lookAt([cam.eye[0], 0, cam.eye[2]]);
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
  g.begin(cam);
  g.drawAll(scenery);
  g.drawAll(web.parts(g, R));
  g.shadows(parts);
  g.drawAll(parts); g.drawAll(fx);
});
}
