// climb · env: the fly hunt as a training ground for a robot's brain (a "gym" environment). No page, no drawing:
// one spider in its own match, stepped in fixed slices, seeing only its senses (senses.js) and acting only through
// the driver's verbs (driver.js), exactly as the robots in the live game do.
//   const env = YS.ClimbEnv({ level, noise })
//   let obs = env.reset(seed, level)                 obs: Float32Array(YS.SENSES.size), what the brain sees
//   const { obs, reward, done, info } = env.step(action)
// An action is held for one decision (YS.ENV.REPEAT frames of 1/60 s: a tenth of a second, a spider's
// glance-and-hold), in the same terms as a person's controls:
//   { move: [x, y],      walk right / ahead, -1..1 (on a line: y reels, x swings)
//     look: [yaw, pitch], turn the aim this much over the decision (radians, + right / + down; at most ±LOOK)
//     sneak, leap,        held: leap held is aiming (power builds for T.CHARGE s), let go to leap
//     glue, snip, light, fan }   a press (light and fan: the wall switch, at most one flip every FLIP_EVERY s)
// Energy (the robot's hunger meter; people don't have one): it drains, a catch fills it, and at 0 the episode is over.
// Rewards: a fly +1, a golden one +3, a long fall with no safety line -0.5, and a little for every tenth of a second
// it takes (-0.001). info counts what a brain might learn to game (flings off the fan, switch flips) for watching.
// Seeded: the same seed, level and actions give the same run, every time, on any machine running the same build.
(function (YS) {
  const { add, sub, mul, dot, len, norm, cross } = YS.math;
  const T = YS.CLIMB, L = T.L;
  const E = YS.ENV = {
    DT: 1 / 60, REPEAT: 6, LOOK: 0.6, FLIP_EVERY: 5,
    DRAIN: 1 / 90, MEAL: 0.5, GOLD_MEAL: 1, SECS: 300, // energy lasts 90 s from full; a fly brings back half
    CATCH: 1, GOLD: 3, FALL: -0.5, FALL_CM: 30, TICK: -0.001,
    // practice levels, easiest first (phase 4's curriculum moves a brain up them as it gets good)
    LEVELS: [
      { name: 'one still fly', flies: 1, near: [12, 30], calm: true },
      { name: 'flies sitting about', flies: 3, near: [15, 45] },
      { name: 'slow flies', pace: 0.5 },
      { name: 'flies', light: false },
      { name: 'flies and the lamp', light: true },
      { name: 'the whole kitchen', light: 'any', fan: 'any' },
    ],
  };

  YS.ClimbEnv = function (opt = {}) {
    const env = { match: null, d: null, rnd: null, level: 0, seed: 0, steps: 0, t: 0, energy: 1, info: null };
    let flipT = 0, fallFrom = null, inAir = false, lv = E.LEVELS[0];
    const meals = []; // flies caught this decision (true: a golden one)

    // a fly sitting still on the counter (or wherever the spider is), some way off in front-ish: practice levels
    function perch(fl, calm) {
      const d = env.d, sp = d.sp, M = env.match, r = env.rnd, [lo, hi] = lv.near;
      for (let i = 0; i < 30; i++) {
        const a = (r() - 0.5) * 2.4, dist = lo + r() * (hi - lo), h = norm(add(mul(d.aim.h, Math.cos(a)), mul(cross(d.aim.h, sp.up), Math.sin(a))));
        const s = M.sdf.onSurface(add(add(sp.p, mul(h, dist)), mul(sp.up, 2)));
        const at = add(s.p, mul(s.n, 0.12 * L));
        if (Math.abs(M.sdf.solid(at).d - 0.12 * L) > 0.05 * L || dot(s.n, sp.up) < 0.7 || Math.abs(dot(sub(at, sp.p), sp.up)) > 3) continue;
        Object.assign(fl, { state: 'land', p: at, up: s.n, v: [0, 0, 0], spot: null, timer: Infinity, alarm: -1, calm: !!calm, gold: false });
        return true;
      }
      return false;
    }
    const park = fl => Object.assign(fl, { state: 'gone', timer: Infinity }); // a fly not in this level

    env.reset = (seed = 0, level = opt.level || 0) => {
      env.seed = seed >>> 0; env.level = level = Math.max(0, Math.min(E.LEVELS.length - 1, level | 0)); lv = E.LEVELS[level];
      const rnd = env.rnd = YS.seeded(env.seed);
      const M = env.match = YS.ClimbMatch({ rnd, pace: lv.pace || 1 });
      const sp = M.climber(M.startAt(0)); sp.web = null;
      const d = env.d = M.add(YS.ClimbDriver(sp, M, { rnd }));
      d.look(rnd() * 2 * Math.PI, 0); // facing anywhere
      const on = v => v === 'any' ? rnd() < 0.5 : !!v;
      if (M.fan.light !== on(lv.light === undefined ? true : lv.light)) M.fan.flip('light');
      if (M.fan.spin !== on(lv.fan)) M.fan.flip('fan');
      if (lv.flies) M.flies.list.forEach((fl, i) => { if (i >= lv.flies) park(fl); else if (lv.near) perch(fl, lv.calm); });
      d.energy = 1; d.sinceAte = 0;
      env.steps = 0; env.t = 0; flipT = -E.FLIP_EVERY; fallFrom = null; inAir = false;
      env.info = { caught: 0, gold: 0, leaps: 0, falls: 0, flings: 0, flips: 0, steps: 0, level, seed: env.seed };
      d.feel = (kind, x) => { if (kind === 'leap') env.info.leaps++; else if (kind === 'fling') env.info.flings++; else if (kind === 'eat') meals.push(!!x.gold); };
      return env.observe();
    };

    env.observe = () => YS.SpiderSenses(env.match, env.d, { noise: opt.noise || 0, rnd: env.rnd }).vec;

    // a: the action; null: the driver's own pilot plays (the scripted robot: YS.ClimbEnv.scripted)
    env.step = (a = {}) => {
      const M = env.match, d = env.d, sp = d.sp, info = env.info, clampL = x => Math.max(-E.LOOK, Math.min(E.LOOK, +x || 0));
      let lk = [0, 0];
      if (a) {
        const mv = a.move || [0, 0];
        const axes = { x: Math.max(-1, Math.min(1, +mv[0] || 0)), y: Math.max(-1, Math.min(1, +mv[1] || 0)), slow: false, sneak: !!a.sneak };
        d.pilot = { poll() {}, axes: () => axes }; lk = a.look || lk;
        // presses happen once, at the start of the decision, as a person's would between frames
        if (a.glue) d.glue();
        if (a.snip) d.cutLine();
        for (const k of ['light', 'fan']) if (a[k] && env.t - flipT >= E.FLIP_EVERY) { flipT = env.t; d.flip(k); info.flips++; }
        if (a.leap && d.charge < 0) d.aimDown(); else if (!a.leap && d.charge >= 0) d.aimUp();
      }
      meals.length = 0;
      let reward = E.TICK;
      for (let i = 0; i < E.REPEAT; i++) {
        if (lk[0] || lk[1]) d.look(clampL(lk[0]) / E.REPEAT, clampL(lk[1]) / E.REPEAT);
        const y0 = sp.p[1];
        M.step(E.DT);
        // a long fall with no safety line: from where it left the surface (a leap starts at the decision, before
        // this frame) to where it lands. A line out at any point in the flight makes it safe
        if (sp.state === 'air') {
          if (!inAir) { inAir = true; fallFrom = y0; }
          if (sp.line) fallFrom = null;
        } else if (inAir) {
          inAir = false;
          if (fallFrom !== null && fallFrom - sp.p[1] > E.FALL_CM) { reward += E.FALL; info.falls++; }
          fallFrom = null;
        }
        d.energy = Math.max(0, d.energy - E.DRAIN * E.DT);
      }
      env.t += E.DT * E.REPEAT; env.steps++; info.steps = env.steps;
      for (const gold of meals) {
        reward += gold ? E.GOLD : E.CATCH; info.caught++; if (gold) info.gold++;
        d.energy = Math.min(1, d.energy + (gold ? E.GOLD_MEAL : E.MEAL));
      }
      // practice levels: an eaten fly comes back as another sitting one, near the spider
      if (lv.near) for (const fl of M.flies.list.slice(0, lv.flies)) if (fl.state === 'gone') perch(fl, lv.calm) || park(fl);
      const done = d.energy <= 0 || env.t >= E.SECS;
      info.truncated = env.t >= E.SECS && d.energy > 0;
      return { obs: env.observe(), reward, done, info };
    };
    return env;
  };

  // the scripted robot (bots.js) playing the env, for baselines next to a learned brain: after reset, call this, then
  // env.step(null) (it plays through the driver itself, as in the live game)
  YS.ClimbEnv.scripted = (env, level) => {
    const d = env.d, mine = d.feel, p = d.pilot = YS.BotPilot(d, env.match, { level, rnd: env.rnd }), its = d.feel;
    d.feel = (k, x) => { mine(k, x); its(k, x); };
    return p;
  };
})(globalThis.YS = globalThis.YS || {});
