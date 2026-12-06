// Fly hunt (climb.html): walk on anything, leap, hang from a safety line, climb back, and hunt robot flies.
{
const { add, sub, mul, dot, cross, len, norm, lerp, clamp, damp, seg, ball, boxM, model } = YS.math, P = YS.palette;
const { rot, turn, flat } = YS.climbMath, T = YS.CLIMB, KIT = YS.KITCHEN, L = T.L;
const sdf = YS.Sdf(KIT.solids, 4.8 * T.SIZE, T.RIDE), sp = YS.Climber(sdf);
sp.place(KIT.start);
// the kitchen as drawn once at the start: everything but the lamp (it lights up) and what fan.js adds (it moves)
const still = KIT.solids.filter(s => !(s.o && s.o.lamp));
// the ceiling fan, its lamp and their wall switch (fan.js). The lamp draws flies while it is on; the air under the
// fan blows down on a falling spider
const fan = YS.Fan(sdf, KIT);
for (const l of KIT.lures) if (l.lamp) l.on = () => fan.light;
sp.wind = fan.wind;
const flies = YS.Flies(sdf, Math.random, KIT.lures, { busy: fan.busy, knock: fan.knock });
// playing together, when served by the home server (together.js). Each spider starts in its own spot along the
// counter (the server's number for the page picks it); one still waiting at the start when the others are found
// moves over to it
const startAt = n => add(KIT.start, [(n % 2 ? 1 : -1) * 1.5 * L * Math.ceil(n / 2), 0, 0]);
const crew = YS.ClimbTogether(sp, sdf, flies, n => { if (sp.state === 'stick' && !sp.line && len(sub(sp.p, startAt(0))) < L) sp.place(startAt(n)); }, fan);
let caught = 0, eatT = 0;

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
const view = { up: sp.up.slice(), h: [0, 0, 1], pitch: -0.3, dist: 5 * L, arm: 5 * L, t: sp.p.slice() };
const viewFwd = () => add(mul(view.h, Math.cos(view.pitch)), mul(view.up, Math.sin(view.pitch)));
const lookBy = (dx, dy) => { view.h = norm(rot(view.h, view.up, -dx)); view.pitch = clamp(view.pitch - dy, -1.35, 1.3); };
function moveCamera(dt) {
  const q = turn(view.up, sp.up, view.h, damp(7, dt));
  view.h = q(view.h); view.up = norm(q(view.up)); view.h = norm(flat(view.h, view.up));
  view.t = lerp(view.t, add(sp.p, mul(view.up, 0.7 * L)), damp(16, dt));
  const f = viewFwd(), want = add(view.t, mul(f, -view.dist)), room = Math.max(0.5 * L, sdf.march(view.t, want, 0.5 * L));
  view.arm = room < view.arm ? room : view.arm + (room - view.arm) * damp(4, dt); // in at once, out gently
  cam.up = view.up;
  cam.follow({ e: add(view.t, mul(f, -view.arm)), t: add(view.t, f) }, dt, Infinity);
  cam.update(g.resize(), dt);
}

// ---- uppies: jumping spiders raise their front legs and hold them out before they jump. The spider does it while
// aiming a leap (higher as the power builds) and reaches ahead in the first moments of the leap. Hold Q (the Uppies
// button, the pad's Y) to work them yourself: up and down raises them, side to side tips one up and the other down;
// a quick tap does a random gesture ----
const smooth01 = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const GESTURES = [ // u = seconds in; returns [left, right] lift
  { name: 'Uppies!', dur: 1.5, f: u => { const a = 0.2 + 0.8 * smooth01(u / 0.5); return [a, a]; } },
  { name: 'Hi there!', dur: 2, f: u => { const s = Math.sin(u * 8); return [0.25 + 0.65 * s, 0.25 - 0.65 * s]; } },
  { name: 'Woo!', dur: 1.7, f: u => { const a = 0.4 + 0.55 * Math.sin(u * 11); return [a, a]; } },
  { name: 'Wiggle wiggle', dur: 1.4, f: u => [0.3 + 0.18 * Math.sin(u * 34), 0.3 + 0.18 * Math.sin(u * 34 + 2)] },
  { name: 'That way!', dur: 1.7, side: true, f: u => [-0.85, 0.85 + 0.1 * Math.sin(u * 20)] },
  { name: 'Ta-da!', dur: 1.6, f: u => { const a = u < 0.35 ? -0.3 : 1; return [a, a]; } },
];
const ups = {
  held: false, heldT: 0, moved: 0, l: 0.2, r: 0.2, reach: false, gest: null, t: 0,
  down() { if (this.held) return; this.held = true; this.heldT = 0; this.moved = 0; this.gest = null; this.l = this.r = 0.2; },
  up() {
    if (!this.held) return; this.held = false;
    if (this.heldT < 0.25 && this.moved < 0.08) this.play();
  },
  move(dx, dy) { // screen pixels-ish: up raises both, sideways tips them
    this.moved += Math.abs(dx) + Math.abs(dy);
    const lean = dx * 0.6;
    this.l = clamp(this.l - dy - lean, -1, 1); this.r = clamp(this.r - dy + lean, -1, 1);
  },
  play(i = Math.floor(Math.random() * GESTURES.length)) {
    const G = GESTURES[i];
    this.gest = { G, u: 0, flip: G.side && Math.random() < 0.5 };
    YS.ui.toast(G.name, 900);
  },
  // what the front legs should do this frame
  tick(dt) {
    this.t += dt;
    if (this.held) this.heldT += dt;
    if (sp.state === 'stick' || sp.hanging() || sp.airT > 0.45) this.reach = false;
    let w = 0, l = sp.uppies.l, r = sp.uppies.r;
    if (this.held) { w = 1; l = this.l; r = this.r; this.gest = null; }
    else if (charge >= 0) { // getting ready to jump: up they go, higher with power, trembling at full
      const p = power(), a = 0.05 + 0.75 * p + (p >= 1 ? 0.06 * Math.sin(this.t * 40) : 0);
      w = smooth01(charge / 0.2); l = r = a; this.gest = null;
    } else if (this.reach) { w = 1; l = r = -0.9; } // reaching ahead to grab the landing
    else if (this.gest) {
      const g2 = this.gest, D = g2.G.dur; g2.u += dt;
      [l, r] = g2.G.f(g2.u); if (g2.flip) [l, r] = [r, l];
      w = Math.min(smooth01(g2.u / 0.2), smooth01((D - g2.u) / 0.3));
      if (g2.u >= D) this.gest = null;
    }
    sp.uppiesWant = { w, l, r };
  },
};

// ---- input: keys, mouse (click to capture), touch (left thumb stick, right thumb look) ----
const keys = new Set(), coarse = matchMedia('(pointer: coarse)').matches;
let stickV = [0, 0], charge = -1;
const aimDown = () => { if (sp.hanging()) { sp.cut(); sp.leap(sp.v); YS.ui.toast('Let go!', 700); return; } if (sp.state === 'stick') charge = 0; };
const aimUp = () => { if (charge >= 0 && sp.state === 'stick') { sp.leap(sp.leapV(viewFwd(), power())); hideHint(); ups.reach = true; } charge = -1; };
const power = () => Math.min(1, charge / T.CHARGE);
const hideHint = () => $('hint').classList.add('gone');
const glue = () => {
  const r = sp.glue();
  if (r) YS.ui.toast({ anchor: 'Safety line on', strand: 'Web strand placed', clamp: 'Line caught' }[r], 800);
};
// the wall switch: leap onto a lever, or L / F
const flipped = kind => { sfx.click(); YS.ui.toast(kind === 'light' ? (fan.light ? 'Light on' : 'Light off') : (fan.spin ? 'Fan on!' : 'Fan off'), 900); };
const flip = kind => { fan.flip(kind); flipped(kind); };
const cutLine = () => { const r = sp.snip(); if (r) YS.ui.toast(r === 'line' ? 'Line snipped' : 'Web strand snipped', 700); };
// playing together, a reset only takes back this spider's strands and leaves the shared flies be
const reset = () => { sp.place(startAt(crew.slot())); sp.clearWebs(); if (crew.alone()) for (const fl of flies.list) flies.spawn(fl, sp.p); view.up = sp.up.slice(); view.h = [0, 0, 1]; view.pitch = -0.3; view.t = sp.p.slice(); charge = -1; };
addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Space') aimDown(); else if (e.code === 'KeyQ') ups.down(); else if (e.code === 'KeyE') glue(); else if (e.code === 'KeyX') cutLine(); else if (e.code === 'KeyR') reset(); else if (e.code === 'KeyM') toggleSound();
  else if (e.code === 'KeyL') flip('light'); else if (e.code === 'KeyF') flip('fan');
});
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'Space') aimUp(); else if (e.code === 'KeyQ') ups.up(); });
addEventListener('blur', () => { keys.clear(); charge = -1; ups.held = false; });
const locked = () => document.pointerLockElement === canvas;
canvas.addEventListener('mousedown', e => { if (locked()) { if (e.button === 0) aimDown(); else if (e.button === 2) glue(); } });
addEventListener('mouseup', e => { if (locked() && e.button === 0) aimUp(); });
canvas.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('mousemove', e => { if (ups.held) ups.move(e.movementX * 0.006, e.movementY * 0.006); else if (locked()) lookBy(e.movementX * 0.0026, e.movementY * 0.0026); });
document.addEventListener('pointerlockchange', () => { if (!locked()) charge = -1; });
let stickId = null;
YS.Pointers(canvas, {
  down(p) { if (!coarse || stickId !== null || p.x > canvas.clientWidth * 0.45) return false; stickId = p.id; return true; },
  drag(p, dx, dy) {
    if (p.id === stickId) { const x = (p.x - p.x0) / 55, y = (p.y - p.y0) / 55, l = Math.max(1, Math.hypot(x, y)); stickV = [x / l, -y / l]; } else if (!locked() && !ups.held) lookBy(dx * 0.006, dy * 0.006);
  },
  up(p) { if (p.id === stickId) { stickId = null; stickV = [0, 0]; } },
  zoomRange: ZOOM, zoom(f) { return view.dist = clamp(view.dist * f, ZOOM[0], ZOOM[1]); },
  tap() { if (!coarse && !locked() && canvas.requestPointerLock) { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } },
});
const btn = (id, down, up) => { $(id).addEventListener('pointerdown', e => { e.preventDefault(); $(id).setPointerCapture(e.pointerId); down(); }); if (up) { $(id).addEventListener('pointerup', up); $(id).addEventListener('pointercancel', () => { charge = -1; }); } };
btn('leap', aimDown, aimUp);
{ // the Uppies button: tap for a gesture, hold and drag to move the legs yourself
  const b = $('uppies'); let last = null;
  b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); last = [e.clientX, e.clientY]; ups.down(); });
  b.addEventListener('pointermove', e => { if (!last) return; ups.move((e.clientX - last[0]) * 0.012, (e.clientY - last[1]) * 0.012); last = [e.clientX, e.clientY]; });
  for (const ev of ['pointerup', 'pointercancel']) b.addEventListener(ev, () => { if (last) ups.up(); last = null; });
} btn('snd', () => toggleSound()); btn('glue', glue); btn('cut', cutLine); btn('reset', reset);

// ---- game controller (Gamepad API): left stick walks (gently = sneak), right stick looks, A or RT leaps (hold to aim),
// X or RB glues a web, B or LB snips, LT sneaks, View resets, Menu mutes. Xbox pads report the 'standard' layout in
// Chrome and Firefox; a raw Linux xpad layout (triggers on axes 2 and 5) is handled too.
const pad = { move: [0, 0], sneak: false, held: {}, on: false };
const dead = (x, y, d = 0.16) => { const l = Math.hypot(x, y); if (l < d) return [0, 0]; const k = Math.min(1, (l - d) / (1 - d)) / l; return [x * k, y * k]; };
function pollPad(dt) {
  const gp = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(p => p && p.connected);
  if (!gp) { pad.move = [0, 0]; pad.sneak = false; pad.on = false; return; }
  pad.on = true; pad.gp = gp;
  const std = gp.mapping === 'standard', ax = i => gp.axes[i] || 0, bt = i => !!(gp.buttons[i] && gp.buttons[i].pressed);
  const trig = (b, a) => std ? (gp.buttons[b] ? gp.buttons[b].value : 0) : (ax(a) + 1) / 2;
  const LT = trig(6, 2), RT = trig(7, 5), L = dead(ax(0), ax(1)), R = dead(ax(std ? 2 : 3), ax(std ? 3 : 4), 0.14);
  pad.move = [L[0], -L[1]];
  const lm = Math.hypot(L[0], L[1]);
  pad.sneak = LT > 0.35 || lm > 0 && lm < 0.55;
  const rl = Math.hypot(R[0], R[1]);   // look: faster the further it is pushed; holding Y it works the uppies instead
  if (bt(3) && rl > 0) ups.move(R[0] * 3 * dt, R[1] * 3 * dt);
  else if (rl > 0) lookBy(R[0] * rl * 3.2 * dt, R[1] * rl * 2.4 * dt);
  const now = {
    leap: bt(0) || RT > 0.5, glue: bt(2) || bt(5), snip: bt(1) || bt(4),
    reset: bt(std ? 8 : 6), sound: bt(std ? 9 : 7), uppies: bt(3),
  };
  const press = k => now[k] && !pad.held[k], release = k => !now[k] && pad.held[k];
  if (press('leap')) aimDown(); if (release('leap')) aimUp();
  if (press('glue')) glue(); if (press('snip')) cutLine(); if (press('reset')) reset(); if (press('sound')) toggleSound();
  if (press('uppies')) ups.down(); if (release('uppies')) ups.up();
  pad.held = now;
}
// a little rumble, where the pad and browser support it
const rumble = (strong, weak, ms) => { const a = pad.gp && pad.gp.vibrationActuator; if (a && a.playEffect) a.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {}); };
addEventListener('gamepadconnected', () => { YS.ui.toast('Controller ready', 1200); $('hint').textContent = 'Left stick walks (gently to sneak), right stick looks. Hold A or RT to aim, let go to leap. X webs, B snips, LT sneaks. Tap Y for uppies, hold Y and use the right stick to wave.'; });
addEventListener('gamepaddisconnected', () => YS.ui.toast('Controller gone', 1200));

const key = (...ks) => ks.some(k => keys.has(k)) ? 1 : 0;
function input() {
  const ax = clamp(key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft') + stickV[0] + pad.move[0], -1, 1), ay = clamp(key('KeyW', 'ArrowUp') - key('KeyS', 'ArrowDown') + stickV[1] + pad.move[1], -1, 1);
  const h = turn(view.up, sp.n, view.h)(view.h), right = cross(h, sp.n);   // "ahead" carried onto the surface underfoot
  let move = add(mul(h, ay), mul(right, ax)); const l = len(move); if (l > 1) move = mul(move, 1 / l);
  const sneakKey = keys.has('ShiftLeft') || keys.has('ShiftRight'), stickL = Math.hypot(stickV[0], stickV[1]);
  return { move: charge >= 0 || sneakKey ? mul(move, 0.3) : move, sneak: sneakKey || pad.sneak || stickL > 0 && stickL < 0.55, reel: ay, swing: mul(cross(view.h, view.up), ax) };
}

function hud() {
  const hang = sp.hanging(), li = sp.line, u = sp.up[1];
  YS.ui.text('status', hang ? 'Hanging: forward climbs, back lets line out, sides swing' : sp.state === 'air' ? (li ? 'Leaping, line out' : 'Leaping, no line!') : sp.full ? 'Line is at full length'
    : charge >= 0 ? (onTarget ? 'On target!' : 'Aiming') : eatT > 0 ? 'Crunch crunch' : crew.riding() ? `Riding on ${crew.riding()}`
    : fan.riding && fan.w > 0.3 ? (fan.pull(sp.p) > 0.6 * YS.FAN.GRIP ? 'Hold on tight!' : 'Riding the fan!') : sneaking ? 'Sneaking' : u > 0.7 ? 'On the level' : u < -0.7 ? 'Upside down' : 'On the wall');
  YS.ui.text('line', li ? `${sp.lineLen().toFixed(0)} / ${T.LINE} cm` : 'none');
  YS.ui.text('flies', String(caught));
  $('leap').firstChild.textContent = hang ? 'Let go' : 'Leap';
  $('cut').disabled = !li && !sp.nearStrand();
  $('freed').hidden = !locked();
  const others = crew.crew();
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
let world_t = 0, onTarget = false, sneaking = false, ghost = 1;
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
  const el = $('ptr'), W = canvas.clientWidth, H = canvas.clientHeight, live = flies.alive();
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
  if (charge >= 0) { charge += dt; if (sp.state !== 'stick') charge = -1; }
  if (charge >= 0) sp.face(viewFwd(), 8, dt);
  pollPad(dt);
  ups.tick(dt);
  const inp = input(); sneaking = inp.sneak && sp.state === 'stick';
  // the fan: standing on it, the spider goes round with it, until it pulls harder than the feet can grip. Its blades
  // cut the silk they sweep through (this spider's strands here; the others' on their own pages)
  const wasRiding = fan.riding, onFan = fan.under(sp);
  for (const s of fan.update(dt)) sp.unweb(s);
  fan.riding = onFan;
  if (onFan) {
    sp.carry(fan.F0, fan.F1);
    if (fan.pull(sp.p) > YS.FAN.GRIP) { sp.cut(); sp.leap(fan.fling(sp.p, sp.n)); fan.riding = false; YS.ui.toast('Wheeee!', 1000); rumble(0.6, 0.6, 250); }
    else if (!wasRiding && fan.w > 0.3) YS.ui.toast('Riding the fan!', 900);
  }
  if (sp.line && fan.cutting()) {
    const q = [...sp.line.pts, sp.p];
    if (fan.riding || q.some((a, i) => i && fan.crosses(q[i - 1], a))) { sp.cut(); YS.ui.toast('The fan cut your line!', 1100); rumble(0.3, 0.3, 120); }
  }
  const wasAir = sp.state === 'air';
  crew.tick(dt, { sneak: sneaking, squint: charge >= 0 || sneaking, eatT, caught }); // the others, and riding on them
  sp.step(dt, inp);
  { const k = wasAir && sp.state === 'stick' ? fan.press(sp.contact()) : fan.nudge(sp, dt); if (k) flipped(k); } // landed on the switch, or walked into a lever
  for (const e of crew.hunt(dt, { p: sp.p, speed: sp.state === 'stick' ? len(sp.v) : 0, air: sp.state === 'air', sneak: sneaking, mouth: sp.mouth() }, world_t)) {
    caught += e.fly.gold ? 3 : 1; eatT = 0.9; YS.store.best('ys-climb-best', caught); sfx.crunch(); rumble(e.fly.gold ? 0.8 : 0.4, 0.6, 160);
    YS.ui.toast(e.fly.gold ? 'Golden fly! +3' : ['Crunch!', 'Got one!', 'Yum, robot fly', 'Snack time'][caught % 4], 900);
  }
  eatT = Math.max(0, eatT - dt); world_t += dt;
  if (sp.caught) { sp.caught = false; YS.ui.toast('The line caught you', 1000); rumble(0.5, 0.2, 150); }
  if (sp.hit > 140) { cam.shake(0.25, 0.6 * L); rumble(0.7, 0.3, 200); YS.ui.toast('Thud', 700); }
  sp.hit = 0;
  moveCamera(dt);
  const parts = lit(YS.spiderParts(g, sp.rig, sp.pose(), { squint: charge >= 0 || sneaking ? 0.4 : 0, fang: eatT > 0 ? 0.5 + 0.5 * Math.sin(eatT * 30) : 0 }), sp);
  g.begin(cam);
  g.drawAll(scenery);
  g.drawAll(fan.shapes().flatMap(shape));
  for (const s of sdf.strands) silk(s.a, s.b, s.r, 0.5, s.web);
  lineOf(sp);
  // the others playing (together.js): dressed in their own outfits, trailing their own silk
  const crewSp = crew.others();
  for (const o of crewSp) {
    g.drawAll(lit(YS.spiderParts(g, o.c.rig, o.c.pose(), { look: o.look, squint: o.squint ? 0.4 : 0, fang: o.eat > 0 ? 0.5 + 0.5 * Math.sin(o.eat * 30) : 0 }), o.c));
    lineOf(o.c, o.look.web);
  }
  g.drawAll(flies.parts(g, world_t));
  g.blended(() => {
    if (fan.light) disc([KIT.fan.hub[0], 75, KIT.fan.hub[2]], [0, 1, 0], 32, [1, 0.86, 0.55], 0.13); // the lamp's pool of light on the table
    shadows(sp); for (const o of crewSp) shadows(o.c);
  });
  if (charge >= 0) {
    const a = sp.predict(sp.p, sp.leapV(viewFwd(), power()));
    onTarget = flies.alive().some(fl => a.pts.some(p => len(sub(p, fl.p)) < YS.FLIES.CATCH));
    const c = onTarget ? [0.3, 1, 0.4] : a.kind === 'land' ? P.orange : a.kind === 'catch' ? P.eye : [1, 0.3, 0.3];
    a.pts.forEach((p, i) => { if (i % 4 === 3) g.draw(g.M.ico0, ball(p, 0.08 * L), c, { e: 1 }); });
    if (a.kind === 'land') { const s = sdf.onSurface(a.end); g.blended(() => disc(s.p, s.n, 0.7 * L, c, 0.55)); } else g.draw(g.M.ico0, ball(a.end, 0.25 * L), c, { e: 1 });
  } else onTarget = false;
  // the spider fades as the camera closes in (and while aiming), so it never hides where you're going
  const near = len(sub(cam.eye, sp.p)), want = Math.min(clamp((near - FADE_NEAR) / (FADE_FAR - FADE_NEAR), FADE_MIN, 1), charge >= 0 ? FADE_AIM : 1);
  ghost += (want - ghost) * damp(10, dt);
  drawSpider(parts, ghost);
  pointer();
  crew.label(cam, canvas.clientWidth, canvas.clientHeight);
  sfx.buzz(flies, cam); sfx.whirr(fan, cam);
  hud();
});
if (coarse) $('hint').textContent = 'Hunt the robot flies! Left thumb walks (push gently to sneak), right thumb looks. Hold Leap to aim. Web glues a safety line. Tap Uppies to wave hello, or hold it and drag. Walk up the wall to the switch by the window and bump a lever to work the lamp or the fan.';
YS.climbGame = { fan, flip, ghost: () => ghost, pad, ups, sp, sdf, view, cam, keys, reset, flies, crew, caught: () => caught };
}
