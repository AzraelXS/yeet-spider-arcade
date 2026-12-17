// climb · recorder: a person's fly hunt, recorded to teach the robot spiders (opt-in: a grown-up switches it on for a
// player on the account page; only when served by server.py, which keeps it in data/recordings/<player id>/).
// What goes in is only the spider's side of things, never anything about the person:
//   - every frame: how long it was, the walk axes held, and each control used (look, leap, web, snip, switch...).
//     With the match's seed that replays the hunt exactly (YS.ClimbReplay below)
//   - ten times a second: what the spider senses (senses.js, as a robot would) and what the player did over that
//     tenth (YS.ClimbRecorder.ACT), so a brain can learn from it even after the game has changed
// A take is one visit to the fly hunt while hunting alone (with the page's robots, if any). Someone else joining ends
// it: the others' spiders can't be replayed. It is sent in parts every few seconds, and when the page goes away.
//   const rec = YS.ClimbRecorder(match, driver, { seed, send(part, last) })   (before the pilot is made: it wraps the verbs)
//   loop: const dt2 = rec.begin(dt); match.step(dt2); rec.end()      rec.event('R') (reset) / ('B', level) (a robot) / ('H', i) (robot i home)
//   rec.stop(reason)
//   const r = YS.ClimbReplay(parts)   r.run() -> {frames, samples, me}   r.match, r.me
// Lessons (phase 5, also opt-in, the same switch): a robot friend with a learned brain, ten times a second, from its
// side only: what it sensed, what it did, and who was steering (its brain, or the player who took the wheel: a
// correction to copy), and when it was given a treat (the moments before were good). Samples only, no frames: a brain's
// hunt isn't replayed. A take of its own, marked bot: 1.
//   const les = YS.ClimbLessons(match, robotDriver, { send })   loop: les.tick(dt, steering)   les.treat()   les.stop()
(function (YS) {
  const SAMPLE = 0.1, PART_SECS = 8, VERSION = 1;
  // a tenth of a second of play, as a brain's action: walk x, y (mean), look yaw, pitch (summed), sneak, leap (held at
  // any moment), and presses: web, snip, light, fan, uppies, reset
  const ACT = ['x', 'y', 'yaw', 'pitch', 'sneak', 'leap', 'glue', 'snip', 'light', 'fan', 'uppies', 'reset'];
  const r3 = x => Math.round(x * 1000) / 1000;
  // the act's pitch: where the eyes look, up or down, as a brain says it (outright: driver.js lookAt), not how the
  // mouse nudged it (old recordings kept the nudges; read now, those are about level)
  const lookNow = d => -d.lookV() * (YS.HUNTER ? YS.HUNTER.LOOK : 0.6);
  const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return btoa(s); };

  YS.ClimbRecorder = function (match, d, opt) {
    const R = { on: true, take: Array.from({ length: 16 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join(''), part: 0, seed: opt.seed };
    let frames = [], senses = [], acts = [], secs = 0, cur = null, pre = [], poll = null, t = 0, nextS = 0;
    const acc = { x: 0, y: 0, n: 0, yaw: 0, pitch: 0, sneak: 0, leap: 0, glue: 0, snip: 0, light: 0, fan: 0, uppies: 0, reset: 0 };
    const note = ev => { if (!R.on) return; (poll || pre).push(ev); };

    // every control the player has goes through these verbs: note each, then do it
    const wrap = (o, k, code, args = a => []) => { const f = o[k]; o[k] = function (...a) { note([code, ...args(a)]); return f.apply(this, a); }; };
    wrap(d, 'look', 'l', a => [a[0], a[1]]);
    wrap(d, 'aimDown', 'd'); wrap(d, 'aimUp', 'u'); wrap(d, 'cancel', 'c'); wrap(d, 'release', 'r'); wrap(d, 'pushPower', 'p', a => [a[0]]);
    wrap(d, 'glue', 'g'); wrap(d, 'cutLine', 'x'); wrap(d, 'flip', 'f', a => [a[0]]);
    wrap(d.ups, 'down', 'qd'); wrap(d.ups, 'up', 'qu'); wrap(d.ups, 'move', 'qm', a => [a[0], a[1]]);
    // what each one counts as, in the tenth-of-a-second action
    const tally = ev => {
      const k = ev[0];
      if (k === 'l') { acc.yaw += ev[1]; acc.pitch += ev[2]; } else if (k === 'g') acc.glue = 1; else if (k === 'x') acc.snip = 1;
      else if (k === 'f') { if (ev[1] === 'light' || ev[1] === 'fan') acc[ev[1]] = 1; } else if (k === 'qd') acc.uppies = 1; else if (k === 'R') acc.reset = 1; // (the hob's switch: no slot in an act)
    };
    R.event = (...ev) => note(ev);

    // the page's pilot: its poll (the game controller) and axes, inside the frame
    let pilot = null, axes = null;
    const hookPilot = () => {
      if (!d.pilot || d.pilot === pilot) return;
      pilot = d.pilot;
      const p0 = pilot.poll, a0 = pilot.axes;
      pilot.poll = dt => { poll = []; try { return p0(dt); } finally { if (cur) cur.poll = poll; poll = null; } };
      pilot.axes = () => (axes = a0());
    };

    R.begin = dt => {
      const q = Math.max(1, Math.round(dt * 1e5)); // tens of microseconds: written down exactly, and played exactly
      if (!R.on) return dt;
      hookPilot();
      cur = { q, pre, poll: [] }; pre = [];
      return q / 1e5;
    };
    R.end = () => {
      if (!R.on || !cur) return;
      const a = axes || { x: 0, y: 0, slow: false, sneak: false }, ev = [...cur.pre, ...cur.poll];
      const f = [cur.q, a.x, a.y, (a.slow ? 1 : 0) | (a.sneak ? 2 : 0) | (a.crab ? 4 : 0)];
      if (ev.length) f.push(cur.pre, cur.poll);
      frames.push(f); cur = null; axes = null;
      ev.forEach(tally); acc.x += a.x; acc.y += a.y; acc.n++; acc.sneak = acc.sneak || d.sneaking ? 1 : 0; if (d.charge >= 0) acc.leap = 1;
      const dt = f[0] / 1e5; t += dt; secs += dt;
      if (t >= nextS) { nextS += SAMPLE; sample(); }
      if (secs >= PART_SECS) flush(false);
    };
    // what the spider senses now, as a robot would (no wobble), and what the player did since the last time
    function sample() {
      const v = YS.SpiderSenses(match, d, { noise: 0 }).vec, q = new Int8Array(v.length);
      for (let i = 0; i < v.length; i++) q[i] = Math.round(Math.max(-1, Math.min(1, v[i])) * 127);
      senses.push(q);
      const n = acc.n || 1;
      acts.push([r3(acc.x / n), r3(acc.y / n), r3(acc.yaw), r3(lookNow(d)), acc.sneak, acc.leap, acc.glue, acc.snip, acc.light, acc.fan, acc.uppies, acc.reset]);
      for (const k in acc) acc[k] = 0;
    }
    function flush(last, end) {
      if (!frames.length && !end) return;
      const all = new Int8Array(senses.length * YS.SENSES.size); senses.forEach((q, i) => all.set(q, i * YS.SENSES.size));
      const part = { take: R.take, part: R.part++, v: VERSION, layout: YS.SENSES.size, secs: r3(secs), frames, samples: { n: senses.length, senses: b64(new Uint8Array(all.buffer)), acts } };
      if (R.part === 1) part.seed = R.seed;
      if (end) part.end = end;
      frames = []; senses = []; acts = []; secs = 0;
      opt.send(part, last);
    }
    R.flush = () => flush(true);
    R.stop = reason => { if (!R.on) return; flush(true, reason || 'stop'); R.on = false; R.why = reason; };
    return R;
  };
  YS.ClimbRecorder.ACT = ACT;

  // lessons: the robot's own tenths, with two more numbers on each action: who steered (1 its brain, 2 the player)
  // and whether a treat landed in it (1)
  const WHO = ACT.length, TREAT = ACT.length + 1;
  YS.ClimbLessons = function (match, d, opt) {
    const R = { on: true, take: Array.from({ length: 16 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join(''), part: 0, secs: 0, steered: 0, treats: 0 };
    const acc = { x: 0, y: 0, n: 0, yaw: 0, pitch: 0, sneak: 0, leap: 0, glue: 0, snip: 0, light: 0, fan: 0, her: 0, treat: 0 };
    let senses = [], acts = [], secs = 0, t = 0, nextS = 0;
    // its controls, whoever works them: note each in this tenth's action
    const wrap = (k, f) => { const g = d[k]; d[k] = function (...a) { if (R.on) f(a); return g.apply(this, a); }; };
    wrap('look', a => { acc.yaw += a[0]; acc.pitch += a[1]; });
    wrap('glue', () => { acc.glue = 1; }); wrap('cutLine', () => { acc.snip = 1; });
    wrap('flip', a => { if (a[0] === 'light' || a[0] === 'fan') acc[a[0]] = 1; });
    wrap('input', a => { if (a) { acc.x += a.x; acc.y += a.y; } acc.n++; });
    R.treat = () => { if (R.on) { acc.treat = 1; R.treats++; } };
    // after each frame. her: the player had the wheel this frame
    R.tick = (dt, her) => {
      if (!R.on) return;
      if (her) acc.her = 1;
      if (d.sneaking) acc.sneak = 1; if (d.charge >= 0) acc.leap = 1;
      t += dt; secs += dt; R.secs += dt;
      if (t < nextS) return;
      nextS += SAMPLE;
      const v = YS.SpiderSenses(match, d, { noise: 0 }).vec, q = new Int8Array(v.length);
      for (let i = 0; i < v.length; i++) q[i] = Math.round(Math.max(-1, Math.min(1, v[i])) * 127);
      senses.push(q);
      const n = acc.n || 1, a = [r3(acc.x / n), r3(acc.y / n), r3(acc.yaw), r3(lookNow(d)), acc.sneak, acc.leap, acc.glue, acc.snip, acc.light, acc.fan, 0, 0];
      a[WHO] = acc.her ? 2 : 1; a[TREAT] = acc.treat;
      if (acc.her) R.steered += SAMPLE;
      acts.push(a);
      for (const k in acc) acc[k] = 0;
      if (secs >= PART_SECS) flush(false);
    };
    function flush(last, end) {
      if (!senses.length && !end) return;
      const all = new Int8Array(senses.length * YS.SENSES.size); senses.forEach((q, i) => all.set(q, i * YS.SENSES.size));
      const part = { take: R.take, part: R.part++, v: VERSION, bot: 1, layout: YS.SENSES.size, secs: r3(secs), frames: [], samples: { n: senses.length, senses: b64(new Uint8Array(all.buffer)), acts } };
      if (end) part.end = end;
      senses = []; acts = []; secs = 0;
      opt.send(part, last);
    }
    R.flush = () => flush(true);
    R.stop = reason => { if (!R.on) return; flush(true, reason || 'stop'); R.on = false; R.why = reason; };
    return R;
  };
  YS.ClimbLessons.WHO = WHO; YS.ClimbLessons.TREAT = TREAT;

  // a page's recorder that sends to the home server; null when this page shouldn't record
  YS.ClimbRecorder.wanted = () => {
    const S = globalThis.YS_SERVER, st = YS.store;
    return !!(S && S.recordings && st.player && st.get('ys-climb-record') === 'on');
  };
  YS.ClimbRecorder.sender = () => {
    const id = YS.store.player.id;
    let off = false;
    return (part, last) => {
      if (off) return;
      fetch('/api/recordings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ player: id, ...part }), keepalive: !!last })
        .then(r => { if (r.status === 507 || r.status === 401 || r.status === 403 || r.status === 409) off = true; }, () => {});
    };
  };

  // ---- playing a take back: the same match, the same spider, the same controls at the same moments ----
  // parts: a take's parts in order (as sent). Returns {match, me, run()}: run() plays it all and returns the samples
  // the recording had alongside fresh ones from this replay (senses as this build sees them), to compare or learn from
  YS.ClimbReplay = function (parts) {
    parts = parts.slice().sort((a, b) => a.part - b.part);
    const seed = parts[0].seed, rnd = YS.seeded(seed);
    const match = YS.ClimbMatch({ rnd }), KIT = YS.KITCHEN;
    const sp = match.climber(KIT.start), me = match.add(YS.ClimbDriver(sp, match, { rnd }));
    sp.web = null;
    const crew = match.crew = YS.ClimbTogether(sp, match.sdf, match.flies, null, match.fan, { offline: true });
    crew.setLocals(match.framesOf);
    const robots = [];
    let axes = { x: 0, y: 0, slow: false, sneak: false }, pollEv = [];
    const apply = ev => {
      const [k, a, b] = ev;
      if (k === 'l') me.look(a, b); else if (k === 'd') me.aimDown(); else if (k === 'u') me.aimUp(); else if (k === 'c') me.cancel(); else if (k === 'p') me.pushPower(a);
      else if (k === 'r') me.release(); else if (k === 'g') me.glue(); else if (k === 'x') me.cutLine(); else if (k === 'f') me.flip(a);
      else if (k === 'qd') me.ups.down(); else if (k === 'qu') me.ups.up(); else if (k === 'qm') me.ups.move(a, b);
      else if (k === 'R') match.reset(me, crew.slot(), crew.alone());
      else if (k === 'B') {
        if (robots.length >= 2) { for (const r of robots.splice(0)) { r.d.sp.clearWebs(); match.remove(r.d); crew.removeBot(r); } }
        else { const d = YS.ClimbBot(match, { level: a, rnd }); const r = { d, name: d.name, look: d.outfit }; robots.push(r); crew.addBot(r); }
      }
      else if (k === 'H') { const r = robots.splice(a, 1)[0]; if (r) { r.d.sp.clearWebs(); match.remove(r.d); crew.removeBot(r); } } // one went home
    };
    me.pilot = { poll() { pollEv.forEach(apply); }, axes: () => axes };
    return {
      match, me, robots,
      run() {
        const fresh = [], fps = [];
        let t = 0, nextS = 0, n = 0;
        for (const p of parts) for (const f of p.frames) {
          const [q, x, y, fl, pre = [], poll = []] = f;
          pre.forEach(apply);
          axes = { x, y, slow: !!(fl & 1), sneak: !!(fl & 2), crab: !!(fl & 4) }; pollEv = poll; // (crab: takes since the crab walk)
          match.step(q / 1e5); n++;
          t += q / 1e5;
          if (t >= nextS) { nextS += SAMPLE; fresh.push(YS.SpiderSenses(match, me, { noise: 0 }).vec); }
        }
        const recorded = parts.flatMap(p => p.samples ? p.samples.acts : []);
        return { frames: n, secs: t, fresh, acts: recorded, me };
      },
    };
  };
  // the senses a part carries, back as numbers (-1..1)
  YS.ClimbReplay.senses = part => {
    const s = atob(part.samples.senses), out = [], N = part.layout, M = Math.max(N, YS.SENSES.size); // (older parts: the senses added since read 0, nothing seen)
    for (let i = 0; i < part.samples.n; i++) { const v = new Float32Array(M); for (let j = 0; j < N; j++) { const c = s.charCodeAt(i * N + j); v[j] = (c > 127 ? c - 256 : c) / 127; } out.push(v); }
    return out;
  };
})(globalThis.YS = globalThis.YS || {});
