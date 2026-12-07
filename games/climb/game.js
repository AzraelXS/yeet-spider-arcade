// Fly hunt (climb.html): walk on anything, leap, hang from a safety line, climb back, and hunt robot flies.
{
const { add, sub, mul, dot, cross, len, norm, lerp, clamp, damp, seg, ball, boxM, model } = YS.math, P = YS.palette;
const { rot, turn, flat } = YS.climbMath, T = YS.CLIMB, KIT = YS.KITCHEN, L = T.L;
// the rules and everything in the kitchen (match.js); this page's own spider is its first driver (driver.js).
// Recording this hunt to teach the robots (recorder.js, opt-in): the match is seeded, so the recording replays exactly
const recording = YS.ClimbRecorder.wanted(), seed = recording ? Math.floor(Math.random() * 2 ** 32) : 0;
const match = YS.ClimbMatch(recording ? { rnd: YS.seeded(seed) } : {}), { sdf, fan, flies } = match, startAt = match.startAt;
const sp = match.climber(KIT.start), me = match.add(YS.ClimbDriver(sp, match, { rnd: match.rnd }));
// the kitchen as drawn once at the start: everything but the lamp (it lights up) and what fan.js adds (it moves)
const still = KIT.solids.filter(s => !(s.o && s.o.lamp));
// playing together, when served by the home server (together.js). Each spider starts in its own spot along the
// counter (the server's number for the page picks it); one still waiting at the start when the others are found
// moves over to it
const crew = match.crew = YS.ClimbTogether(sp, sdf, flies, n => { if (sp.state === 'stick' && !sp.line && len(sub(sp.p, startAt(0))) < L) sp.place(startAt(n)); }, fan);

const canvas = document.getElementById('c'), $ = id => document.getElementById(id);
const g = YS.Gfx(canvas, { fog: [0.16, 0.2, 0.24], fogK: 0.00085 });
if (!g) { $('status').textContent = 'WebGL is not available in this browser.'; throw 0; }

const shape = s => s.type === 'box' ? [[g.M.box, boxM(s), s.col, { spec: 0.2, ...s.o }]]
  : s.type === 'rbox' ? [[g.M.box, model(mul([Math.cos(s.a), 0, -Math.sin(s.a)], 2 * s.h[0]), [0, 2 * s.h[1], 0], mul([Math.sin(s.a), 0, Math.cos(s.a)], 2 * s.h[2]), s.c), s.col, { spec: 0.2, ...s.o }]]
  : s.type === 'cyl' ? [[g.M.ring, model([s.r, 0, 0], [0, s.h, 0], [0, 0, s.r], add(s.c, [0, s.h / 2, 0])), s.col, { spec: 0.4, ...s.o }]]
    : s.type === 'cap' ? [[g.M.ring, seg(s.a, s.b, s.r), s.col, { spec: 0.4, ...s.o }], ...[s.a, s.b].map(p => [g.M.ico1, ball(p, s.r), s.col, { spec: 0.4, ...s.o }])]
      : [[g.M.ico1, ball(s.c, s.r), s.col, { spec: 0.4, ...s.o }]];
const scenery = [...still, ...KIT.decor].flatMap(shape);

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
function moveCamera(dt) {
  const D = driven;
  view.t = lerp(view.t, add(D.sp.p, mul(D.aim.up, 0.7 * L)), damp(16, dt));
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
// playing together, a reset only takes back this spider's strands and leaves the shared flies be
const reset = () => {
  if (drivenBot) { const b = drivenBot; match.reset(b.d, match.drivers.indexOf(b.d) + 2, false); view.t = b.d.sp.p.slice(); return; } // driving: the robot goes back to the start
  if (rec) rec.event('R'); match.reset(me, crew.slot(), crew.alone()); view.t = sp.p.slice();
};
const pilot = me.pilot = YS.HumanPilot(me, {
  canvas, reset, toggleSound: () => toggleSound(), robot: () => robot(), wheel: () => wheel(), treat: () => treat(),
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
  else if (kind === 'thud') { cam.shake(0.25, 0.6 * L); rumble(0.7, 0.3, 200); YS.ui.toast('Thud', 700); }
};
const flip = me.flip;

// ---- robot friends (bots.js): spiders this page plays with a robot's senses and brain. The Robot button (B) brings
// one, then a second; once more and they go home. ?bots=1 (or 2) brings them at the start, ?botlevel=easy slows them.
// A brain the player taught and picked in the robot gym (trainer.html) hunts in place of the scripted one, unless
// ?brain=off. A recording of this hunt ends when one comes (a recording must replay with the robots it had, and a
// brain's hunt isn't replayed); with recordings on, the brain's robot keeps lessons instead (recorder.js) ----
const robots = [], qs = new URLSearchParams(location.search), botLevel = qs.get('botlevel') === 'easy' ? 'easy' : 'normal';
crew.setLocals(match.framesOf);
function robot() {
  if (rec) rec.event('B', botLevel);
  if (robots.length >= 2) {
    if (drivenBot) handBack();
    for (const b of robots.splice(0)) { b.d.sp.clearWebs(); match.remove(b.d); crew.removeBot(b); b.tag.remove(); if (b.les) b.les.stop('home'); }
    YS.ui.toast('The robots went home', 1200); return;
  }
  if (robotBrain && rec && rec.on) rec.stop('brain');
  const d = YS.ClimbBot(match, { level: botLevel, rnd: match.rnd, brain: robotBrain });
  const tag = document.createElement('div'); tag.className = 'tag robot'; tag.hidden = true;
  const nm = document.createElement('b'); nm.textContent = '\u{1F916} ' + d.name; const n = document.createElement('span'); tag.append(nm, n);
  $('tags').append(tag);
  // o: drawn like the others playing (crewSp below)
  const b = { d, name: d.name, look: d.outfit, tag, count: n, o: { c: d.sp, look: d.outfit, get squint() { return d.charge >= 0 || d.sneaking; }, get eat() { return d.eatT; } } };
  if (robotBrain && lessons) b.les = YS.ClimbLessons(match, d, { send: YS.ClimbRecorder.sender() });
  robots.push(b); crew.addBot(b);
  YS.ui.toast(`\u{1F916} ${d.name} wants to hunt too!` + (robotBrain ? ` (with the brain ${robotBrain.name})` : ''), 1500);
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
  if (drivenBot) { YS.ui.toast('Give the wheel back first (G)', 1100); return; }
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
      if (ok) { k.gone = true; b.d.eatT = 0.9; b.d.ups.play(2); if (b.les) b.les.treat(); sfx.crunch(); YS.ui.toast(`Good spider, ${b.name}!`, 1300); }
      else YS.ui.toast('Missed! Try again in a moment', 1000);
    }
  }
  for (let i = treats.length - 1; i >= 0; i--) if (treats[i].gone || treats[i].t > 2.5) treats.splice(i, 1);
}

let robotBrain = null;
const lessons = YS.ClimbRecorder.wanted();
addEventListener('pagehide', () => { for (const b of robots) if (b.les && b.les.on) b.les.flush(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) for (const b of robots) if (b.les && b.les.on) b.les.flush(); });
const brainPick = YS.store.server && qs.get('brain') !== 'off' && YS.store.get('ys-climb-brain');
const startBots = () => { for (let i = 0; i < Math.min(2, +qs.get('bots') || 0); i++) robot(); };
if (brainPick) fetch('/api/brains/get?name=' + encodeURIComponent(brainPick)).then(r => r.ok ? r.json() : null).then(j => {
  if (j && YS.Hunter.fits(j)) { robotBrain = YS.Brain.load(j); robotBrain.name = brainPick; }
}).catch(() => {}).then(startBots);
else startBots();

function hud() {
  const D = driven, sp = D.sp, hang = sp.hanging(), li = sp.line, u = sp.up[1]; // the spider being driven
  YS.ui.text('status', (drivenBot ? `\u{1F3AE} ${drivenBot.name}: ` : '') + (hang ? 'Hanging: forward climbs, back lets line out, sides swing' : sp.state === 'air' ? (li ? 'Leaping, line out' : 'Leaping, no line!') : sp.full ? 'Line is at full length'
    : D.charge >= 0 ? (onTarget ? 'On target!' : 'Aiming') : D.eatT > 0 ? 'Crunch crunch' : !drivenBot && crew.riding() ? `Riding on ${crew.riding()}`
    : D.riding && fan.w > 0.3 ? (fan.pull(sp.p) > 0.6 * YS.FAN.GRIP ? 'Hold on tight!' : 'Riding the fan!') : D.sneaking ? 'Sneaking' : u > 0.7 ? 'On the level' : u < -0.7 ? 'Upside down' : 'On the wall'));
  YS.ui.text('line', li ? `${sp.lineLen().toFixed(0)} / ${T.LINE} cm` : 'none');
  YS.ui.text('flies', String(me.caught));
  const w = $('wheel'); w.hidden = !robots.length; w.firstChild.textContent = drivenBot ? 'Give back' : 'Drive'; w.setAttribute('aria-pressed', String(!!drivenBot));
  $('treat').hidden = !robots.length || !!drivenBot;
  $('leap').firstChild.textContent = hang ? 'Let go' : 'Leap';
  $('cut').disabled = !li && !sp.nearStrand();
  $('freed').hidden = !locked();
  const others = [...crew.crew(), ...robots.map(b => '\u{1F916} ' + b.name)];
  YS.ui.text('crew', others.length ? 'Hunting with ' + others.join(', ') : '');
}

// ---- drawing helpers ----
function disc(p, n, r, c, alpha, e = 1) {
  const x = norm(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)), z = cross(x, n);
  g.draw(g.M.ring, model(mul(x, r), mul(n, 0.01 * L), mul(z, r), add(p, mul(n, 0.03 * L))), c, { alpha, e });
}
function shadows(sp) { // the engine's shadows only know the floor; these sit on whatever the spider is on
  const dark = [0.02, 0.03, 0.05], s = sdf.onSurface(sp.p), h = len(sub(sp.p, s.p)), Z = T.SIZE;
  const flatness = r => { const x = norm(cross(Math.abs(s.n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], s.n)), z = cross(x, s.n); let m = 0; for (const [a, b] of [[r, 0], [-r, 0], [0, r], [0, -r]]) m = Math.max(m, Math.abs(sdf.exact(add(s.p, add(mul(x, a), mul(z, b)))).d)); return m; };
  if (h < 5 * L) { const a = 0.34 * (1 - h / (5 * L)) * clamp(1 - flatness(0.8 * Z) / (0.3 * Z), 0, 1); if (a > 0.02) disc(s.p, s.n, 0.95 * Z, dark, a, 0); }
  if (sp.state === 'stick') for (const ft of sp.feet) if (ft.t >= 1) disc(sub(ft.p, mul(ft.n, 0.08 * Z)), ft.n, 0.2 * Z, dark, 0.3, 0);
}
// silk in the outfit's web colour (the wardrobe's web, the feeder's glow jelly); the factory web is glow-jelly cyan.
// Rainbow and cotton candy are cut into short pieces so their colour bands drift along each thread.
// web: the colour of whoever spun it (a strand's .web, another player's outfit); this player's by default
function silk(a, b, r, glow, web = YS.look.current.web) {
  const d = len(sub(b, a)), wc = YS.look.webColour(0, undefined, web), n = wc && wc.fancy ? Math.max(1, Math.min(24, Math.ceil(d / 4))) : 1;
  for (let i = 0; i < n; i++) {
    const c = n > 1 ? YS.look.webColour((i + 0.5) * 4 / 40, undefined, web) : wc;
    g.draw(g.M.hex, seg(lerp(a, b, i / n), lerp(a, b, (i + 1) / n), r), c ? c.c : P.eye, { e: c && c.e != null ? c.e : glow });
  }
}
let onTarget = false, ghost = 1;
// the light comes from above: keep an upside-down spider readable
function lit(parts, c) {
  const under = clamp(-c.up[1], 0, 1) * 0.35;
  if (under > 0.02) for (const it of parts) it[3] = { ...it[3], e: Math.max((it[3] && it[3].e) || 0, under) };
  return parts;
}
// a spider's safety line, from the glue blob to its spinnerets
function lineOf(c, web = YS.look.current.web) {
  if (!c.line) return;
  const q = [...c.line.pts, ...c.lineEnd()];
  for (let i = 1; i < q.length; i++) silk(q[i - 1], q[i], 0.03 * L, 0.6, web);
  const a = YS.look.webColour(0, undefined, web); g.draw(g.M.ico0, ball(q[0], 0.14 * L), a ? a.c : P.eye, { e: 0.6 }); // the glue blob
}

// see-through spider: a first pass writes only its depth, then its front surface is blended over the room,
// so it fades as one shape instead of showing its legs and insides through itself
const FADE_FAR = 6 * L, FADE_NEAR = 1.2 * L, FADE_MIN = 0.12, FADE_AIM = 0.5; // camera distance: solid beyond FAR, faintest at NEAR
function drawSpider(parts, a) {
  if (a > 0.98) { g.drawAll(parts); return; }
  const gl = g.gl;
  gl.colorMask(false, false, false, false); g.drawAll(parts); gl.colorMask(true, true, true, true);
  gl.depthFunc(gl.LEQUAL);
  g.blended(() => { for (const it of parts) g.draw(it[0], it[1], it[2], { ...it[3], alpha: a }); });
  gl.depthFunc(gl.LESS);
}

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
  addEventListener('pointerdown', start); addEventListener('keydown', start);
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
  if (rec && rec.on && !crew.alone()) rec.stop('crew'); // someone else is here: their spiders can't be replayed
  const step = rec ? rec.begin(dt) : dt;
  match.step(step); // everyone moves, the fan turns, the flies fly (match.js)
  if (rec) rec.end();
  for (const b of robots) if (b.les) b.les.tick(step, drivenBot === b);
  moveTreats(step);
  moveCamera(dt);
  const parts = lit(YS.spiderParts(g, sp.rig, sp.pose(), { squint: me.charge >= 0 || me.sneaking ? 0.4 : 0, fang: me.eatT > 0 ? 0.5 + 0.5 * Math.sin(me.eatT * 30) : 0 }), sp);
  g.begin(cam);
  g.drawAll(scenery);
  g.drawAll(fan.shapes().flatMap(shape));
  for (const s of sdf.strands) silk(s.a, s.b, s.r, 0.5, s.web);
  lineOf(sp);
  // the others playing (together.js): dressed in their own outfits, trailing their own silk
  const crewSp = [...crew.others(), ...robots.map(b => b.o)], drivenO = drivenBot && drivenBot.o;
  for (const o of crewSp) {
    if (o === drivenO) continue; // drawn last, fading like the player's own
    g.drawAll(lit(YS.spiderParts(g, o.c.rig, o.c.pose(), { look: o.look, squint: o.squint ? 0.4 : 0, fang: o.eat > 0 ? 0.5 + 0.5 * Math.sin(o.eat * 30) : 0 }), o.c));
    lineOf(o.c, o.look.web);
  }
  if (drivenO) lineOf(drivenO.c, drivenO.look.web);
  for (const k of treats) g.draw(g.M.ico0, ball(k.p, 0.22 * L), [0.35, 1, 0.85], { e: 1 }); // glow jelly
  g.drawAll(flies.parts(g, match.t));
  g.blended(() => {
    if (fan.light) disc([KIT.fan.hub[0], 75, KIT.fan.hub[2]], [0, 1, 0], 32, [1, 0.86, 0.55], 0.13); // the lamp's pool of light on the table
    shadows(sp); for (const o of crewSp) shadows(o.c);
  });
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
    drawSpider(lit(YS.spiderParts(g, drivenO.c.rig, drivenO.c.pose(), { look: drivenO.look, squint: drivenO.squint ? 0.4 : 0, fang: drivenO.eat > 0 ? 0.5 + 0.5 * Math.sin(drivenO.eat * 30) : 0 }), drivenO.c), ghost);
  } else drawSpider(parts, ghost);
  pointer();
  crew.label(cam, canvas.clientWidth, canvas.clientHeight); labelRobots();
  sfx.buzz(flies, cam); sfx.whirr(fan, cam);
  hud();
});
if (coarse) $('hint').textContent = 'Hunt the robot flies! Left thumb walks (push gently to sneak), right thumb looks. Hold Leap to aim. Web glues a safety line. Tap Uppies to wave hello, or hold it and drag. With a robot along, Drive takes its wheel and Treat tosses it a treat. Walk up the wall to the switch by the window and bump a lever to work the lamp or the fan.';
YS.climbGame = { fan, flip, ghost: () => ghost, pad, ups, sp, sdf, view, cam, keys, reset, flies, crew, caught: () => me.caught, match, me, pilot, rec, robots, robot, wheel, treat, get driven() { return driven; } };
}
