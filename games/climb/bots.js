// climb · bots: robot spiders. A robot sees only through its senses (senses.js: eight eyes, leg hairs, its own body)
// and acts only through the driver's verbs (driver.js), the same controls a person has. Nothing here moves a spider
// or a fly directly.
//   const pilot = YS.BotPilot(driver, match, { level, rnd })   driver.pilot = pilot
// The scripted hunter, a little behaviour tree in the way a real jumping spider hunts:
//   - something moves in a side eye: snap round to face it (in one go; jumping spiders are very good at this)
//   - the front eyes say what it is. A fly: stalk it, slowly, sneaking when close (flies notice a running spider)
//   - near enough: work out a leap that lands on it (the same arc a person sees while aiming), glue a safety line,
//     raise the front legs, power up, leap
//   - landed: snip the line. Caught on the line: climb back up it
//   - nothing to see: listen for a buzz and go that way; else wander toward the light (flies like the window and
//     the lamp), stopping now and then to watch, since a still spider sees movement best
// It thinks 10 times a second (its level can slow that and blur its eyes); it lets go of a leap whenever the power
// is right, as a finger would.
(function (YS) {
  const { add, sub, mul, dot, cross, len, norm, clamp } = YS.math;
  const { flat } = YS.climbMath, T = YS.CLIMB, F = YS.FLIES, DEG = Math.PI / 180;
  const LEVELS = {
    easy: { hz: 4, noise: 4 * DEG, still: 1.5 },   // slow to react, blurry, and stops to watch a lot
    normal: { hz: 10, noise: 1 * DEG, still: 0.8 },
  };
  const PREY = ['fly', 'gold'], POUNCE = 12; // cm: creep this near before leaping, as real ones do (a short leap lands true)

  // ---- the pounce: a leap at a fly the front eyes can see, aimed to land on it. The scripted robot's, and (an
  // instinct, not learned) a brain robot's too: its brain says when to leap, this aims and powers it (hunter.js, env.js).
  //   const k = YS.ClimbPounce(driver)
  //   k.start(prey) -> true if it found a leap that lands on prey (a senses.front entry): it aims, puts out a safety
  //                    line and starts powering up       k.steer(prey or null, secs since last)  each decision while it powers up
  //   k.poll(dt)     every frame: let go when the power is right        YS.ClimbPounce.prey(senses): prey worth a pounce
  YS.ClimbPounce = function (d) {
    const sp = d.sp;
    let fix = null, plan = null, lostT = 0; // fix: the front eyes' readings of a still fly, averaged ({sum, n, at})
    // a leap that passes through `at` (world): pitch of the aim and power, checked against the real flight (sp.predict:
    // the arc a person sees while aiming). For each pitch, the launch direction u is known (leapV), and a flight
    // p(t) = s u t - g t²/2 ŷ meets the target where w u - z ŷ = r (w = s t, z = g t²/2): least squares in w, z
    // gives the speed and time, and how near it passes. The quickest that hits is tried against the real flight
    function leapFor(at) {
      const target = add(at, mul(d.aim.up, 0.2)), r = sub(target, sp.p); // a landed fly sits lower than a spider rides
      const h = flat(r, d.aim.up); if (len(h) < 0.05) return null;
      const hn = norm(h), best = [];
      for (let pitch = -0.4; pitch <= 1.21; pitch += 0.05) {
        const dir = add(mul(hn, Math.cos(pitch)), mul(d.aim.up, Math.sin(pitch))), u = norm(sp.leapV(dir, 0));
        const uy = u[1], det = 1 - uy * uy; if (det < 1e-4) continue;
        const ur = dot(u, r), yr = r[1], w = (ur - uy * yr) / det, z = (uy * ur - yr) / det; // [1 -uy; -uy 1][w z] = [u.r; -y.r]
        if (w <= 0 || z <= 0) continue;
        const tt = Math.sqrt(2 * z / T.GRAV), sp0 = w / tt, power = (sp0 - T.LEAP_MIN) / (T.LEAP_MAX - T.LEAP_MIN);
        const miss = len(sub(add(mul(u, w), [0, -z, 0]), r));
        if (power >= 0 && power <= 1 && miss < 0.3 * F.CATCH) best.push({ pitch, power, when: tt, miss, dir });
      }
      best.sort((a, b) => a.when - b.when);
      for (const c of best.slice(0, 5)) {
        const fl = sp.predict(sp.p, sp.leapV(c.dir, c.power));
        if (fl.pts.some(q => len(sub(q, at)) < 0.9 * F.CATCH) || len(sub(fl.end, at)) < 0.9 * F.CATCH) return c;
      }
      return null;
    }
    const pitchTo = p => d.look(0, d.aim.pitch - p);
    // turn the aim to point (along the surface) straight at a place the front eyes have put a fly
    const aimAt = at => {
      const h = flat(sub(at, sp.p), d.aim.up); if (len(h) < 0.05) return;
      const hn = norm(h), a = d.aim;
      d.look(-Math.atan2(dot(cross(a.h, hn), a.up), dot(a.h, hn)), 0);
    };
    // average the front eyes' readings of a still fly (a new fly, or one that has moved, starts it again)
    function fixate(prey) {
      if (!fix || len(sub(prey.at, fix.at)) > 1.5) fix = { sum: [0, 0, 0], n: 0, at: prey.at };
      fix.sum = add(fix.sum, prey.at); fix.n++; fix.at = mul(fix.sum, 1 / fix.n);
      return fix.at;
    }
    return {
      leapFor, aimAt, pitchTo, fixate,
      get fix() { return fix; }, get plan() { return plan; }, set plan(v) { plan = v; },
      start(prey) {
        const at = prey.moving ? prey.at : fixate(prey), c = prey.dist < POUNCE && leapFor(at);
        if (!c) return false;
        aimAt(at); pitchTo(c.pitch); plan = c; lostT = 0;
        if (!sp.line) d.glue(); // a safety line first, as real ones do
        d.aimDown();
        return true;
      },
      steer(prey, dt) { // aiming: keep the leap on it; lost it a while: go anyway
        if (prey) { const at = fixate(prey), c = leapFor(at); if (c) { aimAt(at); pitchTo(c.pitch); plan = c; lostT = 0; } }
        else if ((lostT += dt) > 0.4) plan = { power: d.power() };
      },
      poll(dt) { if (d.charge >= 0 && plan && d.power() + dt / (2 * T.CHARGE) >= plan.power) { d.aimUp(); plan = null; } }, // let go (on the nearest frame)
    };
  };
  // prey worth going after: a fly sitting still (or stuck in silk), or one flying close by
  YS.ClimbPounce.prey = s => s.front.find(f => PREY.includes(f.kind) && (!f.moving || f.stuck || f.dist < 25));
  YS.ClimbPounce.REACH = POUNCE;

  YS.BotPilot = function (d, match, opt = {}) {
    const sp = d.sp, rnd = opt.rnd || Math.random, lv = LEVELS[opt.level] || LEVELS.normal;
    const A = { x: 0, y: 0, slow: false, sneak: false, crab: YS.ClimbDriver.ROBOT_CRAB };
    const K = YS.ClimbPounce(d); // its pounce (and its fixing a still fly with the front eyes)
    const B = { mode: 'wander', senses: null, axes: () => A, level: opt.level || 'normal', get plan() { return K.plan; }, set plan(v) { K.plan = v; } };
    // robots on one page take turns thinking (each its own slot in the tenth of a second), so they never all think in one frame
    let t = 0, next = ((opt.turn || 0) * 0.37 % 1) / lv.hz, still = 0, turnT = 0, hiT = -99, wanderTurn = 0, stuckT = 0, lastP = sp.p.slice(), memo = null;

    // turn the aim by `yaw` (radians, + right) and set its pitch
    const turnBy = yaw => d.look(yaw, 0);
    const { pitchTo, aimAt, fixate } = K;
    // a bearing the senses gave (from the body) as a turn of the aim
    const aimTurn = (s, yaw) => yaw - s.body.aimYaw;

    function think() {
      const s = B.senses = YS.SpiderSenses(match, d, { noise: lv.noise, rnd });
      A.x = A.y = 0; A.slow = A.sneak = false;
      if (sp.hanging()) { B.mode = 'climbing the line'; A.y = 1; return; }
      if (sp.state === 'air') { B.mode = 'leaping'; return; }
      const prey = YS.ClimbPounce.prey(s);
      if (d.charge >= 0) { K.steer(prey, 1 / lv.hz); return; } // aiming: keep the leap on it, let go when the power is right (in poll)
      if (sp.line && !sp.line.taut) d.cutLine(); // landed with a line out: snip it, no silk left lying about
      // a friend in front: wave hello now and then
      const pal = s.front.find(f => f.kind === 'spider' && f.dist < 30);
      if (pal && t - hiT > 25) { hiT = t; d.ups.play(1); }
      if (prey) {
        memo = { at: prey.at, t };
        // close enough: hold still and fix it with the front eyes a moment (averaging out their wobble), then pounce
        if (prey.dist < POUNCE && !prey.moving && (!K.fix || K.fix.n < 3)) { B.mode = 'fixate'; fixate(prey); aimAt(prey.at); return; }
        if (K.start(prey)) { B.mode = 'pounce'; return; }
        B.mode = 'stalk';
        turnBy(aimTurn(s, prey.yaw));
        A.y = prey.dist < 8 ? 0.35 : 0.55; A.sneak = prey.dist < 8; // under a run, which flies notice from further off
        return;
      }
      if (still > 0) { still -= 1 / lv.hz; B.mode = 'watching'; }
      // movement in a side eye (or a fly seen just now): snap round to it, then hold still a moment to look
      const blip = s.blips.slice().sort((a, b) => a.far - b.far || b.speed - a.speed)[0];
      // (something far off only now and then: flies are always buzzing about somewhere)
      if (blip && t - turnT > (blip.far < 1 ? 0.5 : 3) && Math.abs(blip.yaw) > 10 * DEG) {
        B.mode = 'snap'; turnBy(aimTurn(s, blip.yaw)); turnT = t; still = lv.still;
        A.y = 0.12; // a tiny step, so the body turns round to where the aim now points
        return;
      }
      // go toward movement only when it is not far (a fly buzzing about across the room won't wait)
      if (blip && blip.far < 1) { B.mode = 'approach'; turnBy(aimTurn(s, blip.yaw) * 0.5); A.y = 0.45; return; }
      if (memo && t - memo.t < 2) { B.mode = 'where did it go'; still = Math.max(still, 0.3); return; }
      if (still > 0) { A.y = 0; return; }
      if (s.buzz && s.buzz.loud > 0.02) { B.mode = 'follow the buzz'; turnBy(aimTurn(s, s.buzz.yaw) * 0.4); A.y = 0.55; maybePause(); return; }
      // wander toward the light, turning a little now and then, and stopping to watch
      B.mode = 'wander';
      const side = s.light.right - s.light.left;
      if (rnd() < 0.08) wanderTurn = (rnd() - 0.5) * 1.2;
      turnBy(0.06 * Math.sign(side) * Math.min(1, Math.abs(side) * 8) + wanderTurn * 0.15);
      A.y = 0.5; maybePause();
      // getting nowhere (stuck under something, against the fan's motor...): turn right round and hop
      if (len(sub(sp.p, lastP)) > 3) { lastP = sp.p.slice(); stuckT = 0; }
      else if ((stuckT += 1 / lv.hz) > 6) { stuckT = 0; turnBy(Math.PI * (0.5 + rnd())); pitchTo(0.5); if (!sp.line) d.glue(); d.aimDown(); B.plan = { power: 0.5 + 0.4 * rnd() }; }
    }
    const maybePause = () => { if (rnd() < 0.012) still = lv.still * (1 + 2 * rnd()); };

    B.poll = dt => {
      t += dt;
      K.poll(dt);
      if (t < next) return;
      next = t + 1 / lv.hz;
      think();
    };
    // things that happen to it: a little dance after a catch
    d.feel = kind => { if (kind === 'eat' && rnd() < 0.5) d.ups.play(rnd() < 0.5 ? 2 : 5); };
    return B;
  };
  YS.BotPilot.LEVELS = LEVELS;

  // a robot friend for this page: a spider, a driver, a robot pilot, a goofy outfit and a name. opt.brain: a learned
  // brain (hunter.js) to hunt with, in place of the scripted one
  const NAMES = ['Bitey', 'Zippy', 'Boing', 'Sprocket', 'Fuzzbot', 'Pixel', 'Noodle', 'Widget', 'Gizmo', 'Bolt'];
  YS.ClimbBot = function (match, opt = {}) {
    const rnd = opt.rnd || Math.random, n = match.drivers.length;
    const look = YS.look.randomize(YS.look.fresh(), rnd);
    const sp = match.climber(match.startAt(opt.slot != null ? opt.slot : n + 2));
    sp.web = look.web;
    const d = match.add(YS.ClimbDriver(sp, match, { rnd }));
    const free = NAMES.filter(x => !match.drivers.some(e => e.name === x)); // two robots never share a name
    d.name = opt.name || free[Math.floor(rnd() * free.length)] || 'Robot';
    d.outfit = look; d.bot = true;
    d.pilot = opt.brain ? YS.BrainPilot(d, match, opt.brain, { turn: n }) : YS.BotPilot(d, match, { ...opt, turn: n });
    return d;
  };
})(globalThis.YS = globalThis.YS || {});
