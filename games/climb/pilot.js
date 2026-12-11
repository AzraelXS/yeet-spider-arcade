// climb · pilot: a person playing. Keys, mouse (click to capture), touch (left thumb stick, right thumb looks), the
// on-screen buttons and a game controller, all turned into the driver's verbs (driver.js), the same ones a robot uses.
//   const pilot = YS.HumanPilot(driver, { canvas, reset, toggleSound, robot, wheel, treat, zoomRange, zoom(f) })   driver.pilot = pilot
//   pilot.drive(otherDriver)   the same hands on another spider's controls (taking the wheel of a robot), and back
// Holding a leap, looking up and down (mouse, right stick, right thumb) sets how far it goes, with the arc to show it.
// The game controller (Gamepad API): left stick walks (gently = sneak), right stick looks, A or RT leaps (hold to aim),
// X or RB glues a web, B or LB snips, LT sneaks, Y uppies, View resets, Menu mutes. Xbox pads report the 'standard'
// layout in Chrome and Firefox; a raw Linux xpad layout (triggers on axes 2 and 5) is handled too.
(function (YS) {
  const { clamp } = YS.math;

  YS.HumanPilot = function (d, o) {
    const canvas = o.canvas, $ = id => document.getElementById(id);
    const keys = new Set(), coarse = matchMedia('(pointer: coarse)').matches;
    let stickV = [0, 0];
    const P = { keys, coarse, pad: { move: [0, 0], sneak: false, held: {}, on: false } }, pad = P.pad;
    // whose controls these hands are on (d: this page's own spider, or a robot it has taken the wheel of)
    P.drive = d2 => { if (d2 === d) return; d.release(); d = d2; };
    P.driving = () => d;

    addEventListener('keydown', e => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      keys.add(e.code);
      if (e.code === 'Space') d.aimDown(); else if (e.code === 'KeyQ') d.ups.down(); else if (e.code === 'KeyE') d.glue(); else if (e.code === 'KeyX') d.cutLine(); else if (e.code === 'KeyR') o.reset(); else if (e.code === 'KeyM') o.toggleSound(); else if (e.code === 'KeyB' && o.robot) o.robot(); else if (e.code === 'KeyH' && o.home) o.home();
      else if (e.code === 'KeyG' && o.wheel) o.wheel(); else if (e.code === 'KeyT' && o.treat) o.treat(); else if (e.code === 'KeyV' && o.eyes) o.eyes(); else if (e.code === 'KeyN' && o.brain) o.brain();
      else if (e.code === 'KeyL') d.flip('light'); else if (e.code === 'KeyF') d.flip('fan');
    });
    addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'Space') d.aimUp(); else if (e.code === 'KeyQ') d.ups.up(); });
    addEventListener('blur', () => { keys.clear(); d.release(); });
    const locked = P.locked = () => document.pointerLockElement === canvas;
    // looking (radians: right, down). Holding a leap, up and down say how far it goes instead (up: further), from where
    // it has got to; it stops growing by itself once moved, and the eyes stay where they looked when it was pressed
    const look = (dx, dy) => { if (d.charge >= 0) { d.look(dx, 0); if (dy) d.pushPower(-dy * 1.5); } else d.look(dx, dy); };
    canvas.addEventListener('mousedown', e => { if (locked()) { if (e.button === 0) d.aimDown(); else if (e.button === 2) d.glue(); } });
    addEventListener('mouseup', e => { if (locked() && e.button === 0) d.aimUp(); });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    document.addEventListener('mousemove', e => { if (d.ups.held) d.ups.move(e.movementX * 0.006, e.movementY * 0.006); else if (locked()) look(e.movementX * 0.0026, e.movementY * 0.0026); });
    document.addEventListener('pointerlockchange', () => { if (!locked()) d.cancel(); });
    let stickId = null;
    YS.Pointers(canvas, {
      down(p) { if (!coarse || stickId !== null || p.x > canvas.clientWidth * 0.45) return false; stickId = p.id; return true; },
      drag(p, dx, dy) {
        if (p.id === stickId) { const x = (p.x - p.x0) / 55, y = (p.y - p.y0) / 55, l = Math.max(1, Math.hypot(x, y)); stickV = [x / l, -y / l]; } else if (!locked() && !d.ups.held) look(dx * 0.006, dy * 0.006);
      },
      up(p) { if (p.id === stickId) { stickId = null; stickV = [0, 0]; } },
      zoomRange: o.zoomRange, zoom: o.zoom,
      tap() { if (!coarse && !locked() && canvas.requestPointerLock) { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } },
    });
    const btn = (id, down, up) => { $(id).addEventListener('pointerdown', e => { e.preventDefault(); $(id).setPointerCapture(e.pointerId); down(); }); if (up) { $(id).addEventListener('pointerup', up); $(id).addEventListener('pointercancel', () => d.cancel()); } };
    btn('leap', () => d.aimDown(), () => d.aimUp());
    { // the Uppies button: tap for a gesture, hold and drag to move the legs yourself
      const b = $('uppies'); let last = null;
      b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); last = [e.clientX, e.clientY]; d.ups.down(); });
      b.addEventListener('pointermove', e => { if (!last) return; d.ups.move((e.clientX - last[0]) * 0.012, (e.clientY - last[1]) * 0.012); last = [e.clientX, e.clientY]; });
      for (const ev of ['pointerup', 'pointercancel']) b.addEventListener(ev, () => { if (last) d.ups.up(); last = null; });
    } btn('snd', () => o.toggleSound()); btn('glue', () => d.glue()); btn('cut', () => d.cutLine()); btn('reset', o.reset); if (o.robot && $('robot')) btn('robot', o.robot);
    if (o.home && $('home')) btn('home', o.home); if (o.wheel && $('wheel')) btn('wheel', o.wheel); if (o.treat && $('treat')) btn('treat', o.treat); if (o.eyes && $('eyes')) btn('eyes', o.eyes); if (o.brain && $('brainbtn')) btn('brainbtn', o.brain);

    const dead = (x, y, dz = 0.16) => { const l = Math.hypot(x, y); if (l < dz) return [0, 0]; const k = Math.min(1, (l - dz) / (1 - dz)) / l; return [x * k, y * k]; };
    function pollPad(dt) {
      const gp = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(p => p && p.connected);
      if (!gp) { pad.move = [0, 0]; pad.sneak = false; pad.on = false; return; }
      pad.on = true; pad.gp = gp;
      const std = gp.mapping === 'standard', ax = i => gp.axes[i] || 0, bt = i => !!(gp.buttons[i] && gp.buttons[i].pressed);
      const trig = (b, a) => std ? (gp.buttons[b] ? gp.buttons[b].value : 0) : (ax(a) + 1) / 2;
      const LT = trig(6, 2), RT = trig(7, 5), Ls = dead(ax(0), ax(1)), R = dead(ax(std ? 2 : 3), ax(std ? 3 : 4), 0.14);
      pad.move = [Ls[0], -Ls[1]];
      const lm = Math.hypot(Ls[0], Ls[1]);
      pad.sneak = LT > 0.35 || lm > 0 && lm < 0.55;
      const rl = Math.hypot(R[0], R[1]);   // look: faster the further it is pushed; holding Y it works the uppies instead
      if (bt(3) && rl > 0) d.ups.move(R[0] * (2 + 6 * rl) * dt, R[1] * (2 + 6 * rl) * dt); // (as quick as a mouse, pushed all the way)
      else if (rl > 0) look(R[0] * rl * 3.2 * dt, R[1] * rl * 2.4 * dt);
      const now = {
        leap: bt(0) || RT > 0.5, glue: bt(2) || bt(5), snip: bt(1) || bt(4),
        reset: bt(std ? 8 : 6), sound: bt(std ? 9 : 7), uppies: bt(3),
      };
      const press = k => now[k] && !pad.held[k], release = k => !now[k] && pad.held[k];
      if (press('leap')) d.aimDown(); if (release('leap')) d.aimUp();
      if (press('glue')) d.glue(); if (press('snip')) d.cutLine(); if (press('reset')) o.reset(); if (press('sound')) o.toggleSound();
      if (press('uppies')) d.ups.down(); if (release('uppies')) d.ups.up();
      pad.held = now;
    }
    // a little rumble, where the pad and browser support it
    P.rumble = (strong, weak, ms) => { const a = pad.gp && pad.gp.vibrationActuator; if (a && a.playEffect) a.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {}); };
    addEventListener('gamepadconnected', () => { YS.ui.toast('Controller ready', 1200); $('hint').textContent = 'Left stick walks (gently to sneak), right stick looks. Hold A or RT to aim (right stick up or down: further or shorter), let go to leap. X webs, B snips, LT sneaks. Tap Y for uppies, hold Y and use the right stick to wave.'; });
    addEventListener('gamepaddisconnected', () => YS.ui.toast('Controller gone', 1200));

    const key = (...ks) => ks.some(k => keys.has(k)) ? 1 : 0;
    P.poll = pollPad;
    P.axes = () => {
      const sneakKey = keys.has('ShiftLeft') || keys.has('ShiftRight'), stickL = Math.hypot(stickV[0], stickV[1]);
      return {
        x: clamp(key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft') + stickV[0] + pad.move[0], -1, 1),
        y: clamp(key('KeyW', 'ArrowUp') - key('KeyS', 'ArrowDown') + stickV[1] + pad.move[1], -1, 1),
        slow: sneakKey, sneak: sneakKey || pad.sneak || stickL > 0 && stickL < 0.55,
        crab: true, // it faces where you look as it walks: A / D (and the sticks) step sideways, S backs up
      };
    };
    return P;
  };
})(globalThis.YS = globalThis.YS || {});
