// Fly hunt (climb.html): walk on anything, leap, hang from a safety line, climb back, and hunt robot flies.
{
const { add, sub, mul, dot, len, norm, lerp, clamp, damp, ball } = YS.math, P = YS.palette;
const { rot, turn, flat } = YS.climbMath, T = YS.CLIMB, KIT = YS.KITCHEN, L = T.L;
// the rules and everything in the kitchen (match.js); this page's own spider is its first driver (driver.js).
// Recording this hunt to teach the robots (recorder.js, opt-in): the match is seeded, so the recording replays exactly
const recording = YS.ClimbRecorder.wanted(), seed = recording ? Math.floor(Math.random() * 2 ** 32) : 0;
const match = YS.ClimbMatch(recording ? { rnd: YS.seeded(seed) } : {}), { sdf, fan, flies } = match, startAt = match.startAt;
const sp = match.climber(KIT.start), me = match.add(YS.ClimbDriver(sp, match, { rnd: match.rnd }));
// playing together, when served by the home server (together.js). Each spider starts in its own spot along the
// counter (the server's number for the page picks it); one still waiting at the start when the others are found
// moves over to it
const crew = match.crew = YS.ClimbTogether(sp, sdf, flies, n => { if (sp.state === 'stick' && !sp.line && len(sub(sp.p, startAt(0))) < L) sp.place(startAt(n)); }, fan, { cooker: match.cooker });

const canvas = document.getElementById('c'), $ = id => document.getElementById(id);
const g = YS.Gfx(canvas, { fog: [0.16, 0.2, 0.24], fogK: 0.00085, light: YS.KITCHEN.sun });
if (!g) { $('status').textContent = 'WebGL is not available in this browser.'; throw 0; }

// drawing the kitchen and the spiders (scene.js)
const S = YS.ClimbScene(g, sdf), { disc, lit, lineOf, drawSpider } = S;

// ---- camera: rolls with the spider. h = where the view is headed, kept perpendicular to up as both turn over edges ----
// the camera keeps to the spider's scale (L: distances as first tuned for a bigger spider); zoomed out it can pull
// well back, to take in the room
const ZOOM = [2.5 * L, 40 * L];
// near: as far out as the camera's nearest approach to a surface allows (the march below keeps it 0.5 L off them),
// for depth precision: decor a quarter of a centimetre proud stays apart from what it is on, right across the room
const cam = YS.Camera({ fov: 60, near: 0.3 * L, far: 1400 });
// view: the camera rig. Which way is ahead (up, h, pitch) is the aim of the spider being driven (this page's own, or
// a robot the player has taken the wheel of: `driven`); the camera only follows it
const view = me.aim; Object.assign(view, { dist: 5 * L, arm: 5 * L, t: sp.p.slice() });
let driven = me, drivenBot = null;
const viewFwd = () => driven.fwd();
// on the fan's carnival ride (match.js: hanging from a blade, whirled round) the camera rides along: it turns with the
// fan, so the spider stays put on the screen and the kitchen whirls round it (the mouse still looks about, on top of
// that), and it sticks to the spider rather than easing after it (it would be left behind)
let fanWas = null;
function moveCamera(dt) {
  const D = driven, ride = D.whirled && D.sp.hanging();
  let dA = fanWas == null ? 0 : fan.angle - fanWas; dA -= 2 * Math.PI * Math.round(dA / (2 * Math.PI)); fanWas = fan.angle;
  if (ride && dA) view.h = norm(flat(rot(view.h, [0, 1, 0], dA), view.up));
  const goal = add(D.sp.p, mul(D.aim.up, 0.7 * L));
  view.t = ride ? goal : lerp(view.t, goal, damp(16, dt));
  const f = viewFwd(), want = add(view.t, mul(f, -view.dist)), room = Math.max(0.5 * L, sdf.march(view.t, want, 0.5 * L));
  view.arm = room < view.arm ? room : view.arm + (room - view.arm) * damp(4, dt); // in at once, out gently
  cam.up = D.aim.up;
  cam.follow({ e: add(view.t, mul(f, -view.arm)), t: add(view.t, f) }, dt, Infinity);
  cam.update(g.resize(), dt);
}

// ---- a person playing (pilot.js): keys, mouse, touch, buttons and a game controller ----
// the recorder (when on) goes first: it notes each of the driver's verbs as the pilot uses them
const rec = recording ? YS.ClimbRecorder(match, me, { seed, send: YS.ClimbRecorder.sender() }) : null;
if (rec) {
  addEventListener('pagehide', () => { if (rec.on) rec.flush(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && rec.on) rec.flush(); });
}
const hideHint = () => $('hint').classList.add('gone');
// the hint also goes once the spider has walked a few centimetres, or after half a minute
let hintFrom = null, hintT = 0;
const hintTick = dt => {
  if ($('hint').classList.contains('gone')) return;
  hintFrom = hintFrom || sp.p.slice();
  if ((hintT += dt) > 30 || len(sub(sp.p, hintFrom)) > 3) hideHint();
};
// playing together, a reset only takes back this spider's strands and leaves the shared flies be
const reset = () => {
  if (drivenBot) { const b = drivenBot; match.reset(b.d, match.drivers.indexOf(b.d) + 2, false); view.t = b.d.sp.p.slice(); return; } // driving: the robot goes back to the start
  if (rec) rec.event('R'); match.reset(me, crew.slot(), crew.alone()); view.t = sp.p.slice();
};
const pilot = me.pilot = YS.HumanPilot(me, {
  canvas, reset, toggleSound: () => toggleSound(), robot: () => robot(), home: () => home(), wheel: () => wheel(), treat: () => treat(), eyes: () => eyes(), brain: () => brainOpen(),
  switches: () => ({ light: fan.light, fan: fan.spin, hob: match.cooker ? match.cooker.on : undefined }),
  zoomRange: ZOOM, zoom(f) { return view.dist = clamp(view.dist * f, ZOOM[0], ZOOM[1]); },
});
const { pad, keys, rumble, locked, coarse } = pilot, ups = me.ups;
// what this page's spider does, told to the player
me.say = (m, ms) => YS.ui.toast(m, ms);
me.feel = (kind, x) => {
  if (kind === 'leap') hideHint();
  else if (kind === 'flip') sfx.click();
  else if (kind === 'eat') { YS.store.best('ys-climb-best', me.caught); sfx.crunch(); rumble(x.gold ? 0.8 : 0.4, 0.6, 160); }
  else if (kind === 'fling') rumble(0.6, 0.6, 250);
  else if (kind === 'lineCut') rumble(0.3, 0.3, 120);
  else if (kind === 'caught') rumble(0.5, 0.2, 150);
  else if (kind === 'burn') { sfx.yelp(); sfx.sizzle(1); cam.shake(0.2, 0.4 * L); rumble(0.6, 0.8, 220); }
  else if (kind === 'splash') { sfx.bloop(); cam.shake(0.15, 0.3 * L); rumble(0.4, 0.6, 180); }
  else if (kind === 'thud') { cam.shake(0.25, 0.6 * L); rumble(0.7, 0.3, 200); YS.ui.toast('Thud', 700); }
};
const flip = me.flip;

// ---- robot friends (bots.js): spiders this page plays with a robot's senses and brain. The Robot button (B) brings
// one, then a second; once more and they go home. ?bots=1 (or 2) brings them at the start, ?botlevel=easy slows them.
// They hunt with a learned brain: the one the player taught and picked in the robot gym (trainer.html), else the
// built-in Noodle (below); ?brain=off gives them the scripted one. A recording of this hunt ends when one comes (a recording must replay with the robots it had, and a
// brain's hunt isn't replayed); with recordings on, the brain's robot keeps lessons instead (recorder.js) ----
const robots = [], qs = new URLSearchParams(location.search), botLevel = qs.get('botlevel') === 'easy' ? 'easy' : 'normal';
crew.setLocals(match.framesOf);
function robot() {
  if (robots.length >= 2) { YS.ui.toast('Two robots is the most. Home sends one home.', 1600); return; }
  if (rec) rec.event('B', botLevel);
  if (robotBrain && rec && rec.on) rec.stop('brain');
  const d = YS.ClimbBot(match, { level: botLevel, rnd: match.rnd, brain: robotBrain });
  const tag = document.createElement('div'); tag.className = 'tag robot'; tag.hidden = true;
  const nm = document.createElement('b'); nm.textContent = '\u{1F916} ' + d.name; const n = document.createElement('span'); tag.append(nm, n);
  $('tags').append(tag);
  // o: drawn like the others playing (crewSp below)
  const b = { d, name: d.name, brain: robotBrain && robotBrain.name, bp: robotBrain ? d.pilot : null, look: d.outfit, tag, count: n, o: { c: d.sp, look: d.outfit, get squint() { return d.charge >= 0 || d.sneaking; }, get eat() { return d.eatT; } } };
  if (robotBrain && lessons) b.les = YS.ClimbLessons(match, d, { send: YS.ClimbRecorder.sender() });
  robots.push(b); crew.addBot(b);
  YS.ui.toast(`\u{1F916} ${d.name} wants to hunt too!` + (robotBrain ? ` (with the brain ${robotBrain.name})` : ''), 1500);
}
// Home (H, the Home button; shown while a robot is along): the nearest robot goes home (given back first if driven)
function home() {
  const b = nearestRobot(); if (!b) return;
  if (rec) rec.event('H', robots.indexOf(b));
  if (drivenBot === b) handBack();
  robots.splice(robots.indexOf(b), 1);
  logBrain(b); b.d.sp.clearWebs(); match.remove(b.d); crew.removeBot(b); b.tag.remove(); if (b.les) b.les.stop('home');
  YS.ui.toast(`\u{1F44B} ${b.name} went home`, 1300);
}
// name tags over this page's robots (like together.js's for the others)
function labelRobots() {
  const W = canvas.clientWidth, H = canvas.clientHeight;
  for (const b of robots) {
    const c = b.d.sp, at = add(c.p, mul(c.up, 0.75 * L)), q = cam.project(at, W, H);
    if (!q || q[0] < -60 || q[0] > W + 60 || q[1] < -30 || q[1] > H + 30) { b.tag.hidden = true; continue; }
    b.tag.hidden = false;
    b.tag.style.transform = `translate(${q[0].toFixed(1)}px, ${q[1].toFixed(1)}px) translate(-50%, -100%)`;
    b.tag.classList.toggle('behind', sdf.march(cam.eye, at, 0) < len(sub(at, cam.eye)) - 0.3 * L);
    const n = b.d.caught ? ` \u00b7 ${b.d.caught}` : ''; if (b.count._v !== n) { b.count._v = n; b.count.textContent = n; }
  }
}
// ---- take the wheel (G, the Drive button): these hands (pilot.js) work the nearest robot's controls, and the camera
// goes with it; this page's own spider waits. Again (or Reset) gives it back. Driving a brain's robot, with recordings
// on, is a lesson for it: what the player did, where the brain was, to copy (recorder.js: ClimbLessons) ----
const idle = { poll() {}, axes: () => null };
const nearestRobot = () => robots.slice().sort((a, b) => len(sub(a.d.sp.p, sp.p)) - len(sub(b.d.sp.p, sp.p)))[0];
function wheel() {
  if (drivenBot) { handBack(); return; }
  const b = nearestRobot();
  if (!b) { YS.ui.toast('Bring a robot first (the Robot button)', 1300); return; }
  if (rec && rec.on) rec.stop('wheel'); // the robot's moves are the player's now: this hunt can't be replayed
  b.pilot0 = b.d.pilot; b.say0 = b.d.say;
  b.d.pilot = pilot; b.d.say = me.say; me.pilot = idle; pilot.drive(b.d);
  driven = b.d; drivenBot = b;
  YS.ui.toast(`\u{1F3AE} You're driving ${b.name}! Show it how to hunt.`, 1800);
}
function handBack() {
  const b = drivenBot; if (!b) return;
  pilot.drive(me); me.pilot = pilot;
  b.d.pilot = b.pilot0; b.d.say = b.say0; if (b.pilot0.resume) b.pilot0.resume();
  driven = me; drivenBot = null;
  YS.ui.toast(`${b.name} is hunting on its own again`, 1300);
}

// ---- treats (T, the Treat button): toss a glow-jelly treat to the nearest robot. One that lands is a "Good spider!":
// with recordings on, a brain's robot keeps it in its lessons, and what it did just before counts as worth copying.
// One every 10 s at most ----
const TREAT_EVERY = 10, TREAT_RANGE = 80, treats = [];
let treatT = -99;
function treat() {
  if (drivenBot) { YS.ui.toast(`Give the wheel back first${pilot.say('wheel')}`, 1100); return; }
  const b = nearestRobot();
  if (!b) { YS.ui.toast('Bring a robot first (the Robot button)', 1300); return; }
  const far = len(sub(b.d.sp.p, sp.p));
  if (far > TREAT_RANGE) { YS.ui.toast(`Get closer to ${b.name} to toss a treat`, 1300); return; }
  if (match.t - treatT < TREAT_EVERY) { YS.ui.toast(`${b.name} is still munching the last one`, 1100); return; }
  treatT = match.t;
  // an arc that lands where the robot will be (it keeps walking meanwhile)
  const fl = clamp(far / 45, 0.35, 0.9), from = add(sp.p, mul(sp.up, 0.8 * L)), to = add(b.d.sp.p, mul(b.d.sp.v, fl));
  const v = add(mul(sub(to, from), 1 / fl), [0, 0.5 * T.GRAV * fl, 0]);
  treats.push({ p: from, v, t: 0, fl, b, done: false });
  sfx.click();
}
function moveTreats(dt) {
  for (const k of treats) {
    // on its way down, it bends toward where the robot is now (the robot reaches out and catches it)
    const rem = k.fl - k.t;
    if (!k.done && rem > 0.06 && robots.includes(k.b)) k.v = lerp(k.v, add(mul(sub(add(k.b.d.sp.p, mul(k.b.d.sp.up, 0.3 * L)), k.p), 1 / rem), [0, 0.5 * T.GRAV * rem, 0]), damp(6, dt));
    k.t += dt; k.v = add(k.v, [0, -T.GRAV * dt, 0]); k.p = add(k.p, mul(k.v, dt));
    if (!k.done && k.t >= k.fl) {
      k.done = true;
      const b = k.b, ok = robots.includes(b) && len(sub(b.d.sp.p, k.p)) < 3 * L;
      if (ok) { k.gone = true; b.treats = (b.treats || 0) + 1; b.d.eatT = 0.9; b.d.ups.play(2); if (b.les) b.les.treat(); sfx.crunch(); YS.ui.toast(`Good spider, ${b.name}!`, 1300); }
      else YS.ui.toast('Missed! Try again in a moment', 1000);
    }
  }
  for (let i = treats.length - 1; i >= 0; i--) if (treats[i].gone || treats[i].t > 2.5) treats.splice(i, 1);
}

// ---- the eye view (V, the Eyes button): what a spider's eight eyes tell it (eyes.js), the senses a robot's brain
// gets. Off, then the spider being driven, then each robot in turn, then off. Drawn only while open ----
const eyeView = YS.EyeView($('eyecv'));
let eyesOf = null, eyeT = 0;
function eyes() {
  const list = [driven, ...robots.map(b => b.d).filter(d => d !== driven)], i = eyesOf ? list.indexOf(eyesOf) : -1;
  eyesOf = list[i + 1] || null; eyeT = 0;
  $('eyepanel').hidden = !eyesOf; $('eyes').setAttribute('aria-pressed', String(!!eyesOf));
}
function lookThrough(dt) {
  if (!eyesOf) return;
  if (eyesOf !== me && !robots.some(b => b.d === eyesOf)) { eyesOf = null; $('eyepanel').hidden = true; $('eyes').setAttribute('aria-pressed', 'false'); return; } // its robot went home
  if ((eyeT -= dt) > 0) return;
  eyeT = 0.1;
  const b = robots.find(x => x.d === eyesOf);
  YS.ui.text('eyewho', `\u{1F441} ${b ? b.name + '\u2019s' : 'Your spider\u2019s'} eyes${b && b.d.pilot && b.d.pilot.mode === 'learned' ? ' (what its brain sees)' : ''}`);
  eyeView.draw(YS.SpiderSenses(match, eyesOf, {}));
}

// ---- the brain view (N, the Brain button; shown while a robot with a learned brain is along): its brain as it
// thinks (brainview.js), at full speed. Tap a neuron: what it is;
// for a thinking one, what it listens to most and the three moments it fired hardest (what the robot saw then,
// drawn as the eye view draws it). Closed, it costs nothing: the brain isn't asked for its layers ----
const brainLabels = YS.BrainView.hunterLabels(), brainView = YS.BrainView($('braincv'), brainLabels);
const minis = [...$('moments').querySelectorAll('canvas')].map(c => ({ canvas: c, eye: YS.EyeView(c) })), N_SENSES = YS.SENSES.size;
let brainOf = null, brainKeep = null, brainN = -1, brainT = 0, pickN = null, tops = null;
function brainOpen() {
  if (brainOf) { brainClose(); return; }
  const mine = robots.filter(b => b.bp), b = mine.includes(drivenBot) ? drivenBot : mine.sort((x, y) => len(sub(x.d.sp.p, sp.p)) - len(sub(y.d.sp.p, sp.p)))[0];
  if (!b) { YS.ui.toast('Only a robot with a learned brain has one to see', 1500); return; }
  brainOf = b; b.bp.keep = brainKeep = []; brainN = -1; brainT = 0; pickN = null;
  tops = b.bp.net.sizes.map(n => Array.from({ length: n }, () => []));
  brainView.set(b.bp.net);
  $('brainpanel').hidden = false; $('brainbtn').setAttribute('aria-pressed', 'true'); hideHint();
  $('neuron').textContent = 'Tap a dot to learn what it does.'; $('moments').classList.add('none');
}
function brainClose() {
  if (brainOf && brainOf.bp) brainOf.bp.keep = null;
  brainOf = null; brainKeep = null; tops = null;
  $('brainpanel').hidden = true; $('brainbtn').setAttribute('aria-pressed', 'false');
}
// after each decision: each thinking neuron keeps its three strongest moments (a second or more apart)
function remember() {
  const t = match.t;
  for (let l = 1; l < brainKeep.length - 1; l++) {
    const A = brainKeep[l], T = tops[l];
    for (let i = 0; i < A.length; i++) {
      const a = A[i], list = T[i];
      if (list.length >= 3 && a <= list[2].a) continue;
      const near = list.find(e => Math.abs(t - e.t) < 1.5);
      if (near) { if (a > near.a) { near.a = a; near.t = t; near.v = brainKeep[0].slice(0, N_SENSES); } }
      else list.push({ a, t, v: brainKeep[0].slice(0, N_SENSES) });
      list.sort((x, y) => y.a - x.a); if (list.length > 3) list.length = 3;
    }
  }
}
const ago = t => { const s = Math.max(0, Math.round(match.t - t)); return s < 2 ? 'just now' : s < 90 ? `${s} s ago` : `${Math.round(s / 60)} min ago`; };
function showNeuron() {
  const p = pickN, net = brainOf.bp.net, last = net.sizes.length - 1, k = brainKeep && brainKeep[p.layer], v = k ? k[p.i] : null;
  const val = v == null ? '' : ` (now ${v >= 0 ? '+' : ''}${v.toFixed(2)})`;
  $('moments').classList.add('none');
  if (p.layer === 0) { $('neuron').textContent = `It sees: ${brainLabels.names[p.i]}${val}. Warm lines carry it on to the thinking neurons it excites, cool lines to the ones it calms.`; return; }
  if (p.layer === last) { $('neuron').textContent = `It does: ${brainLabels.outputs[p.i]}${val}. ${p.i < YS.HUNTER.CONT ? 'A number: how much.' : 'Above 0 means yes.'}`; return; }
  const L = net.layers[p.layer - 1], w = Array.from({ length: L.nin }, (_, j) => [j, L.W[p.i * L.nin + j]]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3);
  const what = j => p.layer === 1 ? brainLabels.names[j] : `thinking neuron ${j + 1}`;
  const list = tops[p.layer][p.i];
  $('neuron').textContent = `Thinking neuron ${p.i + 1} of layer ${p.layer}${val}. It listens most to ${w.map(([j, x]) => `${what(j)} (${x > 0 ? 'excites' : 'calms'})`).join(', ')}.` +
    (list.length ? ` It fired hardest at these moments (${list.map(e => ago(e.t)).join(', ')}):` : ' It hasn\u2019t fired much yet.');
  if (list.length) { $('moments').classList.remove('none'); minis.forEach((m, j) => { const c = m.canvas; c.style.visibility = list[j] ? '' : 'hidden'; if (list[j]) m.eye.draw(YS.SpiderSenses.decode(list[j].v)); }); }
}
$('braincv').addEventListener('pointerdown', e => {
  if (!brainOf) return;
  const r = $('braincv').getBoundingClientRect(), h = brainView.hit(e.clientX - r.left, e.clientY - r.top);
  pickN = h; if (h) showNeuron(); else { $('neuron').textContent = 'Tap a dot to learn what it does.'; $('moments').classList.add('none'); }
  brainT = 0;
});
function brainTick(dt) {
  if (!brainOf) return;
  if (!robots.includes(brainOf)) { brainClose(); return; }
  const bp = brainOf.bp;
  if (bp.n !== brainN && brainKeep.length) { brainN = bp.n; remember(); }
  if ((brainT -= dt) > 0) return;
  brainT = 1 / 15;
  YS.ui.text('brainwho', `\u{1F9E0} ${brainOf.name}\u2019s brain` + (drivenBot === brainOf ? ' (resting: you\u2019re driving)' : brainKeep.length ? '' : ' (waking up\u2026)'));
  brainView.draw(brainKeep.length ? brainKeep : null, { pick: pickN, out: YS.BrainView.hunterOut });
}

// ---- how a brain's robots do in the Fly hunt (the brains page shows it): flies caught, time out hunting, treats,
// time driven. Kept with this player's things (YS.store), by brain name ('b:' + name) ----
const BRAIN_LOG = 'ys-climb-brainlog';
function logBrain(b) {
  if (!b.brain) return;
  const got = b.d.caught - (b.logged || 0), secs = b.secs || 0, treats = b.treats || 0, drove = b.drove || 0;
  if (!got && secs < 1 && !treats && drove < 1) return;
  let all; try { all = JSON.parse(YS.store.get(BRAIN_LOG) || '{}'); } catch (e) { all = {}; }
  const key = 'b:' + b.brain, o = all[key] = all[key] || { flies: 0, secs: 0, treats: 0, drove: 0 };
  o.flies += got; o.secs = Math.round(o.secs + secs); o.treats += treats; o.drove = Math.round(o.drove + drove);
  b.logged = b.d.caught; b.secs = 0; b.treats = 0; b.drove = 0;
  YS.store.set(BRAIN_LOG, JSON.stringify(all));
}
let logT = 0;
function tallyBrains(dt) {
  for (const b of robots) { if (!b.brain) continue; b.secs = (b.secs || 0) + dt; if (drivenBot === b) b.drove = (b.drove || 0) + dt; }
  if ((logT += dt) >= 20) { logT = 0; robots.forEach(logBrain); }
}
const logAll = () => { robots.forEach(logBrain); YS.store.flush(); }; // (after the store's own pagehide flush: send again)
addEventListener('pagehide', logAll);
document.addEventListener('visibilitychange', () => { if (document.hidden) logAll(); });

let robotBrain = null;
const lessons = YS.ClimbRecorder.wanted();
addEventListener('pagehide', () => { for (const b of robots) if (b.les && b.les.on) b.les.flush(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) for (const b of robots) if (b.les && b.les.on) b.les.flush(); });
// the built-in brain, Noodle (brains/Noodle.json, baked into the page by build.py: build.json's "data"): the robots
// hunt with it when the player hasn't picked one of their own, or theirs can't be had (no server, gone, or made for
// other senses). ?brain=off: no brain at all, the scripted robot
const BUILT_IN = 'Noodle';
const builtIn = () => {
  const j = YS.Hunter.upgrade(YS.data && YS.data.brain); // (made for older senses: brought up to date)
  if (!j || !YS.Hunter.fits(j)) return null;
  const b = YS.Brain.load(j); b.name = BUILT_IN; return b;
};
const brainOff = qs.get('brain') === 'off', brainPick = !brainOff && YS.store.server && YS.store.get('ys-climb-brain');
const startBots = () => { if (!robotBrain && !brainOff) robotBrain = builtIn(); for (let i = 0; i < Math.min(2, +qs.get('bots') || 0); i++) robot(); };
if (brainPick) fetch('/api/brains/get?name=' + encodeURIComponent(brainPick)).then(r => r.ok ? r.json() : null).then(YS.Hunter.upgrade).then(j => {
  if (j && YS.Hunter.fits(j)) { robotBrain = YS.Brain.load(j); robotBrain.name = brainPick; }
}).catch(() => {}).then(startBots);
else startBots();

// the recording badge: on while this hunt is being recorded for the robot gym, and why it stopped
let recWas = false;
const recWhy = { brain: 'Recording stopped: a robot with a brain came (it keeps its own lessons instead)', wheel: 'Recording stopped: you took a robot\u2019s wheel', crew: 'Recording stopped: someone came to play' };
// a long fall with no safety line: say once in a while that Reset (R) puts the spider back up on the counter
let fallY = null, fallTipT = -999;
function fallTip() {
  const s = me.sp;
  if (s.state === 'air' && !s.line) { if (fallY == null) fallY = s.p[1]; }
  else if (s.state !== 'air') {
    if (fallY != null && fallY - s.p[1] > 40 && !drivenBot && performance.now() / 1000 - fallTipT > 120) { fallTipT = performance.now() / 1000; YS.ui.toast(`Long way down! Reset${pilot.say('reset')} takes you back up to the counter`, 2600); }
    fallY = null;
  }
}
function hud() {
  fallTip();
  const D = driven, sp = D.sp, hang = sp.hanging(), li = sp.line, u = sp.up[1]; // the spider being driven
  YS.ui.text('status', (drivenBot ? `\u{1F3AE} ${drivenBot.name}: ` : '') + (hang ? 'Hanging: forward climbs, back lets line out, sides swing' : sp.state === 'air' ? (li ? 'Leaping, line out' : 'Leaping, no line!') : sp.full ? 'Line is at full length'
    : D.charge >= 0 ? (onTarget ? 'On target!' : 'Aiming') : D.eatT > 0 ? 'Crunch crunch' : !drivenBot && crew.riding() ? `Riding on ${crew.riding()}`
    : D.riding && fan.w > 0.3 ? (fan.pull(sp.p) > 0.6 * YS.FAN.GRIP ? 'Hold on tight!' : 'Riding the fan!') : D.sneaking ? 'Sneaking' : u > 0.7 ? 'On the level' : u < -0.7 ? 'Upside down' : 'On the wall'));
  YS.ui.text('line', li ? `${sp.lineLen().toFixed(0)} / ${T.LINE} cm` : 'none');
  YS.ui.text('flies', String(me.caught));
  const w = $('wheel'); w.hidden = !robots.length; w.firstChild.textContent = drivenBot ? 'Give back' : 'Drive'; w.setAttribute('aria-pressed', String(!!drivenBot));
  $('treat').hidden = !robots.length || !!drivenBot;
  $('home').hidden = !robots.length;
  const recOn = !!(rec && rec.on); $('recdot').hidden = !recOn;
  if (recWas && !recOn) { const t = recWhy[rec.why] || 'Recording stopped'; setTimeout(() => YS.ui.toast(t, 2600), 1700); } // (after the toast for what stopped it)
  recWas = recOn;
  $('brainbtn').hidden = !robots.some(b => b.bp);
  $('leap').firstChild.textContent = hang ? 'Let go' : 'Leap';
  $('cut').disabled = !li && !sp.nearStrand();
  $('freed').hidden = !locked();
  const others = [...crew.crew(), ...robots.map(b => '\u{1F916} ' + b.name)];
  YS.ui.text('crew', others.length ? 'Hunting with ' + others.join(', ') : '');
}

let onTarget = false, ghost = 1;
const FADE_FAR = 3.5 * L, FADE_NEAR = 1.2 * L, FADE_MIN = 0.12, FADE_AIM = 0.5; // camera distance: solid beyond FAR, faintest at NEAR

// an arrow at the screen edge toward the nearest fly when none is in view
function pointer() {
  const el = $('ptr'), W = canvas.clientWidth, H = canvas.clientHeight, live = flies.alive(), sp = driven.sp;
  let best = null, bd = Infinity;
  for (const fl of live) { const d = len(sub(fl.p, sp.p)); if (d < bd) { bd = d; best = fl; } }
  const seen = best && live.some(fl => { const q = cam.project(fl.p, W, H); return q && q[0] > 0 && q[0] < W && q[1] > 0 && q[1] < H && sdf.march(cam.eye, fl.p, 0) > len(sub(fl.p, cam.eye)) - 0.3 * L; });
  if (!best || seen) { el.hidden = true; return; }
  const b = cam.basis, d = sub(best.p, cam.eye), x = dot(d, b.x), y = dot(d, b.y), ang = Math.atan2(-y, x);
  const k = Math.min((W / 2 - 40) / Math.abs(Math.cos(ang) || 1e-6), (H / 2 - 60) / Math.abs(Math.sin(ang) || 1e-6));
  el.hidden = false;
  el.style.transform = `translate(${W / 2 + Math.cos(ang) * k - 20}px, ${H / 2 + Math.sin(ang) * k - 20}px) rotate(${ang}rad)`;
  el.title = `${bd.toFixed(0)} cm away`;
}

// sounds, all synthesized: a buzz that gets louder (and pans) toward the nearest fly, and a crunch
const sfx = (() => {
  let ac = null, gain, pan, oscs = [], hum = null, humG, on = YS.store.get('ys-climb-sound') !== 'off';
  const start = () => {
    if (ac || !on) { if (ac && ac.state === 'suspended') ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ac = new AC(); gain = ac.createGain(); gain.gain.value = 0;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
    pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
    for (const f of [168, 171.5]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(lp); o.start(); oscs.push(o); }
    lp.connect(gain); (pan ? (gain.connect(pan), pan) : gain).connect(ac.destination);
    hum = ac.createOscillator(); hum.type = 'triangle'; hum.frequency.value = 45; humG = ac.createGain(); humG.gain.value = 0; // the fan's motor
    hum.connect(humG); humG.connect(ac.destination); hum.start();
  };
  addEventListener('pointerdown', start); addEventListener('touchend', start); addEventListener('keydown', start); // (touchend: Safari's cue that sound is allowed)
  return {
    get on() { return on; },
    toggle() { on = !on; YS.store.set('ys-climb-sound', on ? 'on' : 'off'); if (on) start(); else if (ac) { gain.gain.value = 0; humG.gain.value = 0; } },
    // the fan: a hum that rises with its speed, throbbing as each blade goes by, louder near it
    whirr(fan, cam) {
      if (!ac || !on) return;
      const t = ac.currentTime, s = Math.abs(fan.w) / YS.FAN.SPIN, near = clamp(1 - len(sub(KIT.fan.hub, cam.eye)) / 260, 0, 1);
      humG.gain.setTargetAtTime(0.06 * s * near * (0.7 + 0.3 * Math.sin(fan.angle * KIT.fan.blades)), t, 0.02);
      hum.frequency.setTargetAtTime(38 + 30 * s, t, 0.1);
    },
    click() {
      if (!ac || !on) return;
      const n = ac.createBufferSource(), buf = ac.createBuffer(1, ac.sampleRate * 0.04, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 6);
      n.buffer = buf; const g2 = ac.createGain(); g2.gain.value = 0.5; n.connect(g2); g2.connect(ac.destination); n.start();
    },
    buzz(fl, cam) {
      if (!ac || !on) return;
      let best = null, bd = Infinity;
      for (const f of fl.alive()) { const d = len(sub(f.p, cam.eye)); if (d < bd) { bd = d; best = f; } }
      const t = ac.currentTime, near = best ? clamp(1 - bd / 110, 0, 1) : 0, land = best && best.state === 'land' ? 0.15 : 1;
      gain.gain.setTargetAtTime(0.09 * near * near * land, t, 0.05);
      if (best) {
        const wob = best.state === 'stuck' ? 1.35 : 1 + 0.04 * Math.sin(t * 13);
        oscs.forEach((o, i) => o.frequency.setTargetAtTime((168 + i * 3.5) * wob, t, 0.03));
        if (pan) pan.pan.setTargetAtTime(clamp(dot(norm(sub(best.p, cam.eye)), cam.basis.x), -1, 1) * 0.8, t, 0.05);
      }
    },
    // a fly hitting a hot ring: a crackling hiss (k: how loud, 0..1, for how near)
    sizzle(k = 1) {
      if (!ac || !on) return;
      const t = ac.currentTime, n = ac.createBufferSource(), buf = ac.createBuffer(1, ac.sampleRate * 0.7, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) { const u = i / d.length; d[i] = (Math.random() * 2 - 1) * (1 - u) * (1 - u) * (Math.random() < 0.02 ? 3 : 0.5); }
      const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
      n.buffer = buf; const g2 = ac.createGain(); g2.gain.value = 0.22 * k; n.connect(hp); hp.connect(g2); g2.connect(ac.destination); n.start(t);
    },
    // a spider with hot feet: a squeaky "eep!" that jumps up and wobbles down
    yelp() {
      if (!ac || !on) return;
      const t = ac.currentTime, o = ac.createOscillator(), g2 = ac.createGain();
      o.type = 'square'; o.frequency.setValueAtTime(700, t); o.frequency.exponentialRampToValueAtTime(1500, t + 0.06); o.frequency.exponentialRampToValueAtTime(900, t + 0.3);
      g2.gain.setValueAtTime(0.0001, t); g2.gain.exponentialRampToValueAtTime(0.08, t + 0.02); g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      o.connect(g2); g2.connect(ac.destination); o.start(t); o.stop(t + 0.35);
    },
    // a spider falling in the coffee: a plop that bubbles up
    bloop() {
      if (!ac || !on) return;
      const t = ac.currentTime;
      [0, 0.09, 0.17].forEach((dt, i) => {
        const o = ac.createOscillator(), g2 = ac.createGain(), f = [220, 330, 420][i];
        o.type = 'sine'; o.frequency.setValueAtTime(f, t + dt); o.frequency.exponentialRampToValueAtTime(f * 2.6, t + dt + 0.08);
        g2.gain.setValueAtTime(0.0001, t + dt); g2.gain.exponentialRampToValueAtTime(i ? 0.07 : 0.14, t + dt + 0.01); g2.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.1);
        o.connect(g2); g2.connect(ac.destination); o.start(t + dt); o.stop(t + dt + 0.12);
      });
    },
    crunch() {
      if (!ac || !on) return;
      const t = ac.currentTime, n = ac.createBufferSource(), buf = ac.createBuffer(1, ac.sampleRate * 0.25, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2) * (Math.sin(i / 300) > 0 ? 1 : 0.3);
      n.buffer = buf; const g2 = ac.createGain(); g2.gain.value = 0.35; n.connect(g2); g2.connect(ac.destination); n.start(t);
    },
  };
})();
function toggleSound() { sfx.toggle(); $('snd').setAttribute('aria-pressed', String(sfx.on)); YS.ui.toast(sfx.on ? 'Sound on' : 'Sound off', 600); }
$('snd').setAttribute('aria-pressed', String(sfx.on));

YS.loop(dt => {
  hintTick(dt);
  if (rec && rec.on && !crew.alone()) rec.stop('crew'); // someone else is here: their spiders can't be replayed
  let step = rec ? rec.begin(dt) : dt;
  match.step(step); // everyone moves, the fan turns, the flies fly (match.js)
  if (rec) rec.end();
  for (const b of robots) if (b.les) b.les.tick(step, drivenBot === b);
  moveTreats(step);
  tallyBrains(step);
  moveCamera(dt);
  const parts = lit(YS.spiderParts(g, sp.rig, sp.pose(), { squint: me.charge >= 0 || me.sneaking ? 0.4 : 0, fang: me.eatT > 0 ? 0.5 + 0.5 * Math.sin(me.eatT * 30) : 0 }), sp);
  // the others playing (together.js): dressed in their own outfits, trailing their own silk
  const crewSp = [...crew.others(), ...robots.map(b => b.o)], drivenO = drivenBot && drivenBot.o;
  const crewParts = crewSp.map(o => lit(YS.spiderParts(g, o.c.rig, o.c.pose(), { look: o.look, squint: o.squint ? 0.4 : 0, fang: o.eat > 0 ? 0.5 + 0.5 * Math.sin(o.eat * 30) : 0 }), o.c));
  const fanItems = S.fanItems(fan), cookerItems = S.cookerItems(match.cooker, match.t), flyItems = flies.parts(g, match.t);
  S.occlude([sp, ...crewSp.map(o => o.c)]);
  const movers = [...parts, ...crewParts.flat(), ...fanItems, ...cookerItems, ...flyItems];
  const mapped = S.sun(driven.sp.p, movers, fan); S.view(cam, movers); // the light, shadows and nooks, before the frame
  g.begin(cam);
  g.drawAll(S.scenery);
  g.drawAll(fanItems);
  g.drawAll(cookerItems);
  if (!mapped) g.blended(() => { S.shadows(sp); for (const o of crewSp) S.shadows(o.c); });
  S.splash(match.splashes);
  S.strands();
  lineOf(sp);
  crewSp.forEach((o, i) => {
    if (o !== drivenO) g.drawAll(crewParts[i]); // the one being driven is drawn last, fading like the player's own
    lineOf(o.c, o.look.web);
  });
  for (const k of treats) g.draw(g.M.ico0, ball(k.p, 0.22 * L), [0.35, 1, 0.85], { e: 1 }); // glow jelly
  g.drawAll(flyItems);
  g.blended(() => { S.hobGlow(match.cooker); S.steam(match.t); });
  const D = driven, Dsp = D.sp;
  if (D.charge >= 0) {
    const a = Dsp.predict(Dsp.p, Dsp.leapV(viewFwd(), D.power()));
    onTarget = flies.alive().some(fl => a.pts.some(p => len(sub(p, fl.p)) < YS.FLIES.CATCH));
    const c = onTarget ? [0.3, 1, 0.4] : a.kind === 'land' ? P.orange : a.kind === 'catch' ? P.eye : [1, 0.3, 0.3];
    a.pts.forEach((p, i) => { if (i % 4 === 3) g.draw(g.M.ico0, ball(p, 0.08 * L), c, { e: 1 }); });
    if (a.kind === 'land') { const s = sdf.onSurface(a.end); g.blended(() => disc(s.p, s.n, 0.7 * L, c, 0.55)); } else g.draw(g.M.ico0, ball(a.end, 0.25 * L), c, { e: 1 });
  } else onTarget = false;
  // the spider fades as the camera closes in (and while aiming), so it never hides where you're going
  const near = len(sub(cam.eye, Dsp.p)), want = Math.min(clamp((near - FADE_NEAR) / (FADE_FAR - FADE_NEAR), FADE_MIN, 1), D.charge >= 0 ? FADE_AIM : 1);
  ghost += (want - ghost) * damp(10, dt);
  if (drivenO) {
    g.drawAll(parts);
    drawSpider(crewParts[crewSp.indexOf(drivenO)], ghost);
  } else drawSpider(parts, ghost);
  pointer();
  crew.label(cam, canvas.clientWidth, canvas.clientHeight); labelRobots();
  sfx.buzz(flies, cam); sfx.whirr(fan, cam);
  for (const f of match.cooker.puffs) if (!f.heard) { f.heard = true; sfx.sizzle(clamp(1 - len(sub(f.p, cam.eye)) / 250, 0.15, 1)); } // a fly crisped
  lookThrough(dt);
  brainTick(dt);
  hud();
});
YS.climbGame = { g, S, fan, flip, ghost: () => ghost, pad, ups, sp, sdf, view, cam, keys, reset, flies, crew, caught: () => me.caught, match, me, pilot, rec, robots, robot, home, wheel, treat, eyes, brain: brainOpen, get brainOf() { return brainOf; }, brainView, get tops() { return tops; },  get eyesOf() { return eyesOf; }, get driven() { return driven; } };
}
