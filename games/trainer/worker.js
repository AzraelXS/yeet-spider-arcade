// trainer · worker: runs fly hunt envs (games/climb/env.js) as fast as it can, in a Web Worker. The page (game.js)
// starts several and adds up what they say. Messages:
//   in:  {t: 'run', envs, level, policy: 'random' | 'scripted', seed}   keep playing episodes until told to stop
//        {t: 'stop'}
//        {t: 'check', seed, level, policy, steps}   one episode's worth from a seed; answers with a hash of every
//                                                   observation and reward, to show the same seed plays the same
//        {t: 'bench', seeds, level, policy}   whole hunts from these seeds, one after another
//   out: {t: 'stats', decisions, simSecs, episodes, epSecs, caught, gold, falls, flings, flips, starved, leaps, wallMs}
//        (the per-hunt counts, and epSecs, only from hunts that have finished)
//        {t: 'checked', hash, steps, caught, reward}
//        {t: 'hunt', seed, caught, gold, secs, starved, reward, falls, flings, flips, leaps}   one per bench seed
(function () {
  const ENV = YS.ENV;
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
  function start(env, seed, level, policy) {
    env.reset(seed, level);
    return policy === 'scripted' ? (YS.ClimbEnv.scripted(env), () => null) : randomPolicy(seed);
  }
  // FNV-1a over the bits of the numbers
  const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
  const mix = (h, x) => { f32[0] = x; return Math.imul(h ^ u32[0], 16777619) >>> 0; };

  let running = false;
  function run(m) {
    running = true;
    const envs = [], acts = [];
    let seed = m.seed >>> 0;
    for (let i = 0; i < m.envs; i++) { const e = YS.ClimbEnv(); acts.push(start(e, seed++, m.level, m.policy)); envs.push(e); }
    const s = { t: 'stats', decisions: 0, simSecs: 0, episodes: 0, epSecs: 0, caught: 0, gold: 0, falls: 0, flings: 0, flips: 0, starved: 0, leaps: 0, wallMs: 0 };
    const zero = () => { for (const k in s) if (k !== 't') s[k] = 0; };
    // in slices of about 200 ms, so a 'stop' gets heard
    const slice = () => {
      if (!running) return;
      const t0 = performance.now();
      while (performance.now() - t0 < 200) {
        for (let i = 0; i < envs.length; i++) {
          const e = envs[i], r = e.step(acts[i]());
          s.decisions++; s.simSecs += ENV.DT * ENV.REPEAT;
          if (r.done) {
            const f = r.info; s.episodes++; s.epSecs += f.steps * ENV.DT * ENV.REPEAT; s.caught += f.caught; s.gold += f.gold; s.falls += f.falls; s.flings += f.flings; s.flips += f.flips; s.leaps += f.leaps;
            if (!f.truncated) s.starved++;
            acts[i] = start(e, seed++, m.level, m.policy);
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
    const e = YS.ClimbEnv(), act = start(e, m.seed, m.level, m.policy);
    let h = 2166136261, total = 0, steps = 0, r;
    for (; steps < m.steps; steps++) {
      r = e.step(act());
      for (const x of r.obs) h = mix(h, x);
      h = mix(h, r.reward); total += r.reward;
      if (r.done) break;
    }
    const p = e.d.sp.p; for (const x of p) h = mix(h, x);
    postMessage({ t: 'checked', hash: h.toString(16).padStart(8, '0'), steps, caught: e.info.caught, reward: +total.toFixed(3) });
  }
  function bench(m) {
    for (const seed of m.seeds) {
      const e = YS.ClimbEnv(), act = start(e, seed, m.level, m.policy);
      let r, reward = 0;
      do { r = e.step(act()); reward += r.reward; } while (!r.done);
      const f = r.info;
      postMessage({ t: 'hunt', seed, caught: f.caught, gold: f.gold, secs: e.t, starved: !f.truncated, reward: +reward.toFixed(3), falls: f.falls, flings: f.flings, flips: f.flips, leaps: f.leaps });
    }
  }
  onmessage = ({ data: m }) => {
    if (m.t === 'bench') bench(m);
    else if (m.t === 'run') run(m);
    else if (m.t === 'stop') running = false;
    else if (m.t === 'check') check(m);
  };
})();
