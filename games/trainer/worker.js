// trainer · worker: runs fly hunt envs (games/climb/env.js) as fast as it can, in a Web Worker, and teaches brains
// (engine/brain.js, games/climb/hunter.js). The page (game.js) starts several and adds up what they say. Messages:
//   in:  {t: 'run', envs, level, policy, brain?, seed}   keep playing hunts until told to stop
//        {t: 'stop'}
//        {t: 'check', seed, level, policy, brain?, steps}   one hunt's worth from a seed; answers with a hash of every
//                                                   observation and reward, to show the same seed plays the same
//        {t: 'bench', seeds, level, policy, brain?}   whole hunts from these seeds, one after another
//        {t: 'gather', seeds, levels, decisions}    the scripted robot hunting: what it sensed and what it did
//        {t: 'coach', brain, seeds, levels, decisions}   the brain hunting, the scripted robot saying what it would
//                                                   have done (env.js coach): learning from these is DAgger
//        {t: 'train', obs, tgt, n, test, epochs, lr, hidden, seed, batch, init?}   teach a brain to copy those
//                                                   (init: a saved brain to carry on from)
//   practice (RL: PPO, the brain trying things and keeping what brings flies):
//        {t: 'rollout', policy, value, envs, steps, level, mix, mixW, seed, gamma, lam, shape}   play on (the same hunts
//                                                   carry on from one rollout to the next), rolling each action
//        {t: 'learn', policy?, value?, data: [rollouts], bc?: {obs, tgt, n}, bcWeight, clip, epochs, batch, lr,
//                                                   ent}   one PPO update (the learner keeps its Adam state)
//        rollout's pref, prefK: a model of what the player likes (below), and how much its say adds to each decision
//        {t: 'prefs', pairs: [{a, na, b, nb, y}], epochs, hidden, seed}   learn what the player likes from their picks
//                                                   (the brains page): a, b: each clip's features, row by row
//   policy: 'scripted' (bots.js) | 'steady' (it, under a brain's limits: env.js) | 'random' | 'brain' (brain: a saved brain, YS.Brain.save)
//   out: {t: 'stats', decisions, simSecs, episodes, epSecs, caught, gold, falls, flings, flips, starved, leaps, wallMs}
//        (the per-hunt counts, and epSecs, only from hunts that have finished)
//        {t: 'checked', hash, steps, caught, reward}
//        {t: 'hunt', seed, caught, gold, secs, starved, reward, falls, flings, flips, leaps, pounces, wild, webs, turn}   one per bench seed
//        {t: 'gathered', obs, tgt, n, caught, secs}   (Float32Arrays, handed over; caught, secs: the brain's, coached)
//        {t: 'epoch', epoch, train, test, heads}   {t: 'brain', brain, heads}
//        {t: 'rolled', n, X, raw, logp, adv, ret, hunts: [{level, caught, gold, secs, starved, falls, flings, flips,
//                                                   leaps, reward, shaped, liked}]}
//        {t: 'learned', policy, value, kl, clipped, vloss, entropy, std, bc}
//        {t: 'prefs', model, acc, testAcc, tested, n}
(function () {
  const ENV = YS.ENV, H = YS.HUNTER, N_IN = H.INPUTS, N_OUT = H.ACT.length;
  // a random pilot that holds each choice a little while (pure noise would only jitter on the spot)
  function randomPolicy(seed) {
    const r = YS.seeded(seed ^ 0x5eed), a = { move: [0, 0], look: [0, 0], sneak: false, leap: false };
    return () => {
      if (r() < 0.15) a.move = [r() * 2 - 1, r() * 2 - 1];
      if (r() < 0.3) a.look = [(r() - 0.5) * 0.8, (r() - 0.5) * 0.2];
      a.sneak = r() < 0.2; if (r() < 0.12) a.leap = !a.leap;
      return { ...a, glue: r() < 0.01, snip: r() < 0.01 };
    };
  }
  let net = null, netJson = null; // the brain being tried (kept between messages that bring the same one)
  const brainOf = j => { if (j !== netJson) { net = YS.Brain.load(j); netJson = j; } return net; };
  // a hunt from a seed, and who plays it: -> {obs, act(obs) -> action or null (the scripted robot drives itself)}
  function start(env, seed, level, m) {
    const obs = env.reset(seed, level);
    if (m.policy === 'scripted' || m.policy === 'steady') { YS.ClimbEnv.scripted(env, undefined, { steady: m.policy === 'steady' }); return { obs, act: () => null }; }
    if (m.policy === 'brain') {
      const b = brainOf(m.brain), r = YS.seeded(seed ^ 0xb7a1);
      if (!m.sample) { const p = YS.Hunter.player(b); return { obs, act: o => p.act(o) }; }
      // rolling its actions, as in practice (the memory keeps what it meant)
      const mind = YS.Hunter.mind(), ls = b.meta.std || YS.Hunter.std();
      return { obs, act: o => { const x = mind.see(o), out = YS.Brain.forward(b, x), s = YS.Hunter.sample(out, ls, r); mind.did(YS.Hunter.meant(out, s.raw)); return YS.Hunter.action(s.raw); } };
    }
    const f = randomPolicy(seed); return { obs, act: () => f() };
  }
  const play = (e, p) => { const r = e.step(p.act(p.obs)); p.obs = r.obs; return r; };
  // FNV-1a over the bits of the numbers
  const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
  const mix = (h, x) => { f32[0] = x; return Math.imul(h ^ u32[0], 16777619) >>> 0; };

  let running = false;
  function run(m) {
    running = true;
    const envs = [], ps = [];
    let seed = m.seed >>> 0;
    for (let i = 0; i < m.envs; i++) { const e = YS.ClimbEnv(); ps.push(start(e, seed++, m.level, m)); envs.push(e); }
    const s = { t: 'stats', decisions: 0, simSecs: 0, episodes: 0, epSecs: 0, caught: 0, gold: 0, falls: 0, flings: 0, flips: 0, starved: 0, leaps: 0, wallMs: 0 };
    const zero = () => { for (const k in s) if (k !== 't') s[k] = 0; };
    // in slices of about 200 ms, so a 'stop' gets heard
    const slice = () => {
      if (!running) return;
      const t0 = performance.now();
      while (performance.now() - t0 < 200) {
        for (let i = 0; i < envs.length; i++) {
          const e = envs[i], r = play(e, ps[i]);
          s.decisions++; s.simSecs += ENV.DT * ENV.REPEAT;
          if (r.done) {
            const f = r.info; s.episodes++; s.epSecs += f.steps * ENV.DT * ENV.REPEAT; s.caught += f.caught; s.gold += f.gold; s.falls += f.falls; s.flings += f.flings; s.flips += f.flips; s.leaps += f.leaps;
            if (!f.truncated) s.starved++;
            ps[i] = start(e, seed++, m.level, m);
          }
        }
      }
      s.wallMs = performance.now() - t0;
      postMessage(s); zero();
      setTimeout(slice, 0);
    };
    slice();
  }
  function check(m) {
    const e = YS.ClimbEnv(), p = start(e, m.seed, m.level, m);
    let h = 2166136261, total = 0, steps = 0, r;
    for (; steps < m.steps; steps++) {
      r = play(e, p);
      for (const x of r.obs) h = mix(h, x);
      h = mix(h, r.reward); total += r.reward;
      if (r.done) break;
    }
    const q = e.d.sp.p; for (const x of q) h = mix(h, x);
    postMessage({ t: 'checked', hash: h.toString(16).padStart(8, '0'), steps, caught: e.info.caught, reward: +total.toFixed(3) });
  }
  function bench(m) {
    for (const seed of m.seeds) {
      const e = YS.ClimbEnv(), p = start(e, seed, m.level, m);
      let r, reward = 0;
      do { r = play(e, p); reward += r.reward; } while (!r.done);
      const f = r.info;
      postMessage({ t: 'hunt', seed, caught: f.caught, gold: f.gold, secs: e.t, starved: !f.truncated, reward: +reward.toFixed(3), falls: f.falls, flings: f.flings, flips: f.flips, leaps: f.leaps, pounces: f.pounces, wild: f.wild, webs: f.webs, turn: +f.turn.toFixed(2) });
    }
  }

  // ---- learning by copying ----
  // the scripted robot hunting at each level in turn: what it sensed before each decision, and what it then did
  function gather(m) {
    const obs = new Float32Array(m.decisions * N_IN), tgt = new Float32Array(m.decisions * N_OUT);
    let n = 0, k = 0;
    while (n < m.decisions) {
      const e = YS.ClimbEnv(), level = m.levels[k % m.levels.length], seed = m.seeds[k % m.seeds.length] + 1000 * Math.floor(k / m.seeds.length); k++;
      let o = e.reset(seed, level), r; YS.ClimbEnv.scripted(e, undefined, { steady: m.steady !== false });
      const mind = YS.Hunter.mind();
      do {
        obs.set(mind.see(o), n * N_IN);
        r = e.step(null);
        tgt.set(YS.Hunter.target(r.info.act), n * N_OUT); n++;
        mind.did(r.info.act); // what it was made to do (as the brain would know of its own)
        o = r.obs;
      } while (!r.done && n < m.decisions);
    }
    postMessage({ t: 'gathered', obs, tgt, n }, [obs.buffer, tgt.buffer]);
  }
  function coach(m) {
    const b = brainOf(m.brain), obs = new Float32Array(m.decisions * N_IN), tgt = new Float32Array(m.decisions * N_OUT);
    let n = 0, k = 0, caught = 0, secs = 0;
    while (n < m.decisions) {
      const e = YS.ClimbEnv(), level = m.levels[k % m.levels.length], seed = m.seeds[k % m.seeds.length] + 1000 * Math.floor(k / m.seeds.length); k++;
      let o = e.reset(seed, level), r; const c = YS.ClimbEnv.coach(e), mind = YS.Hunter.mind();
      do {
        const x = mind.see(o), a = YS.Hunter.decide(b, x);
        obs.set(x, n * N_IN); mind.did(a);
        r = e.step(a);
        tgt.set(YS.Hunter.target(c.said()), n * N_OUT); n++;
        o = r.obs;
      } while (!r.done && n < m.decisions);
      caught += r.info.caught; secs += e.t;
    }
    postMessage({ t: 'gathered', obs, tgt, n, caught, secs }, [obs.buffer, tgt.buffer]);
  }
  // how well a brain copies, on examples it never learned from: for the numbers, how far off (and how much of their
  // spread it gets: R²); for the yes/no ones, how often it says yes against how often it should, and how many of
  // the real yeses it catches
  function heads(b, obs, tgt, from, to) {
    const C = H.CONT, n = to - from, sum = new Float64Array(N_OUT * 6);
    const x = new Float32Array(N_IN);
    for (let i = from; i < to; i++) {
      for (let j = 0; j < N_IN; j++) x[j] = obs[i * N_IN + j];
      const o = YS.Brain.forward(b, x);
      for (let j = 0; j < N_OUT; j++) {
        const t = tgt[i * N_OUT + j], S = j * 6;
        if (j < C) { const y = Math.max(-1, Math.min(1, o[j])); sum[S] += (y - t) ** 2; sum[S + 1] += t; sum[S + 2] += t * t; sum[S + 3] += Math.abs(y); sum[S + 4] += Math.abs(t); }
        else { const yes = o[j] > 0; sum[S] += yes === (t > 0.5) ? 1 : 0; sum[S + 1] += t; sum[S + 2] += yes ? 1 : 0; sum[S + 3] += yes && t > 0.5 ? 1 : 0; }
      }
    }
    return H.ACT.map((k, j) => {
      const S = j * 6;
      if (j < C) { const mean = sum[S + 1] / n, varT = sum[S + 2] / n - mean * mean; return { k, err: Math.sqrt(sum[S] / n), r2: varT > 1e-9 ? 1 - sum[S] / n / varT : 0, brain: sum[S + 3] / n, real: sum[S + 4] / n }; }
      return { k, acc: sum[S] / n, real: sum[S + 1] / n, brain: sum[S + 2] / n, caught: sum[S + 1] ? sum[S + 3] / sum[S + 1] : null };
    });
  }
  function train(m) {
    const obs = m.obs, tgt = m.tgt, N = m.n, test = Math.max(1, Math.floor(N * (m.test || 0.1)));
    // the last `test` examples are kept out of learning, to see how it does on what it hasn't seen
    const learnN = N - test, b = m.init ? YS.Brain.load(m.init) : YS.Hunter.create(m.seed || 1, m.hidden || H.HIDDEN);
    // rare presses count for more (up to 5 times), so "never web" isn't the easy answer. Not the held ones (leap,
    // sneak): there what matters is when to let go, and weighing the yeses up teaches it to hold on too long
    const pos = H.ACT.slice(H.CONT).map((k, i) => { if (k === 'leap' || k === 'sneak') return 1; let y = 0; for (let q = 0; q < learnN; q++) y += tgt[q * N_OUT + H.CONT + i] > 0.5; return y ? Math.max(1, Math.min(5, (learnN - y) / y)) : 1; });
    // each number counts by how much it varies (its error as a share of its spread), up to 20 times
    const cont = Array.from({ length: H.CONT }, (_, i) => { let s = 0, s2 = 0; for (let q = 0; q < learnN; q++) { const v = tgt[q * N_OUT + i]; s += v; s2 += v * v; } const varT = s2 / learnN - (s / learnN) ** 2; return varT > 1e-6 ? Math.min(20, 0.1 / varT) : 1; });
    const loss = YS.Hunter.loss({ pos, cont }), T = YS.Brain.trainer(b, { lr: m.lr || 1e-3, decay: 1e-5 });
    const r = YS.seeded(m.seed || 1), order = Uint32Array.from({ length: learnN }, (_, i) => i), batch = m.batch || 64;
    const x = new Float32Array(N_IN), y = new Float32Array(N_OUT);
    const lossOn = (from, to) => { let L = 0; const xx = new Float32Array(N_IN), yy = new Float32Array(N_OUT); for (let i = from; i < to; i++) { xx.set(obs.subarray(i * N_IN, (i + 1) * N_IN)); yy.set(tgt.subarray(i * N_OUT, (i + 1) * N_OUT)); L += loss(YS.Brain.forward(b, xx), yy).loss; } return L / (to - from); };
    for (let ep = 1; ep <= m.epochs; ep++) {
      for (let i = learnN - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
      let L = 0;
      for (let i = 0; i < learnN; i++) {
        const k = order[i];
        x.set(obs.subarray(k * N_IN, (k + 1) * N_IN)); y.set(tgt.subarray(k * N_OUT, (k + 1) * N_OUT));
        L += T.add(x, out => loss(out, y));
        if ((i + 1) % batch === 0) T.step();
      }
      T.step();
      postMessage({ t: 'epoch', epoch: ep, train: L / learnN, test: lossOn(learnN, N), heads: heads(b, obs, tgt, learnN, N) });
    }
    b.meta = { ...b.meta, examples: learnN, epochs: (m.init && b.meta.epochs || 0) + m.epochs, from: m.from || 'scripted' };
    postMessage({ t: 'brain', brain: YS.Brain.save(b), heads: heads(b, obs, tgt, learnN, N) });
  }

  // ---- practice (RL): PPO ----
  // A little reward for having prey in front, nearer and more nearly straight ahead, given as the change in it
  // (gamma * after - before): a potential, so going round in circles near a fly earns nothing overall.
  // Prey is a fly (or golden one) that sits still, or is stuck in silk: one it can catch. Any of the front eyes' three
  // things counts, the best of them. (Until 2026-12-12 it was only the first thing seen, sitting or buzzing: watching
  // a fly buzz past paid as much as watching one that had landed, which only a sitting fly is worth)
  const SLOT = 1 + YS.SENSES.KINDS.length + 5, SEEN = 0, YAW = SLOT - 5, DIST = SLOT - 3, MOVING = SLOT - 2, STUCK = SLOT - 1;
  // (m.still === false: the old way, the first thing seen, sitting or not, to compare with)
  let oldWay = false;
  const potential = v => {
    if (oldWay) return v[SEEN] > 0 && (v[1] > 0 || v[2] > 0) ? (1 - Math.min(1, v[DIST] / 1.5)) * (1 - 0.5 * Math.min(1, Math.abs(v[YAW]))) : 0;
    let best = 0;
    for (let j = 0; j < YS.SENSES.FRONT_N; j++) {
      const o = j * SLOT;
      if (!(v[o + SEEN] > 0 && (v[o + 1] > 0 || v[o + 2] > 0) && (!(v[o + MOVING] > 0) || v[o + STUCK] > 0))) continue;
      best = Math.max(best, (1 - Math.min(1, v[o + DIST] / 1.5)) * (1 - 0.5 * Math.min(1, Math.abs(v[o + YAW]))));
    }
    return best;
  };
  const FIDGET = { WILD: ENV.WILD, WEB: ENV.WEB, TURN: ENV.TURN };
  let hunts = null; // the rollout worker's hunts, carried on between rollouts: {e, mind, x (inputs now), level, shaped, reward}
  function rollout(m) {
    if (m.pounce !== undefined) ENV.POUNCE = m.pounce; // (the gym can try other sizes)
    // the fidget dings, as a share of their sizes (0: none, as before 2026-12-12), and the old prey hint, to compare
    const fz = m.fidget ?? 1; ENV.WILD = FIDGET.WILD * fz; ENV.WEB = FIDGET.WEB * fz; ENV.TURN = FIDGET.TURN * fz;
    oldWay = m.still === false;
    const pol = YS.Brain.load(m.policy), val = YS.Brain.load(m.value), logStd = pol.meta.std || YS.Hunter.std();
    const r = YS.seeded(m.seed), T = m.steps, K = m.envs, n = T * K, g = m.gamma, lam = m.lam, k = m.shape || 0;
    // (now and then an easier level: by m.mixW, the share each gets, or evenly)
    const lower = () => { const w = m.mixW; if (!w || w.length !== m.level) return Math.floor(r() * m.level); let x = r() * w.reduce((a, b) => a + b, 0); for (let L = 0; L < w.length; L++) if ((x -= w[L]) < 0) return L; return w.length - 1; };
    const pick = () => m.level > 0 && r() < m.mix ? lower() : m.level;
    const fresh = h => { h.level = pick(); h.x = h.mind.see(h.e.reset(Math.floor(r() * 2 ** 31), h.level)).slice(); h.reward = 0; h.shaped = 0; h.liked = 0; };
    // what the player likes (their picks): its say on each decision, at most prefK either way
    const pref = m.pref ? YS.Brain.load(m.pref) : null, prefK = m.prefK || 0, fx = new Float32Array(N_SENSES + N_OUT);
    if (!hunts || hunts.length !== K) hunts = Array.from({ length: K }, () => { const h = { e: YS.ClimbEnv(), mind: YS.Hunter.mind() }; fresh(h); return h; });
    // a hunt left over from before at a level now off the menu starts again
    for (const h of hunts) if (h.level > m.level) { h.mind.reset(); fresh(h); }
    const X = new Float32Array(n * N_IN), raw = new Float32Array(n * N_OUT), logp = new Float32Array(n), rew = new Float32Array(n), v = new Float32Array(n), stop = new Uint8Array(n), nextV = new Float32Array(n);
    const out = [];
    for (let t = 0; t < T; t++) for (let j = 0; j < K; j++) {
      const h = hunts[j], i = j * T + t; // laid out hunt by hunt, so each one's steps are in order
      X.set(h.x, i * N_IN);
      const o = YS.Brain.forward(pol, h.x), s = YS.Hunter.sample(o, logStd, r), a = YS.Hunter.action(s.raw);
      raw.set(s.raw, i * N_OUT); logp[i] = s.logp; v[i] = YS.Brain.forward(val, h.x)[0];
      const phi = potential(h.x), st = h.e.step(a);
      const liked = pref ? prefK * Math.tanh(YS.Brain.forward(pref, features(h.x, st.info.act, fx))[0]) : 0;
      h.mind.did(YS.Hunter.meant(o, s.raw));
      const xn = h.mind.see(st.obs).slice(), phiN = st.done ? 0 : potential(xn);
      const shaped = k * (g * phiN - phi);
      rew[i] = st.reward + shaped + liked; h.reward += st.reward; h.shaped += shaped; h.liked += liked;
      if (st.done) {
        const f = st.info;
        out.push({ level: h.level, caught: f.caught, gold: f.gold, secs: h.e.t, starved: !f.truncated, falls: f.falls, flings: f.flings, flips: f.flips, leaps: f.leaps, pounces: f.pounces, wild: f.wild, webs: f.webs, turn: f.turn, reward: +h.reward.toFixed(3), shaped: +h.shaped.toFixed(3), liked: +h.liked.toFixed(3) });
        // ran out of energy: the end. Out of time: not the spider's doing, so what it would have gone on to get counts
        stop[i] = 1; nextV[i] = f.truncated ? YS.Brain.forward(val, xn)[0] : 0;
        h.mind.reset(); fresh(h);
      } else h.x = xn;
    }
    // what each hunt's last state is worth, to finish the sums with
    const tail = hunts.map(h => YS.Brain.forward(val, h.x)[0]);
    // GAE: how much better each action did than the brain expected, looking ahead with fading weight
    const adv = new Float32Array(n), ret = new Float32Array(n);
    for (let j = 0; j < K; j++) {
      let A = 0;
      for (let t = T - 1; t >= 0; t--) {
        const i = j * T + t, vn = stop[i] ? nextV[i] : t === T - 1 ? tail[j] : v[i + 1];
        const delta = rew[i] + g * vn - v[i];
        A = delta + (stop[i] ? 0 : g * lam * A);
        adv[i] = A; ret[i] = A + v[i];
      }
    }
    // and the hunts still going, so far (the gym's flies a minute counts them too: see practise)
    const going = hunts.map(h => ({ level: h.level, caught: h.e.info.caught, secs: h.e.t }));
    postMessage({ t: 'rolled', n, X, raw, logp, adv, ret, hunts: out, going }, [X.buffer, raw.buffer, logp.buffer, adv.buffer, ret.buffer]);
  }

  // the learner: one PPO update on everything the rollouts brought back. It keeps both brains and their Adam state.
  // Each batch is shared out: the roller workers (idle while it learns) each work out the nudges for a share of its
  // examples (helpers, below), the learner the last share, and it adds them up and steps as it would have alone. Alone,
  // it was three quarters of a lesson at level 13 (12 s learning, one core, against 4.5 s hunting on seven)
  let L = null, helpers = [];
  const flat = net => { const f = new Float32Array(YS.Brain.count(net)); let o = 0; for (const l of net.layers) { f.set(l.W, o); o += l.W.length; f.set(l.b, o); o += l.b.length; } return f; };
  const unflat = (net, f) => { let o = 0; for (const l of net.layers) { l.W.set(f.subarray(o, o += l.W.length)); l.b.set(f.subarray(o, o += l.b.length)); } };
  // one share of a batch: its examples' nudges added to the trainers (S.tp, S.tv), and what it saw of them
  function share(S, idx, bcIdx, o) {
    const C = H.CONT, { X, raw, old, adv, ret, logStd } = S, x = S.x || (S.x = new Float32Array(N_IN));
    const st = { kl: 0, n: 0, clipped: 0, vloss: 0, cnt: 0, bcL: 0, bcN: 0, gStd: new Float64Array(C) };
    for (const i of idx) {
      x.set(X.subarray(i * N_IN, (i + 1) * N_IN));
      const a = raw.subarray(i * N_OUT, (i + 1) * N_OUT), A = adv[i];
      if (!o.warm) S.tp.add(x, out => {
        const lp = YS.Hunter.logp(out, a, logStd), ratio = Math.exp(lp - old[i]);
        st.kl += old[i] - lp; st.n++;
        const cut = (A > 0 && ratio > 1 + o.eps) || (A < 0 && ratio < 1 - o.eps);
        if (cut) st.clipped++;
        const w = cut ? 0 : -A * ratio, d = new Float32Array(N_OUT); // dLoss/dlogp, then on through logp
        for (let k = 0; k < C; k++) {
          const s2 = Math.exp(2 * logStd[k]), e = a[k] - out[k];
          d[k] = w * e / s2 + 0.05 * (out[k] - Math.max(-1.2, Math.min(1.2, out[k]))); // and keep the middles near -1..1
          st.gStd[k] += w * (e * e / s2 - 1) - (o.ent || 0);
        }
        for (let k = C; k < N_OUT; k++) {
          const p = 1 / (1 + Math.exp(-out[k]));
          d[k] = w * (a[k] - p) + (o.ent || 0) * out[k] * p * (1 - p); // the coin's entropy, kept up a little
        }
        d.loss = 0; return d;
      });
      S.tv.add(x, out => { const e = out[0] - ret[i]; st.vloss += 0.5 * e * e; st.cnt++; const d = new Float32Array(1); d[0] = e; d.loss = 0; return d; });
    }
    // early on, also copy the scripted robot a little (so practice doesn't wipe out how it learned to move)
    if (bcIdx && bcIdx.length) {
      const bc = S.bc, bx = S.bx || (S.bx = new Float32Array(N_IN)), by = S.by || (S.by = new Float32Array(N_OUT)), bcLoss = S.bcLoss || (S.bcLoss = YS.Hunter.loss({}));
      for (const i of bcIdx) {
        bx.set(bc.obs.subarray(i * N_IN, (i + 1) * N_IN)); by.set(bc.tgt.subarray(i * N_OUT, (i + 1) * N_OUT));
        st.bcL += S.tp.add(bx, out => { const d = bcLoss(out, by); for (let k = 0; k < N_OUT; k++) d[k] *= o.bcWeight * 4; return d; }); st.bcN++;
      }
    }
    return st;
  }
  // a helper (a roller worker, between its rollouts): the learner sends it the lesson's examples once, then for each
  // batch the brains as they are and its share; it sends back its nudges, summed
  function helpWith(port) {
    const S = {};
    port.onmessage = ({ data: m }) => {
      if (m.t === 'data') { Object.assign(S, { X: m.X, raw: m.raw, old: m.old, adv: m.adv, ret: m.ret }); if (m.bc) S.bc = m.bc; return; }
      const same = (net, sizes) => net && net.sizes.join() === sizes.join();
      if (!same(S.pol, m.ps)) { S.pol = YS.Brain.create({ sizes: m.ps }); S.tp = YS.Brain.trainer(S.pol); }
      if (!same(S.val, m.vs)) { S.val = YS.Brain.create({ sizes: m.vs }); S.tv = YS.Brain.trainer(S.val); }
      unflat(S.pol, m.pp); unflat(S.val, m.vp); S.logStd = m.logStd;
      const st = share(S, m.idx, m.bcIdx, m.o), gp = S.tp.take(), gv = S.tv.take();
      port.postMessage({ st, gp, gv }, [gp.sum.buffer, gv.sum.buffer]);
    };
  }
  const askPort = (p, m) => new Promise(ok => { p.onmessage = ({ data }) => ok(data); p.postMessage(m); });
  async function learn(m) {
    if (m.policy || !L) { // (a brain sent again: coached, or grown. The scripted robot's examples stay)
      const pol = YS.Brain.load(m.policy), val = YS.Brain.load(m.value), bc0 = L && L.bc;
      L = { pol, val, logStd: Float64Array.from(pol.meta.std || YS.Hunter.std()), sm: new Float64Array(H.CONT), sv: new Float64Array(H.CONT), st: 0,
        tp: YS.Brain.trainer(pol, { lr: m.lr, clip: 1 }), tv: YS.Brain.trainer(val, { lr: m.lrV || 1e-3, clip: 5 }) };
      if (bc0) L.bc = bc0;
    }
    if (m.lr) L.tp.lr = m.lr; // (each lesson's: practice turns it down as it goes)
    const { pol, val, logStd } = L, C = H.CONT, eps = m.clip || 0.2;
    const parts = m.data, n = parts.reduce((a, d) => a + d.n, 0);
    const X = new Float32Array(n * N_IN), raw = new Float32Array(n * N_OUT), old = new Float32Array(n), adv = new Float32Array(n), ret = new Float32Array(n);
    let o = 0; for (const d of parts) { X.set(d.X, o * N_IN); raw.set(d.raw, o * N_OUT); old.set(d.logp, o); adv.set(d.adv, o); ret.set(d.ret, o); o += d.n; }
    // advantages as a share of their spread, so one update is the same size whatever the rewards
    let mu = 0, sd = 0; for (const a of adv) mu += a; mu /= n; for (const a of adv) sd += (a - mu) ** 2; sd = Math.sqrt(sd / n) + 1e-8;
    for (let i = 0; i < n; i++) adv[i] = (adv[i] - mu) / sd;
    const r = YS.seeded(m.seed || 1), order = Uint32Array.from({ length: n }, (_, i) => i), B = m.batch || 512;
    const newBc = !!m.bc; if (m.bc) L.bc = m.bc; // the scripted robot's examples come once, and stay
    const bc = L.bc && m.bcWeight > 0 && !m.warm ? L.bc : null;
    const hs = m.alone ? [] : helpers, S = { X, raw, old, adv, ret, logStd, bc: L.bc, tp: L.tp, tv: L.tv };
    for (const p of hs) p.postMessage({ t: 'data', X, raw, old, adv, ret, bc: newBc || !p.hasBc ? L.bc : undefined }), p.hasBc = p.hasBc || !!L.bc;
    const opt = { warm: !!m.warm, eps, ent: m.ent || 0, bcWeight: m.bcWeight };
    let kl = 0, clipped = 0, vloss = 0, cnt = 0, bcL = 0, bcN = 0;
    for (let ep = 0; ep < (m.epochs || 4); ep++) {
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
      let epKl = 0, epN = 0;
      for (let b0 = 0; b0 < n; b0 += B) {
        const b1 = Math.min(n, b0 + B), idx = order.subarray(b0, b1);
        const bcIdx = bc ? Uint32Array.from({ length: Math.round((b1 - b0) / 4) }, () => Math.floor(r() * bc.n)) : null;
        // the shares: one for each helper and one for the learner (the last)
        const k = hs.length + 1, cut = (a, j) => a && a.slice(Math.floor(a.length * j / k), Math.floor(a.length * (j + 1) / k));
        const got = hs.length ? (() => { const pp = flat(pol), vp = flat(val), ls = Array.from(logStd);
          return Promise.all(hs.map((p, j) => askPort(p, { t: 'share', ps: pol.sizes, vs: val.sizes, pp, vp, logStd: ls, idx: cut(idx, j), bcIdx: cut(bcIdx, j), o: opt }))); })() : null;
        const mine = share(S, hs.length ? cut(idx, k - 1) : idx, hs.length ? cut(bcIdx, k - 1) : bcIdx, opt);
        const all = [{ st: mine }, ...(got ? await got : [])], gStd = new Float64Array(C);
        for (const { st, gp, gv } of all) {
          if (gp && gp.count) L.tp.absorb(gp.sum, gp.count);
          if (gv && gv.count) L.tv.absorb(gv.sum, gv.count);
          epKl += st.kl; epN += st.n; clipped += st.clipped; vloss += st.vloss; cnt += st.cnt; bcL += st.bcL; bcN += st.bcN;
          for (let q = 0; q < C; q++) gStd[q] += st.gStd[q];
        }
        if (!m.warm) L.tp.step(); L.tv.step();
        // the bell curves' widths: Adam by hand, four numbers
        if (!m.warm) L.st++;
        if (!m.warm) for (let k = 0; k < C; k++) {
          const gk = gStd[k] / (b1 - b0);
          L.sm[k] = 0.9 * L.sm[k] + 0.1 * gk; L.sv[k] = 0.999 * L.sv[k] + 0.001 * gk * gk;
          logStd[k] -= (m.lr || 3e-4) * (L.sm[k] / (1 - 0.9 ** L.st)) / (Math.sqrt(L.sv[k] / (1 - 0.999 ** L.st)) + 1e-8);
          logStd[k] = Math.max(Math.log(0.03), Math.min(Math.log(1), logStd[k]));
        }
      }
      kl = epN ? epKl / epN : 0;
      if (kl > (m.maxKl || 0.03)) break; // it has moved far enough from the brain that played: stop here
    }
    // how sure it is: the coins' entropy, on what was played
    const x = new Float32Array(N_IN); let ent = 0; const ss = Math.min(n, 2000);
    for (let q = 0; q < ss; q++) { x.set(X.subarray(q * N_IN, (q + 1) * N_IN)); const out = YS.Brain.forward(pol, x); for (let k = C; k < N_OUT; k++) { const p = 1 / (1 + Math.exp(-out[k])); ent -= p * Math.log(p + 1e-9) + (1 - p) * Math.log(1 - p + 1e-9); } }
    pol.meta = { ...pol.meta, std: Array.from(logStd, v => +v.toFixed(4)) };
    postMessage({ t: 'learned', policy: YS.Brain.save(pol), value: YS.Brain.save(val), kl: +kl.toFixed(4), clipped: +(clipped / Math.max(1, cnt)).toFixed(3), vloss: +(vloss / Math.max(1, cnt)).toFixed(3), entropy: +(ent / ss).toFixed(3), std: Array.from(logStd, v => +Math.exp(v).toFixed(3)), bc: bcN ? +(bcL / bcN).toFixed(3) : null });
  }

  // ---- what the player likes: their picks (the brains page) ----
  // The features of one decision: what the spider sensed (as a recording keeps it: -1..1 in 255 steps) and what it did
  // (YS.Hunter.target). The model: a small brain scoring each decision; a clip's score is its decisions' mean, and
  // the odds the player picks one clip over the other are the logistic of the difference (Bradley-Terry). Taught on
  // the picks, then shifted and scaled so its scores average 0 with a spread of 1 (practice adds prefK x tanh of it)
  const N_SENSES = YS.SENSES.size;
  function features(x, act, out) {
    for (let q = 0; q < N_SENSES; q++) out[q] = Math.round(Math.max(-1, Math.min(1, x[q])) * 127) / 127;
    out.set(YS.Hunter.target(act), N_SENSES);
    return out;
  }
  function prefs(m) {
    const F = N_SENSES + N_OUT, pairs = m.pairs, net = YS.Brain.create({ sizes: [F, ...(m.hidden || [16]), 1], seed: m.seed || 1 });
    const T = YS.Brain.trainer(net, { lr: m.lr || 1e-3, decay: m.decay ?? 1e-3 }), x = new Float32Array(F), r = YS.seeded(m.seed || 1);
    // the last fifth are kept back (once there are enough) to see whether it has learned the player's taste, not the picks
    const tested = pairs.length >= 10 ? Math.round(pairs.length / 5) : 0, learnN = pairs.length - tested;
    const score = (rows, n) => { let s = 0; for (let i = 0; i < n; i++) { x.set(rows.subarray(i * F, (i + 1) * F)); s += YS.Brain.forward(net, x)[0]; } return s / n; };
    const odds = p => 1 / (1 + Math.exp(-(score(p.a, p.na) - score(p.b, p.nb))));
    const acc = (from, to) => { let ok = 0, n = 0; for (let k = from; k < to; k++) { const p = pairs[k]; if (p.y === 0.5) continue; n++; if ((odds(p) > 0.5) === (p.y === 1)) ok++; } return n ? ok / n : null; };
    const order = Array.from({ length: learnN }, (_, i) => i), g = new Float32Array(1);
    for (let ep = 0; ep < (m.epochs || 20); ep++) {
      for (let i = learnN - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      order.forEach((k, i) => {
        const p = pairs[k], d = odds(p) - p.y; // how the loss changes with the first clip's score (minus, the second's)
        for (const [rows, n, sign] of [[p.a, p.na, 1], [p.b, p.nb, -1]]) for (let q = 0; q < n; q++) {
          x.set(rows.subarray(q * F, (q + 1) * F)); g[0] = sign * d; T.add(x, () => g);
        }
        if ((i + 1) % 4 === 0) T.step();
      });
      T.step();
    }
    // its scores, shifted and scaled to mean 0, spread 1 (over every decision in the picks)
    let s1 = 0, s2 = 0, n = 0;
    for (const p of pairs) for (const [rows, k] of [[p.a, p.na], [p.b, p.nb]]) for (let q = 0; q < k; q++) { x.set(rows.subarray(q * F, (q + 1) * F)); const v = YS.Brain.forward(net, x)[0]; s1 += v; s2 += v * v; n++; }
    const mu = s1 / n, sd = Math.sqrt(Math.max(1e-6, s2 / n - mu * mu)), last = net.layers[net.layers.length - 1];
    for (let q = 0; q < last.W.length; q++) last.W[q] /= sd;
    last.b[0] = (last.b[0] - mu) / sd;
    postMessage({ t: 'prefs', model: YS.Brain.save(net, { kind: 'likes' }), acc: acc(0, learnN), testAcc: acc(learnN, pairs.length), tested, n: pairs.length });
  }

  onmessage = ({ data: m }) => {
    if (m.t === 'bench') bench(m);
    else if (m.t === 'run') run(m);
    else if (m.t === 'stop') running = false;
    else if (m.t === 'check') check(m);
    else if (m.t === 'gather') gather(m);
    else if (m.t === 'coach') coach(m);
    else if (m.t === 'rollout') rollout(m);
    else if (m.t === 'learn') learn(m);
    else if (m.t === 'helper') helpWith(m.port); // (a roller, lent to the learner: see learn)
    else if (m.t === 'helpers') helpers = m.ports;
    else if (m.t === 'train') train(m);
    else if (m.t === 'prefs') prefs(m);
  };
})();
