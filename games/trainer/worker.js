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
//   policy: 'scripted' (bots.js) | 'steady' (it, under a brain's limits: env.js) | 'random' | 'brain' (brain: a saved brain, YS.Brain.save)
//   out: {t: 'stats', decisions, simSecs, episodes, epSecs, caught, gold, falls, flings, flips, starved, leaps, wallMs}
//        (the per-hunt counts, and epSecs, only from hunts that have finished)
//        {t: 'checked', hash, steps, caught, reward}
//        {t: 'hunt', seed, caught, gold, secs, starved, reward, falls, flings, flips, leaps}   one per bench seed
//        {t: 'gathered', obs, tgt, n, caught, secs}   (Float32Arrays, handed over; caught, secs: the brain's, coached)
//        {t: 'epoch', epoch, train, test, heads}   {t: 'brain', brain, heads}
(function () {
  const ENV = YS.ENV, H = YS.HUNTER, N_IN = YS.SENSES.size, N_OUT = H.ACT.length;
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
    if (m.policy === 'brain') { const b = brainOf(m.brain), r = YS.seeded(seed ^ 0xb7a1); return { obs, act: o => YS.Hunter.decide(b, o, { sample: !!m.sample, rnd: r }) }; }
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
      postMessage({ t: 'hunt', seed, caught: f.caught, gold: f.gold, secs: e.t, starved: !f.truncated, reward: +reward.toFixed(3), falls: f.falls, flings: f.flings, flips: f.flips, leaps: f.leaps });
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
      do {
        r = e.step(null);
        obs.set(o, n * N_IN); tgt.set(YS.Hunter.target(r.info.act), n * N_OUT); n++;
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
      let o = e.reset(seed, level), r; const c = YS.ClimbEnv.coach(e);
      do {
        r = e.step(YS.Hunter.decide(b, o));
        obs.set(o, n * N_IN); tgt.set(YS.Hunter.target(c.said()), n * N_OUT); n++;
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

  onmessage = ({ data: m }) => {
    if (m.t === 'bench') bench(m);
    else if (m.t === 'run') run(m);
    else if (m.t === 'stop') running = false;
    else if (m.t === 'check') check(m);
    else if (m.t === 'gather') gather(m);
    else if (m.t === 'coach') coach(m);
    else if (m.t === 'train') train(m);
  };
})();
