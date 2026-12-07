// Replay harness for the fly hunt (tools/harness.py puts this at the top of a copy of play/climb.html).
// It takes over time, randomness, sound and the game controller before the game starts, then drives the page
// through its real inputs (key events, mouse movement, a fake gamepad) frame by frame from a scripted session, and
// fingerprints the game's state every frame. Two builds that behave the same give the same fingerprints.
//   await H.run({ frames: 6000, seed: 7 })  ->  { frames, hash, marks: [hash every 250 frames], end }
//   H.trace(n0, n1)                          ->  the detailed state of frames n0..n1 of the last run (to find a split)
//   H.bench({ seeds: [1, 2, 3], secs: 300, kind: 'bot' | 'random', level })  ->  starts headless seeded matches with
//     one spider (no page, no drawing) and fills H.benched: [{seed, caught, leaps, perMin, simX, modes}] (.done when all ran)
(function () {
  const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  Math.random = rng(12345);
  let now = 1000, cb = null;
  performance.now = () => now;
  let ticks = 0;
  window.requestAnimationFrame = f => { cb = f; ticks++; return 1; };
  window.AudioContext = window.webkitAudioContext = undefined;
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  const pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons, id: 'harness' };
  navigator.getGamepads = () => [pad];

  const key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  const mouse = (dx, dy) => document.dispatchEvent(new MouseEvent('mousemove', { movementX: dx, movementY: dy, bubbles: true }));
  const fmt = x => typeof x === 'number' ? x.toString() : Array.isArray(x) ? '[' + x.map(fmt).join(',') + ']' : String(x);
  function state() {
    const G = YS.climbGame, sp = G.sp;
    return [sp.state, sp.p, sp.v, sp.f, sp.up, sp.n, sp.line ? [sp.line.pts, sp.line.taut, sp.line.L] : 0, sp.uppies.w, sp.uppies.l, sp.uppies.r,
      G.view.h, G.view.up, G.view.pitch, G.caught(), G.fan.angle, G.fan.w, G.fan.light, G.fan.spin, G.sdf.strands.length,
      G.flies.list.map(f => [f.state, f.p, f.gold]), sp.feet.map(f => f.p)];
  }
  let hash = 0x811c9dc5;
  const mix = s => { for (let i = 0; i < s.length; i++) { hash ^= s.charCodeAt(i); hash = Math.imul(hash, 0x01000193) >>> 0; } };
  let log = [];

  // the session: segments of held stick/keys with an action now and then, plus a few staged moments (a fly put right
  // in front of the spider, a ride on the fan) so catching and flinging get exercised too
  function* session(seed, frames) {
    const r = rng(seed), pick = a => a[Math.floor(r() * a.length)];
    let f = 0;
    while (f < frames) {
      const n = 20 + Math.floor(r() * 100);
      const a = r() * 2 * Math.PI, m = r() < 0.2 ? 0 : r() < 0.3 ? 0.4 : 1;
      const look = [r() < 0.5 ? 0 : (r() - 0.5) * 1.4, r() < 0.7 ? 0 : (r() - 0.5) * 1.2];
      const keysHeld = r() < 0.3 ? [pick(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp'])] : [];
      if (r() < 0.15) keysHeld.push('ShiftLeft');
      const act = pick(['none', 'none', 'leap', 'leap', 'padleap', 'glue', 'snip', 'uppies', 'wave', 'light', 'fan', 'catch', 'ride', 'reset', 'padglue']);
      yield { seg: { move: [Math.cos(a) * m, Math.sin(a) * m], look, keysHeld, act, n, hold: 5 + Math.floor(r() * 50) } };
      f += n;
    }
  }

  let used = false;
  async function run({ frames = 6000, seed = 7, keep = false } = {}) {
    if (used) throw new Error('reload the page before another run'); used = true;
    hash = 0x811c9dc5; log = [];
    const marks = [], G = YS.climbGame, r = rng(seed * 31 + 1);
    let frame = 0;
    const seen = { air: 0, hang: 0, line: 0, strands: 0, fanRide: 0, flips: 0, uppies: 0 };
    const tick = () => {
      now += 1000 / 60 * (r() < 0.1 ? 2 : 0.8 + r() * 0.5);
      const f = cb; cb = null; f(now);
      const sp = G.sp; seen.air += sp.state === 'air'; seen.hang += sp.hanging(); seen.line += !!sp.line; seen.strands = Math.max(seen.strands, G.sdf.strands.length); seen.fanRide += !!G.fan.riding; seen.uppies += sp.uppies.w > 0.5;
      const s = fmt(state()); mix(s);
      if (keep) log.push(s);
      if (++frame % 250 === 0) marks.push(hash.toString(16));
    };
    for (const { seg } of session(seed, frames)) {
      for (const k of seg.keysHeld) key('keydown', k);
      pad.axes[0] = seg.move[0]; pad.axes[1] = -seg.move[1]; pad.axes[2] = seg.look[0]; pad.axes[3] = seg.look[1];
      for (let i = 0; i < seg.n && frame < frames; i++) {
        const a = seg.act;
        if (i === 3) {
          if (a === 'leap') key('keydown', 'Space');
          if (a === 'padleap') { buttons[0].pressed = true; buttons[0].value = 1; }
          if (a === 'glue') key('keydown', 'KeyE');
          if (a === 'padglue') buttons[2].pressed = true;
          if (a === 'snip') key('keydown', 'KeyX');
          if (a === 'uppies' || a === 'wave') key('keydown', 'KeyQ');
          if (a === 'light') key('keydown', 'KeyL');
          if (a === 'fan') key('keydown', 'KeyF');
          if (a === 'reset') key('keydown', 'KeyR');
          if (a === 'catch') { const fl = G.flies.list.find(x => x.state === 'fly' || x.state === 'land'); if (fl) { fl.state = 'land'; fl.p = G.sp.mouth().map((v, j) => v + G.sp.f[j] * 0.2); fl.timer = 9; } }
          if (a === 'ride') { G.sp.place([30, 191.5, 50]); G.flip('fan'); }
        }
        if (a === 'wave' && i > 3 && i < 3 + seg.hold) mouse(Math.round(Math.sin(i * 0.3) * 9), Math.round(Math.cos(i * 0.2) * 7));
        if (i === 3 + (a === 'uppies' ? 2 : seg.hold)) {
          for (const c of ['Space', 'KeyE', 'KeyX', 'KeyQ', 'KeyL', 'KeyF', 'KeyR']) key('keyup', c);
          buttons[0].pressed = false; buttons[0].value = 0; buttons[2].pressed = false;
        }
        tick();
      }
      for (const k of seg.keysHeld) key('keyup', k);
    }
    for (const c of ['Space', 'KeyE', 'KeyX', 'KeyQ']) key('keyup', c);
    return { frames: frame, hash: hash.toString(16), marks, end: fmt(state()).slice(0, 400), caught: G.caught(), seen };
  }
  // ---- headless benchmark: one robot (or a random button-masher, the floor to beat) alone in a seeded kitchen ----
  const RandomPilot = (d, rnd) => {
    const A = { x: 0, y: 0, slow: false, sneak: false }; let t = 0, next = 0;
    return { axes: () => A, poll(dt) {
      t += dt; if (t < next) return; next = t + 0.1;
      if (rnd() < 0.1) { A.x = rnd() * 2 - 1; A.y = rnd() * 2 - 1; }
      d.look((rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.1);
      if (d.charge >= 0 && rnd() < 0.3) d.aimUp(); else if (rnd() < 0.03) d.aimDown();
      if (d.sp.hanging()) A.y = 1; if (rnd() < 0.01) d.glue(); if (rnd() < 0.01) d.cutLine();
    } };
  };
  function match1(seed, secs, kind, level) {
    const r = rng(seed), M = YS.ClimbMatch({ rnd: r });
    let d;
    if (kind === 'random') { d = M.add(YS.ClimbDriver(M.climber(M.startAt(0)), M, { rnd: r })); d.pilot = RandomPilot(d, r); }
    else d = YS.ClimbBot(M, { rnd: r, slot: 0, level });
    const modes = {}, t0 = Date.now(); let leaps = 0, was = 'stick';
    for (let i = 0; i < secs * 60; i++) {
      M.step(1 / 60);
      const m = d.pilot.mode || '-'; modes[m] = (modes[m] || 0) + 1;
      if (was === 'stick' && d.sp.state === 'air') leaps++; was = d.sp.state;
    }
    for (const k in modes) modes[k] = Math.round(modes[k] / 60);
    return { seed, kind, caught: d.caught, leaps, perMin: +(d.caught / secs * 60).toFixed(2), simX: +(secs * 1000 / (Date.now() - t0)).toFixed(1), modes };
  }
  async function bench({ seeds = [1, 2, 3], secs = 300, kind = 'bot', level } = {}) {
    const out = H.benched = [];
    for (const s of seeds) { out.push(match1(s, secs, kind, level)); await new Promise(ok => setTimeout(ok, 0)); }
    out.done = true;
    return out;
  }
  window.H = { run, bench, match1, fresh: () => !used, ticks: () => ticks, trace: (a, b) => log.slice(a, b) };
})();
