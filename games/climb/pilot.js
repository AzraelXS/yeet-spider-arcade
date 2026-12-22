// climb · pilot: a person playing. Keys, mouse (click to capture), touch (two thumb sticks: walk and look), the
// on-screen buttons and a game controller, all turned into the driver's verbs (driver.js), the same ones a robot uses.
//   const pilot = YS.HumanPilot(driver, { canvas, reset, toggleSound, robot, wheel, treat, zoomRange, zoom(f) })   driver.pilot = pilot
//   pilot.drive(otherDriver)   the same hands on another spider's controls (taking the wheel of a robot), and back
// Holding a leap, looking up and down (mouse, right stick) sets how far it goes, with the arc to show it.
// What the player last used (P.mode: 'keys', 'pad' or 'touch', also on <body data-input>) picks the hint and the
// little labels on the buttons: keyboard keys, or the controller's own buttons (Xbox letters in their colours).
// Touch: two sticks that sit where a thumb comes down (a ring and a knob, resting faint where they'd be): the left
// half walks, the right half looks (pushed further, it turns faster). Leap is a stick too: hold it and push sideways to
// turn the aim, up for a far leap, down for a short one (once pushed, it stops building by itself); let go to leap.
// The game controller (Gamepad API): left stick walks (gently = sneak), right stick looks, A or RT leaps (hold to aim),
// X or RB glues a web, B or LB snips, LT shows the spider's eyes (Eyes), Y uppies, View resets, Menu mutes. Xbox pads report the 'standard'
// layout in Chrome and Firefox; a raw Linux xpad layout (triggers on axes 2 and 5, the D-pad on 6 and 7) is handled too.
// The spider's remote: the room's switches from anywhere, no walk to the wall (a robot's brain flips them that way
// too: its outputs just say flip). Keys L, F, O; the D-pad up, right, down; on screen, the Remote button opens a
// little tray of Lamp, Fan and Hob (o.switches() says which are on). So a spider alone can hang off a fan blade on
// its safety line and start the fan itself: the carnival ride (match.js).
(function (YS) {
  const { clamp } = YS.math;

  YS.HumanPilot = function (d, o) {
    const canvas = o.canvas, $ = id => document.getElementById(id);
    const keys = new Set(), coarse = matchMedia('(pointer: coarse)').matches;
    let stickV = [0, 0];
    const P = { keys, coarse, pad: { move: [0, 0], sneak: false, held: {}, on: false } }, pad = P.pad;
    // ---- what the player is using: keyboard and mouse, a controller, or touch ----
    const PAD = { leap: ['a', 'A'], uppies: ['y', 'Y'], glue: ['x', 'X'], cut: ['b', 'B'], reset: ['sys', '\u29C9'], snd: ['sys', '\u2630'], eyes: ['sys', 'LT'], rlight: ['dpad', '\u2191'], rfan: ['dpad', '\u2192'], rhob: ['dpad', '\u2193'] };
    const HINT = {
      keys: $('hint').textContent,
      pad: 'Left stick walks (gently to sneak), right stick looks. Tap A or RT for a big leap, or hold it to aim (right stick up or down: further or shorter), let go to leap. X webs, B snips, LT shows what the spider\u2019s eyes see. Tap Y for uppies, hold Y and use the right stick to wave. The D-pad is your spider remote: up for the lamp, right for the fan, down for the hob. Hang off a fan blade on a safety line, then press right for a carnival ride!',
      touch: 'Hunt the robot flies! Left thumb walks (push gently to sneak), right thumb looks. Tap Leap for a big leap, or hold it to aim: push your thumb sideways to turn, up to leap far, down to leap short, then let go. Web glues a safety line. Tap Uppies to wave hello, or hold it and drag. With a robot along, Drive takes its wheel, Treat tosses it a treat and Home sends it home. Eyes shows what a spider\u2019s eyes see. Remote works the lamp, the fan and the hob from anywhere: hang off a fan blade on a safety line, then switch the fan on for a carnival ride! Fell a long way? Reset takes you back up.',
    };
    for (const k of document.querySelectorAll('button kbd')) k.dataset.key = k.textContent;
    P.mode = null;
    P.use = m => {
      if (m === P.mode) return; P.mode = m; document.body.dataset.input = m; $('hint').textContent = HINT[m];
      for (const k of document.querySelectorAll('button kbd')) {
        const g = m === 'pad' && PAD[k.parentElement.id];
        k.className = g ? 'pad ' + g[0] : ''; k.textContent = g ? g[1] : k.dataset.key; k.hidden = m === 'pad' && !g;
      }
    };
    // a button's name for the player in a message: '(R)', '(View)', or nothing on a touch screen (it's on the button)
    P.say = id => P.mode === 'touch' ? '' : P.mode === 'pad' ? (PAD[id] ? ` (${{ reset: 'View', snd: 'Menu' }[id] || PAD[id][1]})` : '') : ` (${(document.querySelector('#' + id + ' kbd') || {}).dataset?.key || ''})`.replace(' ()', '');
    P.use(coarse ? 'touch' : 'keys');
    // whose controls these hands are on (d: this page's own spider, or a robot it has taken the wheel of)
    P.drive = d2 => { if (d2 === d) return; d.release(); d = d2; };
    P.driving = () => d;

    // a leap press: hold to aim, let go to leap. A quick tap (let go within LEAP_TAP seconds, its power not pushed up
    // or down) leaps as far as it can, from every control: Space, the mouse, the pad, the touch Leap button
    const LEAP_TAP = 0.25; let leapT = 0, leapPushed = 0;
    const leapDown = () => { leapT = performance.now(); leapPushed = 0; d.aimDown(); };
    const leapUp = () => { if (d.charge >= 0 && leapPushed < 0.1 && performance.now() - leapT < LEAP_TAP * 1000) d.pushPower(1 - d.power()); d.aimUp(); };
    addEventListener('keydown', e => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      keys.add(e.code); P.use('keys');
      if (e.code === 'Space') leapDown(); else if (e.code === 'KeyQ') d.ups.down(); else if (e.code === 'KeyE') d.glue(); else if (e.code === 'KeyX') d.cutLine(); else if (e.code === 'KeyR') o.reset(); else if (e.code === 'KeyM') o.toggleSound(); else if (e.code === 'KeyB' && o.robot) o.robot(); else if (e.code === 'KeyH' && o.home) o.home();
      else if (e.code === 'KeyG' && o.wheel) o.wheel(); else if (e.code === 'KeyT' && o.treat) o.treat(); else if (e.code === 'KeyV' && o.eyes) o.eyes(); else if (e.code === 'KeyN' && o.brain) o.brain();
      else if (e.code === 'KeyL' || e.code === 'KeyF' || e.code === 'KeyO') { d.flip({ KeyL: 'light', KeyF: 'fan', KeyO: 'hob' }[e.code]); P.remoteShow(); }
    });
    addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'Space') leapUp(); else if (e.code === 'KeyQ') d.ups.up(); });
    addEventListener('blur', () => { keys.clear(); d.release(); });
    const locked = P.locked = () => document.pointerLockElement === canvas;
    // looking (radians: right, down). Holding a leap, up and down say how far it goes instead (up: further), from where
    // it has got to; it stops growing by itself once moved, and the eyes stay where they looked when it was pressed
    const look = (dx, dy) => { if (d.charge >= 0) { d.look(dx, 0); if (dy) { d.pushPower(-dy * 1.5); leapPushed += Math.abs(dy * 1.5); } } else d.look(dx, dy); };
    addEventListener('pointerdown', e => P.use(e.pointerType === 'touch' ? 'touch' : 'keys'), true);
    canvas.addEventListener('mousedown', e => { if (locked()) { if (e.button === 0) leapDown(); else if (e.button === 2) d.glue(); } });
    addEventListener('mouseup', e => { if (locked() && e.button === 0) leapUp(); });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    document.addEventListener('mousemove', e => { if (d.ups.held) d.ups.move(e.movementX * 0.006, e.movementY * 0.006); else if (locked()) look(e.movementX * 0.0026, e.movementY * 0.0026); });
    document.addEventListener('pointerlockchange', () => { if (!locked()) d.cancel(); });
    // ---- the touch sticks: drawn where the thumb came down; push() gives where it's pushed, -1..1 (y down) ----
    const STICK = 55;
    const Stick = cls => {
      const el = document.createElement('div'); el.className = 'stick ' + cls; el.setAttribute('aria-hidden', 'true'); el.innerHTML = '<i></i>';
      if (coarse) document.body.append(el);
      const S = { id: null, v: [0, 0], at: null };
      S.start = (id, x, y) => { S.id = id; S.at = [x, y]; S.v = [0, 0]; el.classList.add('on'); el.style.transform = `translate(${x}px, ${y}px)`; S.draw(); };
      S.push = (x, y) => { const a = (x - S.at[0]) / STICK, b = (y - S.at[1]) / STICK, l = Math.max(1, Math.hypot(a, b)); S.v = [a / l, b / l]; S.draw(); };
      S.end = () => { S.id = null; S.v = [0, 0]; el.classList.remove('on'); el.style.transform = ''; S.draw(); };
      S.draw = () => { el.firstChild.style.transform = `translate(${S.v[0] * STICK}px, ${S.v[1] * STICK}px)`; };
      return S;
    };
    const walkS = Stick('walk'), lookS = Stick('look'), leapS = Stick('leap');
    let leapSet = false; // a held Leap pushed up or down: the power is the player's from then on
    // each frame: the look stick turns (and sets a held leap's power); the Leap stick turns the aim and says how far
    function touchSticks(dt) {
      const dz = (v, z = 0.12) => { const l = Math.hypot(v[0], v[1]); if (l < z) return [0, 0, 0]; const k = (l - z) / (1 - z); return [v[0] / l * k, v[1] / l * k, k]; };
      const L = dz(lookS.v); if (L[2] && !d.ups.held) look(L[0] * L[2] * 3.2 * dt, L[1] * L[2] * 2.4 * dt);
      if (leapS.id !== null && d.charge >= 0) {
        const A = dz(leapS.v); if (A[0]) d.look(A[0] * A[2] * 3.2 * dt, 0);
        if (Math.abs(leapS.v[1]) > 0.25) leapSet = true;
        if (leapSet) d.pushPower(clamp(0.5 - leapS.v[1] * 0.5, 0.08, 1) - d.power());
      }
    }
    YS.Pointers(canvas, {
      down(p) {
        if (!coarse) return false;
        const left = p.x < canvas.clientWidth * 0.45, S = left ? walkS : lookS;
        if (S.id !== null) return false; S.start(p.id, p.x, p.y); return true;
      },
      drag(p, dx, dy) {
        if (p.id === walkS.id) { walkS.push(p.x, p.y); stickV = [walkS.v[0], -walkS.v[1]]; }
        else if (p.id === lookS.id) lookS.push(p.x, p.y);
        else if (!coarse && !locked() && !d.ups.held) look(dx * 0.006, dy * 0.006);
      },
      up(p) { if (p.id === walkS.id) { walkS.end(); stickV = [0, 0]; } else if (p.id === lookS.id) lookS.end(); },
      zoomRange: o.zoomRange, zoom: o.zoom,
      tap() { if (!coarse && !locked() && canvas.requestPointerLock) { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } },
    });
    for (const id of ['leap', 'glue', 'cut', 'uppies']) YS.holdStill($(id));
    const btn = (id, down, up) => { $(id).addEventListener('pointerdown', e => { e.preventDefault(); $(id).setPointerCapture(e.pointerId); down(); }); if (up) { $(id).addEventListener('pointerup', up); $(id).addEventListener('pointercancel', () => d.cancel()); } };
    { // the Leap button: hold to aim, and it's a stick while held (sideways turns the aim, up: further, down: shorter).
      // A quick tap leaps as far as it can (leapUp)
      const b = $('leap'), mine = e => leapS.id === e.pointerId;
      b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); leapSet = false; leapS.start(e.pointerId, e.clientX, e.clientY); leapDown(); });
      b.addEventListener('pointermove', e => { if (mine(e)) leapS.push(e.clientX, e.clientY); });
      b.addEventListener('pointerup', e => {
        if (!mine(e)) return; leapS.end();
        if (leapSet) leapPushed = 1; // pushed up or down: as aimed
        leapUp();
      });
      b.addEventListener('pointercancel', e => { if (!mine(e)) return; leapS.end(); d.cancel(); });
    }
    { // the Uppies button: tap for a gesture, hold and drag to move the legs yourself
      const b = $('uppies'); let last = null;
      b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); last = [e.clientX, e.clientY]; d.ups.down(); });
      b.addEventListener('pointermove', e => { if (!last) return; d.ups.move((e.clientX - last[0]) * 0.012, (e.clientY - last[1]) * 0.012); last = [e.clientX, e.clientY]; });
      for (const ev of ['pointerup', 'pointercancel']) b.addEventListener(ev, () => { if (last) d.ups.up(); last = null; });
    } btn('snd', () => o.toggleSound()); btn('glue', () => d.glue()); btn('cut', () => d.cutLine()); btn('reset', o.reset); if (o.robot && $('robot')) btn('robot', o.robot);
    { // the Remote button: a little tray of the room's switches over it, lit for the ones that are on. It closes
      // itself a few seconds after the last press, or with Remote again
      const tray = $('remotetray'), rb = $('remote'), IDLE = 5000; let shutT = 0;
      const show = () => {
        const s = o.switches ? o.switches() : {};
        for (const [id, k] of [['rlight', 'light'], ['rfan', 'fan'], ['rhob', 'hob']]) { const b = $(id); b.hidden = s[k] === undefined; b.setAttribute('aria-pressed', String(!!s[k])); }
      };
      const place = () => { // over the Remote button and clear of the dock's other buttons, kept on the screen
        const r = rb.getBoundingClientRect(), w = tray.offsetWidth, row = rb.parentElement.getBoundingClientRect();
        tray.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
        tray.style.bottom = (innerHeight - Math.min(r.top, row.top) + 8) + 'px';
      };
      const wake = () => { clearTimeout(shutT); shutT = setTimeout(() => P.remote(false), IDLE); };
      P.remote = open => {
        if (!tray || !rb) return; open = open ?? tray.hidden;
        tray.hidden = !open; rb.setAttribute('aria-pressed', String(open));
        if (open) { show(); place(); wake(); } else clearTimeout(shutT);
      };
      P.remoteShow = () => { if (tray && !tray.hidden) show(); };
      if (tray && rb) {
        btn('remote', () => P.remote());
        for (const [id, k] of [['rlight', 'light'], ['rfan', 'fan'], ['rhob', 'hob']]) btn(id, () => { d.flip(k); show(); wake(); });
        addEventListener('resize', () => { if (!tray.hidden) place(); });
      }
    }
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
      if (Ls[0] || Ls[1] || R[0] || R[1] || LT > 0.35 || RT > 0.35 || gp.buttons.some(b => b && b.pressed)) P.use('pad');
      const lm = Math.hypot(Ls[0], Ls[1]);
      pad.sneak = lm > 0 && lm < 0.55;
      const rl = Math.hypot(R[0], R[1]);   // look: faster the further it is pushed; holding Y it works the uppies instead
      if (bt(3) && rl > 0) d.ups.move(R[0] * (2 + 6 * rl) * dt, R[1] * (2 + 6 * rl) * dt); // (as quick as a mouse, pushed all the way)
      else if (rl > 0) look(R[0] * rl * 3.2 * dt, R[1] * rl * 2.4 * dt);
      const now = {
        leap: bt(0) || RT > 0.5, glue: bt(2) || bt(5), snip: bt(1) || bt(4),
        reset: bt(std ? 8 : 6), sound: bt(std ? 9 : 7), uppies: bt(3), eyes: LT > 0.5,
        light: std ? bt(12) : ax(7) < -0.5, fan: std ? bt(15) : ax(6) > 0.5, hob: std ? bt(13) : ax(7) > 0.5, // the D-pad: the remote
      };
      const press = k => now[k] && !pad.held[k], release = k => !now[k] && pad.held[k];
      if (press('leap')) leapDown(); if (release('leap')) leapUp();
      if (press('glue')) d.glue(); if (press('snip')) d.cutLine(); if (press('reset')) o.reset(); if (press('sound')) o.toggleSound();
      if (press('eyes') && o.eyes) o.eyes();
      if (press('uppies')) d.ups.down(); if (release('uppies')) d.ups.up();
      for (const k of ['light', 'fan', 'hob']) if (press(k)) { d.flip(k); P.remoteShow(); }
      pad.held = now;
    }
    // a little rumble, where the pad and browser support it
    P.rumble = (strong, weak, ms) => { const a = pad.gp && pad.gp.vibrationActuator; if (a && a.playEffect) a.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {}); };
    addEventListener('gamepadconnected', () => { YS.ui.toast('Controller ready', 1200); P.use('pad'); });
    addEventListener('gamepaddisconnected', () => YS.ui.toast('Controller gone', 1200));

    // ---- Sideways: full screen, turned to landscape where the browser allows it (Android); elsewhere (iPad) full
    // screen alone, with a nudge to turn the tablet. Shown on touch screens that can go full screen.
    const root = document.documentElement, fsOn = () => document.fullscreenElement || document.webkitFullscreenElement;
    const fsGo = root.requestFullscreen || root.webkitRequestFullscreen, side = $('sideways');
    if (side && coarse && fsGo) {
      const label = () => { side.textContent = fsOn() ? 'Leave full screen' : matchMedia('(orientation: portrait)').matches ? 'Sideways \u27F3' : 'Full screen'; };
      side.hidden = false; label();
      addEventListener('resize', label); document.addEventListener('fullscreenchange', label); document.addEventListener('webkitfullscreenchange', label);
      side.addEventListener('click', async () => {
        if (fsOn()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
        try { await fsGo.call(root, { navigationUI: 'hide' }); } catch (e) { /* not allowed here */ }
        try { await screen.orientation.lock('landscape'); } catch (e) { if (matchMedia('(orientation: portrait)').matches) YS.ui.toast('Turn it on its side!', 1600); }
      });
    }

    const key = (...ks) => ks.some(k => keys.has(k)) ? 1 : 0;
    P.poll = dt => { if (coarse) touchSticks(dt); pollPad(dt); };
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
