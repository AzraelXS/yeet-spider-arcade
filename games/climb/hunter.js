// climb · hunter: a robot spider with a learned brain (engine/brain.js). The brain sees the spider senses (senses.js)
// and gives an action ten times a second, in the env's terms (env.js): the same controls a person has.
//   const net = YS.Hunter.create(seed)               a new, untrained brain
//   YS.Hunter.decide(net, senses) -> action          { move, look, sneak, leap, glue, snip, light, fan }
//   YS.Hunter.target(action or recorded act) -> what the brain should have said (for learning by copying)
//   YS.Hunter.loss(weights)(out, target) -> dLoss/dOut (with .loss)
//   d.pilot = YS.BrainPilot(d, match, net)          plays a spider in the live game, as a person would
//   const p = YS.Hunter.player(net); p.act(senses) -> action   (keeps the brain's short memory between decisions)
// The brain's inputs: the senses, then (brains made since phase 4, meta.memory) a short memory, YS.HUNTER.MEMORY:
// what it did last decision, what its front eyes last saw and how long ago, and how long it has been watching prey.
// A spider has that much: a jumping spider remembers prey that went out of sight, and knows what its legs just did.
// The brain's outputs: walk x, y and look yaw, pitch (as numbers; yaw as a share of the most a tenth of a second
// can turn, pitch as how far up or down its eyes look, outright: driver.js lookAt), then one "how sure" (a logit) for each of sneak, leap held, web, snip, light, fan.
// Practising (RL, the robot gym): the numbers are the middle of a bell curve (its width, meta.std, is learned too),
// the yes/no ones a coin with those odds: YS.Hunter.sample rolls an action and says how likely it was (logp).
(function (YS) {
  const ACT = ['x', 'y', 'yaw', 'pitch', 'sneak', 'leap', 'glue', 'snip', 'light', 'fan'], CONT = 4, LOOK = 0.6, HZ = 10, FLIP_EVERY = 30;
  const MEMORY = [...ACT.map(k => 'last ' + k), ...['seen', 'fly', 'gold', 'spider', 'fan', 'yaw', 'pitch', 'dist', 'moving', 'stuck'].map(k => 'saw ' + k), 'saw ago', 'watching'];
  const S = () => YS.SENSES.size;
  // brains made for older senses, and what changed since (YS.Hunter.upgrade): senses, the count they had; levelsAt,
  // levels: that many practice levels were put in at that one (theirs from there on are that much higher)
  const UPGRADES = [
    { senses: 117, levelsAt: 12, levels: 2 }, // 2026-12-16: seeing silk and edges (19 more), and the two web-bridge levels before the whole kitchen
  ];
  const H = YS.HUNTER = { ACT, CONT, LOOK, HZ, HIDDEN: [128, 128], GROW: 32, WIDEST: 192, MEMORY, get INPUTS() { return S() + MEMORY.length; },
    // the bell curves' starting widths: walking can wobble a bit, the aim (and the pitch a leap goes at) much less
    STD: [0.15, 0.15, 0.08, 0.05] };
  const clamp1 = x => Math.max(-1, Math.min(1, +x || 0));
  const sig = x => 1 / (1 + Math.exp(-x));
  const LOG2PI = Math.log(2 * Math.PI);
  const gauss = r => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

  YS.Hunter = {
    create(seed = 1, hidden = H.HIDDEN) {
      const net = YS.Brain.create({ sizes: [H.INPUTS, ...hidden, ACT.length], seed });
      net.meta = { kind: 'hunter', act: ACT.join(' '), senses: S(), memory: 'short' };
      return net;
    },
    // growing (engine/brain.js widen): `by` more neurons in each thinking layer, up to HUNTER.WIDEST (a kept brain must
    // fit the server's 512 KB). It hunts just as before; practice then puts the new ones to use. False if it can't
    grow(net, by = H.GROW, seed = 1) {
      const hid = net.sizes.slice(1, -1), k = Math.min(by, H.WIDEST - Math.max(...hid));
      if (k <= 0) return false;
      for (let l = 1; l < net.sizes.length - 1; l++) YS.Brain.widen(net, l, k, seed * 31 + l);
      net.meta = { ...net.meta, grew: (net.meta.grew || 0) + 1 };
      return true;
    },
    canGrow: net => Math.max(...net.sizes.slice(1, -1)) < H.WIDEST,
    // the bell curves' starting widths (log), for a brain that hasn't practised yet
    std: () => H.STD.map(Math.log),
    // a brain made for older senses, brought up to date (or j as it is, if there's nothing to do): the senses added
    // since go in after the ones it had (senses.js adds them at the end), each with no say in anything yet (zero
    // weights), so it hunts just as it did; practice teaches it to use them. Its levels move up past the ones put in
    // below them (UPGRADES). j: a brain's JSON (YS.Brain.save) -> its JSON, or a net (YS.Brain.load/unsqueeze) -> that
    // net, changed. A snapshot has no meta: its first layer's size says
    upgrade(j) {
      if (!j || !j.sizes) return j;
      const m = j.meta || {}, isNet = !!j.layers, snap = !m.kind; // (a snapshot: brains with a memory made them)
      if (!snap && m.kind !== 'hunter') return j;
      const mem = snap || m.memory === 'short' ? MEMORY.length : 0, had = snap ? j.sizes[0] - mem : m.senses;
      const up = UPGRADES.find(u => u.senses === had);
      if (!up || j.sizes[0] !== had + mem) return j;
      const net = isNet ? j : YS.Brain.load(j), k = S() - had, A = net.layers[0], nin = A.nin + k, W = new Float32Array(A.n * nin);
      for (let r = 0; r < A.n; r++) { W.set(A.W.subarray(r * A.nin, r * A.nin + had), r * nin); W.set(A.W.subarray(r * A.nin + had, (r + 1) * A.nin), r * nin + had + k); }
      net.layers[0] = { ...A, nin, W }; net.sizes[0] = nin;
      if (!snap) net.meta = YS.Hunter.upMeta(m);
      return isNet ? net : YS.Brain.save(net, net.meta);
    },
    // a brain's meta (as the server lists it) with its levels as this build numbers them
    upMeta(m) {
      const up = m && m.kind === 'hunter' && UPGRADES.find(u => u.senses === m.senses);
      if (!up) return m;
      const lv = x => x >= up.levelsAt ? x + up.levels : x, out = { ...m, senses: S() };
      if (m.level != null) out.level = lv(m.level);
      if (m.curve) { out.curve = m.curve.slice(); for (let i = 1; i < out.curve.length; i += 3) if (out.curve[i] >= up.levelsAt * 100) out.curve[i] += up.levels * 100; }
      return out;
    },
    // a brain this build can run: a hunter, made for these senses and controls
    fits(j) { const m = j && j.meta || {}; return m.kind === 'hunter' && m.senses === S() && m.act === ACT.join(' ') && j.sizes[0] === S() + (m.memory === 'short' ? MEMORY.length : 0); },
    // the short memory: mind.see(senses) -> the brain's inputs (the same array each time: copy it to keep it), and
    // after deciding, mind.did(action or recorded act)
    mind() {
      const N = S(), x = new Float32Array(N + MEMORY.length), A = N, SAW = N + ACT.length, AGO = SAW + 10;
      let ago = 1, watch = 0;
      const m = {
        reset() { x.fill(0); ago = 1; watch = 0; x[AGO] = 1; },
        see(v) {
          for (let i = 0; i < N; i++) x[i] = v[i];
          ago = Math.min(1, ago + 1 / (3 * HZ)); // up to 3 s
          if (v[0] > 0) { for (let i = 0; i < 10; i++) x[SAW + i] = v[i]; ago = 0; }
          watch = v[0] > 0 && (v[1] > 0 || v[2] > 0) ? Math.min(1, watch + 1 / HZ) : 0; // seconds on prey, up to 1
          x[AGO] = ago; x[AGO + 1] = watch;
          return x;
        },
        did(a) { x.set(YS.Hunter.target(a), A); },
      };
      m.reset();
      return m;
    },
    // a brain playing, decision after decision (with its memory, if it has one): act(senses) -> action
    player(net, opt = {}) {
      const mind = net.sizes[0] > S() ? YS.Hunter.mind() : null;
      return {
        reset() { if (mind) mind.reset(); },
        // keep: an array for forward() to fill with every layer's values (the brain view), or nothing
        act(v, keep) { const x = mind ? mind.see(v) : v, a = YS.Hunter.decide(net, x, keep ? { ...opt, keep } : opt); if (mind) mind.did(a); return a; },
      };
    },
    // an action (env.js's object) or a recorded act (recorder.js: [x, y, yaw, pitch, sneak, leap, glue, snip, light,
    // fan, ...]) as the outputs the brain should have given
    target(a) {
      const t = new Float32Array(ACT.length);
      if (Array.isArray(a)) { for (let i = 0; i < ACT.length; i++) t[i] = +a[i] || 0; t[2] /= LOOK; t[3] /= LOOK; }
      else {
        t[0] = a.move[0]; t[1] = a.move[1]; t[2] = a.look[0] / LOOK; t[3] = a.look[1] / LOOK;
        ACT.slice(CONT).forEach((k, i) => { t[CONT + i] = a[k] ? 1 : 0; });
      }
      for (let i = 0; i < CONT; i++) t[i] = clamp1(t[i]);
      return t;
    },
    // how wrong the brain was: squared error for the numbers, cross-entropy for the yes/no ones. w: {cont[], pos[]}:
    // cont[i] weighs each number (one that rarely changes, like the aim's pitch before a pounce, still matters);
    // pos[i] weighs the rare "yes" of each (a web, a snip) so the brain doesn't learn to just never do them
    loss(w = {}) {
      const pos = w.pos || [], cont = w.cont || [];
      return (out, t) => {
        const d = new Float32Array(ACT.length); let L = 0;
        for (let i = 0; i < CONT; i++) { const e = out[i] - t[i], c = cont[i] || 1; d[i] = c * e; L += 0.5 * c * e * e; }
        for (let i = CONT; i < ACT.length; i++) {
          const p = sig(out[i]), y = t[i], pw = pos[i - CONT] || 1;
          d[i] = -pw * y * (1 - p) + (1 - y) * p;
          L -= pw * y * Math.log(p + 1e-7) + (1 - y) * Math.log(1 - p + 1e-7);
        }
        d.loss = L;
        return d;
      };
    },
    // the brain's say, as an action. sample: roll for each yes/no instead of going with the likelier
    decide(net, senses, opt = {}) {
      const o = YS.Brain.forward(net, senses, opt.keep), r = opt.rnd || Math.random, yes = i => opt.sample ? r() < sig(o[i]) : o[i] > 0;
      const a = { move: [clamp1(o[0]), clamp1(o[1])], look: [clamp1(o[2]) * LOOK, clamp1(o[3]) * LOOK] };
      ACT.slice(CONT).forEach((k, i) => { a[k] = yes(CONT + i); });
      a.out = o;
      return a;
    },
    // practising: roll an action from the brain's outputs. raw: what was rolled (the numbers before clamping, then
    // 0/1), logp: how likely that roll was. logStd: the bell curves' widths (log), one for each number
    sample(out, logStd, r) {
      const raw = new Float32Array(ACT.length); let logp = 0;
      for (let i = 0; i < CONT; i++) { const sd = Math.exp(logStd[i]), z = gauss(r); raw[i] = out[i] + sd * z; logp += -0.5 * z * z - logStd[i] - 0.5 * LOG2PI; }
      for (let i = CONT; i < ACT.length; i++) { const p = sig(out[i]), y = r() < p ? 1 : 0; raw[i] = y; logp += Math.log((y ? p : 1 - p) + 1e-9); }
      return { raw, logp };
    },
    logp(out, raw, logStd) {
      let L = 0;
      for (let i = 0; i < CONT; i++) { const z = (raw[i] - out[i]) / Math.exp(logStd[i]); L += -0.5 * z * z - logStd[i] - 0.5 * LOG2PI; }
      for (let i = CONT; i < ACT.length; i++) { const p = sig(out[i]); L += Math.log((raw[i] ? p : 1 - p) + 1e-9); }
      return L;
    },
    // what it meant to do (the middles of the bell curves, and the coins as they fell): what its memory keeps, so a
    // wobble in practice isn't taken for a choice and copied on into the next decision
    meant(out, raw) { const r = Float32Array.from(out); for (let i = CONT; i < ACT.length; i++) r[i] = raw[i]; return YS.Hunter.action(r); },
    // a rolled action, as the env takes it
    action(raw) {
      const a = { move: [clamp1(raw[0]), clamp1(raw[1])], look: [clamp1(raw[2]) * LOOK, clamp1(raw[3]) * LOOK] };
      ACT.slice(CONT).forEach((k, i) => { a[k] = raw[CONT + i] > 0.5; });
      return a;
    },
  };

  // a brain's curve (meta.curve, flat, whole numbers for the server): for each point, thousands of decisions practised
  // by then, its level (YS.ClimbEnv.skill) × 100, and how it learned: HOW[i] ('grew': it got new neurons there). At
  // most CURVE points: past that, every other older one goes (the newest stays, and so do the growings)
  const HOW = ['copied', 'practised', 'lessons', 'picks', 'grew'], CURVE = 60;
  YS.Hunter.curve = {
    HOW,
    add(meta, steps, skill, how) {
      let c = (meta.curve || []).slice();
      c.push(Math.round((steps || 0) / 1000), Math.round(skill * 100), Math.max(0, HOW.indexOf(how)));
      if (c.length / 3 > CURVE) { const keep = []; const n = c.length / 3; for (let i = 0; i < n; i++) if (i % 2 === 0 || i === n - 1 || c[3 * i + 2] === 4) keep.push(c[3 * i], c[3 * i + 1], c[3 * i + 2]); c = keep; }
      meta.curve = c;
      return meta;
    },
    points: meta => { const c = meta.curve || [], out = []; for (let i = 0; i + 2 < c.length; i += 3) out.push({ steps: c[i] * 1000, skill: c[i + 1] / 100, how: HOW[c[i + 2]] }); return out; },
  };

  // a learned brain playing a spider in the live game: every tenth of a second it looks (its senses) and decides;
  // between, it holds the walk, spreads the turn over the tenth, and presses buttons once, as the env does.
  // P.keep: set it to an array and each decision fills it with every layer's values (the brain view); P.n counts them
  const HELLO = [0, 1, 0, 5]; // driver.js GESTURES: Uppies!, Hi there!, Uppies!, Ta-da!
  YS.BrainPilot = function (d, match, net, opt = {}) {
    const A = { x: 0, y: 0, slow: false, sneak: false, crab: YS.ClimbDriver.ROBOT_CRAB }, P = { mode: 'learned', axes: () => A, net, action: null, keep: null, n: 0 }, me = YS.Hunter.player(net, opt);
    let t = 0, next = ((opt.turn || 0) * 0.37 % 1) / HZ, look = [0, 0], flipT = -99, hiT = -99, hiN = 0, pouncing = false;
    const K = YS.ClimbPounce(d); // the pounce instinct: the brain says leap, this aims and powers it
    // the energy meter it practised with (env.js: drains over DRAIN, a fly brings back MEAL, a golden one GOLD_MEAL), so
    // its hunger sense reads as it did there (without one, the senses use the time since it ate, out of 60 s: a brain
    // that pounced in practice didn't in the Fly hunt). Here it only feels hungry: it never runs out
    const E = YS.ENV || { DRAIN: 1 / 90, MEAL: 0.5, GOLD_MEAL: 1 }; // (the Fly hunt's page has no env.js: its numbers, keep them the same)
    d.energy = 1; let ate = d.caught || 0;
    P.poll = dt => {
      t += dt;
      d.energy = Math.max(0, d.energy - E.DRAIN * dt);
      if ((d.caught || 0) > ate) { d.energy = Math.min(1, d.energy + ((d.caught || 0) - ate >= 3 ? E.GOLD_MEAL : E.MEAL)); ate = d.caught || 0; } // (a golden fly counts 3)
      if (pouncing) { if (d.charge < 0 && !K.swinging) pouncing = false; else K.poll(dt); } // (a swing: till it lands)
      if (look[0]) { const k = Math.min(1, dt * HZ); d.look(look[0] * k, 0); } // (up and down: said outright, below)
      if (t < next) return;
      next = t + 1 / HZ;
      const s = YS.SpiderSenses(match, d, {}), a = P.action = me.act(s.vec, P.keep); P.n++;
      // pouncing: the instinct has the aim and the leap until it lets go (the brain still thinks, so its memory goes on)
      // lining up under a wall fly: the instinct has the legs and the aim till it swings (then the pounce has it)
      if (!pouncing && K.lining) { const g = K.line(YS.ClimbPounce.prey(s), 1 / HZ); if (g) { A.x = g.x; A.y = g.y; A.sneak = !!g.sneak; look = [0, 0]; return; } if (d.charge >= 0) pouncing = true; }
      if (pouncing) { A.x = A.y = 0; look = [0, 0]; K.steer(YS.ClimbPounce.prey(s), 1 / HZ); return; }
      // lowering on a drop's line, off the ceiling: the instinct reels it down till it lands
      if (K.lowering) { A.x = 0; A.y = -1; A.sneak = false; look = [0, 0]; return; }
      A.x = a.move[0]; A.y = a.move[1]; A.sneak = a.sneak; look = a.look; d.lookAt(-a.look[1] / LOOK); // (where its eyes look: driver.js lookAt)
      // the turn-to-look reflex (bots.js k.orient): a movement in a side eye that stopped (a fly landing), and it faces
      // it and tips its eyes to it, so the front eyes get a look (as env.js)
      const o = K.orient(s, 1 / HZ);
      if (o) { if (o.turn) { d.look(o.turn, 0); look = [0, 0]; A.x = 0; A.y = o.step; A.sneak = false; } d.lookAt(o.look); }
      K.landed(); // landed with a leap's line out: a bridge back across a gap, else snipped (an instinct)
      if (a.glue) d.glue();
      if (a.snip) d.cutLine(true); // its own line, never a strand (robots snipped the webs they came across)
      // the room's switches are everyone's: a robot flips one at most every FLIP_EVERY s (a brain that taps them often
      // would make the lamp flicker; flipping doesn't help it hunt)
      for (const k of ['light', 'fan']) if (a[k] && t - flipT >= FLIP_EVERY) { flipT = t; d.flip(k); }
      if (a.leap && d.charge < 0) { // a leap: at a fly in reach, the pounce instinct aims and powers it; at a still one
        // below on its wall, the lining-up instinct gets above it first; else as held
        const prey = YS.ClimbPounce.prey(s), g = prey && !K.start(prey) && K.lineUp(prey); // (no leap that gets it, prey in reach: no leap, rather than a wild one)
        if (prey && (!g || g.mode === 'swing') && d.charge >= 0) { pouncing = true; A.x = A.y = 0; look = [0, 0]; }
        else if (g) { A.x = g.x; A.y = g.y; A.sneak = !!g.sneak; look = [0, 0]; }
        else if (K.drop()) { pouncing = true; A.x = A.y = 0; look = [0, 0]; } // on the ceiling: a drop, down to the flies
        else if (K.hop(s, prey)) { pouncing = true; A.x = A.y = 0; look = [0, 0]; } // a hop across a gap: at the fly, or where it looks
        else K.leap(prey); // (on a safety line: bots.js)
      } else if (!a.leap && d.charge >= 0) d.aimUp();
      // a reflex, not learned (practice hunts have no other spiders): another spider right in front, and it says hello
      // with its front legs now and then, as the scripted robot does (uppies, a wave, uppies, ta-da)
      const pal = d.charge < 0 && s.front.find(f => f.kind === 'spider' && f.dist < 30);
      if (pal && t - hiT > 20) { hiT = t; d.ups.play(HELLO[hiN++ % HELLO.length]); }
    };
    // back at the controls after someone else had them (game.js: the wheel): its short memory starts afresh
    P.resume = () => { me.reset(); look = [0, 0]; A.x = A.y = 0; A.sneak = false; next = t; pouncing = false; K.line(null, 0); };
    return P;
  };
})(globalThis.YS = globalThis.YS || {});
