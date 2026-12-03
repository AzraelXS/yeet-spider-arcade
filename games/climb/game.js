// Climb: a test bench for the climbing game. Walk on anything, leap, hang from a safety line, climb back.
{
const { add, sub, mul, dot, cross, len, norm, lerp, clamp, damp, seg, ball, boxM, model } = YS.math, P = YS.palette;
const { rot, turn, flat } = YS.climbMath, T = YS.CLIMB, KIT = YS.KITCHEN;
const sdf = YS.Sdf(KIT.solids, 4.8 * T.SIZE), sp = YS.Climber(sdf);
sp.place(KIT.start);

const canvas = document.getElementById('c'), $ = id => document.getElementById(id);
const g = YS.Gfx(canvas, { fog: [0.16, 0.2, 0.24], fogK: 0.006 });
if (!g) { $('status').textContent = 'WebGL is not available in this browser.'; throw 0; }

const scenery = [
  ...KIT.solids.map(s => s.type === 'box' ? [g.M.box, boxM(s), s.col, { spec: 0.2, ...s.o }]
    : s.type === 'cyl' ? [g.M.ring, model([s.r, 0, 0], [0, s.h, 0], [0, 0, s.r], add(s.c, [0, s.h / 2, 0])), s.col, { spec: 0.4, ...s.o }]
      : [g.M.ico1, ball(s.c, s.r), s.col, { spec: 0.4, ...s.o }]),
  ...KIT.lines.map(l => [g.M.box, boxM(l), l.col, l.o]),
];

// ---- camera: rolls with the spider. h = where the view is headed, kept perpendicular to up as both turn over edges ----
const cam = YS.Camera({ fov: 60, near: 0.1, far: 200 });
const view = { up: sp.up.slice(), h: [0, 0, 1], pitch: -0.3, dist: 5, arm: 5, t: sp.p.slice() };
const viewFwd = () => add(mul(view.h, Math.cos(view.pitch)), mul(view.up, Math.sin(view.pitch)));
const lookBy = (dx, dy) => { view.h = norm(rot(view.h, view.up, -dx)); view.pitch = clamp(view.pitch - dy, -1.35, 1.3); };
function moveCamera(dt) {
  const q = turn(view.up, sp.up, view.h, damp(7, dt));
  view.h = q(view.h); view.up = norm(q(view.up)); view.h = norm(flat(view.h, view.up));
  view.t = lerp(view.t, add(sp.p, mul(view.up, 0.7)), damp(16, dt));
  const f = viewFwd(), want = add(view.t, mul(f, -view.dist)), room = Math.max(0.4, sdf.march(view.t, want, 0.3));
  view.arm = room < view.arm ? room : view.arm + (room - view.arm) * damp(4, dt); // in at once, out gently
  cam.up = view.up;
  cam.follow({ e: add(view.t, mul(f, -view.arm)), t: add(view.t, f) }, dt, Infinity);
  cam.update(g.resize(), dt);
}

// ---- input: keys, mouse (click to capture), touch (left thumb stick, right thumb look) ----
const keys = new Set(), coarse = matchMedia('(pointer: coarse)').matches;
let stickV = [0, 0], charge = -1;
const aimDown = () => { if (sp.hanging()) { sp.cut(); sp.leap(sp.v); YS.ui.toast('Let go!', 700); return; } if (sp.state === 'stick') charge = 0; };
const aimUp = () => { if (charge >= 0 && sp.state === 'stick') { sp.leap(sp.leapV(viewFwd(), power())); hideHint(); } charge = -1; };
const power = () => Math.min(1, charge / T.CHARGE);
const hideHint = () => $('hint').classList.add('gone');
const glue = () => {
  const r = sp.glue();
  if (r) YS.ui.toast({ anchor: 'Safety line on', strand: 'Web strand placed', clamp: 'Line caught' }[r], 800);
};
const cutLine = () => { const r = sp.snip(); if (r) YS.ui.toast(r === 'line' ? 'Line snipped' : 'Web strand snipped', 700); };
const reset = () => { sp.place(KIT.start); sdf.strands.length = 0; view.up = sp.up.slice(); view.h = [0, 0, 1]; view.pitch = -0.3; view.t = sp.p.slice(); charge = -1; };
addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Space') aimDown(); else if (e.code === 'KeyE') glue(); else if (e.code === 'KeyX') cutLine(); else if (e.code === 'KeyR') reset();
});
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'Space') aimUp(); });
addEventListener('blur', () => { keys.clear(); charge = -1; });
const locked = () => document.pointerLockElement === canvas;
canvas.addEventListener('mousedown', e => { if (locked()) { if (e.button === 0) aimDown(); else if (e.button === 2) glue(); } });
addEventListener('mouseup', e => { if (locked() && e.button === 0) aimUp(); });
canvas.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('mousemove', e => { if (locked()) lookBy(e.movementX * 0.0026, e.movementY * 0.0026); });
document.addEventListener('pointerlockchange', () => { if (!locked()) charge = -1; });
let stickId = null;
YS.Pointers(canvas, {
  down(p) { if (!coarse || stickId !== null || p.x > canvas.clientWidth * 0.45) return false; stickId = p.id; return true; },
  drag(p, dx, dy) {
    if (p.id === stickId) { const x = (p.x - p.x0) / 55, y = (p.y - p.y0) / 55, l = Math.max(1, Math.hypot(x, y)); stickV = [x / l, -y / l]; } else if (!locked()) lookBy(dx * 0.006, dy * 0.006);
  },
  up(p) { if (p.id === stickId) { stickId = null; stickV = [0, 0]; } },
  zoom(f) { view.dist = clamp(view.dist * f, 2.5, 14); },
  tap() { if (!coarse && !locked() && canvas.requestPointerLock) { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } },
});
const btn = (id, down, up) => { $(id).addEventListener('pointerdown', e => { e.preventDefault(); $(id).setPointerCapture(e.pointerId); down(); }); if (up) { $(id).addEventListener('pointerup', up); $(id).addEventListener('pointercancel', () => { charge = -1; }); } };
btn('leap', aimDown, aimUp); btn('glue', glue); btn('cut', cutLine); btn('reset', reset);

const key = (...ks) => ks.some(k => keys.has(k)) ? 1 : 0;
function input() {
  const ax = clamp(key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft') + stickV[0], -1, 1), ay = clamp(key('KeyW', 'ArrowUp') - key('KeyS', 'ArrowDown') + stickV[1], -1, 1);
  const h = turn(view.up, sp.n, view.h)(view.h), right = cross(h, sp.n);   // "ahead" carried onto the surface underfoot
  let move = add(mul(h, ay), mul(right, ax)); const l = len(move); if (l > 1) move = mul(move, 1 / l);
  return { move: charge >= 0 ? mul(move, 0.3) : move, reel: ay, swing: mul(cross(view.h, view.up), ax) };
}

function hud() {
  const hang = sp.hanging(), li = sp.line, u = sp.up[1];
  YS.ui.text('status', hang ? 'Hanging: forward climbs, back lets line out, sides swing' : sp.state === 'air' ? (li ? 'Leaping, line out' : 'Leaping, no line!') : sp.full ? 'Line is at full length'
    : charge >= 0 ? 'Aiming' : u > 0.7 ? 'On the level' : u < -0.7 ? 'Upside down' : 'On the wall');
  YS.ui.text('line', li ? `${sp.lineLen().toFixed(0)} / ${T.LINE}` : 'none');
  $('leap').firstChild.textContent = hang ? 'Let go' : 'Leap';
  $('cut').disabled = !li && !sp.nearStrand();
  $('freed').hidden = !locked();
}

// ---- drawing helpers ----
function disc(p, n, r, c, alpha, e = 1) {
  const x = norm(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)), z = cross(x, n);
  g.draw(g.M.ring, model(mul(x, r), mul(n, 0.01), mul(z, r), add(p, mul(n, 0.03))), c, { alpha, e });
}
function shadows() { // the engine's shadows only know the floor; these sit on whatever the spider is on
  const dark = [0.02, 0.03, 0.05], s = sdf.onSurface(sp.p), h = len(sub(sp.p, s.p)), Z = T.SIZE;
  const flatness = r => { const x = norm(cross(Math.abs(s.n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], s.n)), z = cross(x, s.n); let m = 0; for (const [a, b] of [[r, 0], [-r, 0], [0, r], [0, -r]]) m = Math.max(m, Math.abs(sdf.exact(add(s.p, add(mul(x, a), mul(z, b)))).d)); return m; };
  if (h < 5) { const a = 0.34 * (1 - h / 5) * clamp(1 - flatness(0.8 * Z) / (0.3 * Z), 0, 1); if (a > 0.02) disc(s.p, s.n, 0.95 * Z, dark, a, 0); }
  if (sp.state === 'stick') for (const ft of sp.feet) if (ft.t >= 1) disc(sub(ft.p, mul(ft.n, 0.08 * Z)), ft.n, 0.2 * Z, dark, 0.3, 0);
}
const web = [0.85, 0.95, 1];

YS.loop(dt => {
  if (charge >= 0) { charge += dt; if (sp.state !== 'stick') charge = -1; }
  if (charge >= 0) sp.face(viewFwd(), 8, dt);
  sp.step(dt, input());
  if (sp.caught) { sp.caught = false; YS.ui.toast('The line caught you', 1000); }
  if (sp.hit > 20) { cam.shake(0.25, 0.6); YS.ui.toast('Thud', 700); }
  sp.hit = 0;
  moveCamera(dt);
  const parts = YS.spiderParts(g, sp.rig, sp.pose(), { squint: charge >= 0 ? 0.4 : 0 });
  const under = clamp(-sp.up[1], 0, 1) * 0.35; // the light comes from above: keep an upside-down spider readable
  if (under > 0.02) for (const it of parts) it[3] = { ...it[3], e: Math.max((it[3] && it[3].e) || 0, under) };
  g.begin(cam);
  g.drawAll(scenery);
  for (const s of sdf.strands) g.draw(g.M.hex, seg(s.a, s.b, s.r), web, { e: 0.5 });
  if (sp.line) {
    const F = sp.drawFrame(), tip = sp.hanging() ? add(F.o, mul(F.z, 1.1 * T.SIZE)) : add(F.o, mul(F.z, -1.6 * T.SIZE)), q = [...sp.line.pts, tip];
    for (let i = 1; i < q.length; i++) g.draw(g.M.hex, seg(q[i - 1], q[i], 0.03), web, { e: 0.6 });
    g.draw(g.M.ico0, ball(q[0], 0.14), web, { e: 0.6 });
  }
  g.blended(shadows);
  if (view.arm > 0.8) g.drawAll(parts);
  if (charge >= 0) {
    const a = sp.predict(sp.p, sp.leapV(viewFwd(), power())), c = a.kind === 'land' ? P.orange : a.kind === 'catch' ? P.eye : [1, 0.3, 0.3];
    a.pts.forEach((p, i) => { if (i % 4 === 3) g.draw(g.M.ico0, ball(p, 0.08), c, { e: 1 }); });
    if (a.kind === 'land') { const s = sdf.onSurface(a.end); g.blended(() => disc(s.p, s.n, 0.7, c, 0.55)); } else g.draw(g.M.ico0, ball(a.end, 0.25), c, { e: 1 });
  }
  hud();
});
if (coarse) $('hint').textContent = 'Left thumb walks, right thumb looks. Hold Leap to aim. Web glues a safety line.';
YS.climbGame = { sp, sdf, view, cam, keys, reset };
}
