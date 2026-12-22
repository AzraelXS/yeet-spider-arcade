// climb · env: the fly hunt as a training ground for a robot's brain (a "gym" environment). No page, no drawing:
// one spider in its own match, stepped in fixed slices, seeing only its senses (senses.js) and acting only through
// the driver's verbs (driver.js), exactly as the robots in the live game do.
//   const env = YS.ClimbEnv({ level, noise })
//   let obs = env.reset(seed, level)                 obs: Float32Array(YS.SENSES.size), what the brain sees
//   const { obs, reward, done, info } = env.step(action)
// An action is held for one decision (YS.ENV.REPEAT frames of 1/60 s: a tenth of a second, a spider's
// glance-and-hold), in the same terms as a person's controls:
//   { move: [x, y],      walk right / ahead, -1..1 (on a line: y reels, x swings)
//     look: [yaw, pitch], yaw: turn the aim this much over the decision (radians, + right; at most ±LOOK). pitch:
//                         where the eyes look, outright (-LOOK..LOOK, + down; ±LOOK as far as they tip: driver.js lookAt)
//     sneak, leap,        held: leap held is aiming (power builds for T.CHARGE s), let go to leap
//     glue, snip, light, fan }   a press (light and fan: the wall switch, at most one flip every FLIP_EVERY s)
// Energy (the robot's hunger meter; people don't have one): it drains, a catch fills it, and at 0 the episode is over.
// Rewards: a fly +1, a golden one +3, +0.5 more for one caught by a pounce (a leap, or just after it lands), a long fall with no safety line -0.5, a switch flip -0.05, and a little for every
// tenth of a second it takes (-0.001). And small dings for fidgeting (the brain's own doing, never an instinct's): a leap
// at nothing -0.05, a web or safety line glued -0.02, and turning with no fly in its front eyes -0.004 a radian.
// info counts what a brain might learn to game (flings off the fan, switch flips) for watching, and burns (stepping on
// a lit ring of the hob: back to the start, cooker.js). The practice levels leave the hob off, but for the last.
// Seeded: the same seed, level and actions give the same run, every time, on any machine running the same build.
(function (YS) {
  const { add, sub, mul, dot, len, norm, cross } = YS.math;
  const T = YS.CLIMB, L = T.L, { flat } = YS.climbMath;
  const E = YS.ENV = {
    DT: 1 / 60, REPEAT: 6, LOOK: 0.6, FLIP_EVERY: 5,
    DRAIN: 1 / 90, MEAL: 0.5, GOLD_MEAL: 1, SECS: 300, // energy lasts 90 s from full; a fly brings back half (hunter.js's BrainPilot has a copy)
    CATCH: 1, GOLD: 3, FALL: -0.5, FALL_CM: 30, TICK: -0.001,
    // extra for a fly caught by an aimed leap (or within POUNCE_AFTER s of landing one). Sneaking straight in always works (it
    // reaches a fly inside the 0.2 s a noticing fly takes to go), so brains never leapt. A bonus alone made them leap at
    // random and catch less; with the pounce instinct (bots.js YS.ClimbPounce: the brain says when, it aims) +0.5 over
    // 30 lessons gave 0.6-3.3 leaps a minute, three in four catching, and as many flies or more (docs/ai-player-plan.md).
    // Only the instinct's aimed leaps pay it (a pounce, or a swing on a line): when the brain's own wild leaps did too it
    // leapt long at far flies over and over, catching after landing anyway (2026-12-11, docs/ai-player-plan.md)
    POUNCE: 0.5, POUNCE_AFTER: 0.5,
    WALL_BACK: 2, // s: a fly frightened off the walls' levels comes back to the wall after this long flying
    FLIP: -0.05, // a switch flip: a little, so a brain doesn't flick the lamp for nothing (one did, 3 times a minute)
    // fidgeting (2026-12-12): Noodle hunted well but spent a lot of its time going round in circles, laying bits of web
    // and leaping about. Each costs a little, small next to a fly (+1), as the switch flip's cost cut flips without
    // costing flies. Only what is the brain's own: a leap the instincts take on (a pounce, swing, stalk, lining up, a
    // hop across a gap) costs nothing, nor a turn of the turn-to-look reflex
    WILD: -0.05,  // a leap press none of the instincts took on: a plain leap, at nothing much
    WEB: -0.02,   // a glue press that started a safety line or laid a strand (clamping a line in the air is free)
    TURN: -0.004, // a radian turned (its own look) with no fly or golden fly in its front eyes: going round and round
    // practice levels, easiest first (phase 4's curriculum moves a brain up them as it gets good)
    LEVELS: [
      { name: 'one still fly', flies: 1, near: [12, 30], calm: true },
      { name: 'flies that notice late', flies: 3, near: [15, 45], wary: 0.4 }, // even rushing in works
      { name: 'flies that notice sooner', flies: 3, near: [15, 45], wary: 0.7 }, // walking works, running doesn't
      { name: 'flies sitting about', flies: 3, near: [15, 45] },
      { name: 'slow flies', pace: 0.5 },
      { name: 'flies', light: false },
      { name: 'flies and the lamp', light: true },
      { name: 'the whole kitchen', light: 'any', fan: 'any' },
      // the spider starts high on a wall with flies sitting below it, which feel footsteps through the wall (any spider
      // moving on it within `feel` cm, sneaking or not: out of a pounce's reach). From above, a swing on the safety line
      // gets them (bots.js swingFor); eaten ones come back on that wall round about the spider, above it or below.
      // First, a stepping stone: one fly straight under the spider (within `under` cm to the side, about what a swing
      // can do), and back straight under it when eaten, so pressing leap where it is works: a brain learns that a fly
      // below on a wall is a swing's, then (the next level) to get above one itself
      { name: 'a fly on the wall', flies: 1, wall: [18, 35], under: 1, feel: 15, light: 'any' },
      { name: 'flies on the walls', flies: 3, wall: [15, 40], feel: 15, light: 'any' },
      // the gap: the spider starts on the worktop by its edge, facing the trolley (kitchen.js: its top at worktop
      // height, 18 cm out); its flies sit across the gap, further than a pounce goes: a hop gets there (bots.js), the walk
      // round (down and up a leg) is long. An eaten one comes back across from wherever the spider is (so it hops back
      // too); a frightened one, after WALL_BACK s. gap: cm either way along the gap from straight across (null: anywhere).
      // First, a stepping stone: one fly straight across, so pressing leap facing it works; then three, anywhere
      // (The fridge is a gap too, a short hop from the worktop's end. But on its side the spider is on a wall, where
      // its front eyes look along the wall: it can't see back to the worktop, and the level starved every hunt)
      { name: 'a fly across the gap', flies: 1, gap: 6, light: 'any' },
      { name: 'flies across the gap', flies: 3, gap: null, light: 'any' },
      // the web bridge (2026-12-16): from the trolley's top to the table, 49 cm out and 16 cm down: too far for one leap
      // (a hop goes 30; since 2026-12-21 a chair's back stands in between, under the silk: two leaps), and the walk round is down a leg, across the floor and up another. But a strand runs across,
      // left there (not the spider's own, so it doesn't count toward its 34 and it can't snip it): walking onto it and
      // along it gets there in some 5 s. Its eyes see silk, and where the edge is (senses.js), so it can find it. The
      // spider starts on the trolley by the far edge facing the table; its flies sit on the other side from it, so it
      // crosses both ways. First, a stepping stone: the bridge straight in front of it and the fly at its far end
      // (bridge: cm either way along the edge the fly may be from it); then the bridge anywhere along, flies anywhere
      { name: 'a fly over the web bridge', flies: 1, bridge: 3, light: 'any' },
      { name: 'flies over the web bridge', flies: 3, bridge: null, light: 'any' },
      // the last level, where all the drills come together (2026-12-12): the whole kitchen as the Fly hunt has it, the
      // hob lit or not too. Practice gets here past the gap and stays (the levels below are its review: practise, in
      // the gym), so a brain that has learnt its moves spends most of its practice where it will hunt for real. Before,
      // the gap was the top and the whole kitchen (level 8) a quick stop on the way: some 2% of a top brain's practice
      // ceiling: the share of its hunts that start up on the ceiling (2026-12-17). No practice ever started a brain there,
      // and flies don't sit up there: Noodle, the gap-crossing champion, found its way up in the Fly hunt and went round
      // and round, looking at the ceiling. Starting there now and then, it learns the drop (bots.js: leap with nothing to
      // pounce on, up there, and it lets go on a safety line and lowers down to the flies)
      { name: 'the whole kitchen, for real', light: 'any', fan: 'any', hob: 'any', ceiling: 0.25 },
    ],
    // practice (the robot gym) moves up a level when it hunts this many flies a minute there: about 60% of what the
    // scripted robot manages under a brain's limits (its steady self: 8.2, 5.5, 2.9, 2.6, 0.29, 0.59, 0.59 at levels
    // 0-6, measured after the flies and the crab walk changed). Before, 3 at levels 2-3 and 1 from 4 up asked more
    // than the robot it learns from can do. The whole kitchen's (0.6: the scripted robot 1.0) moves it on to the walls'
    // (a fly on the wall 1.2: the steady scripted robot 2.06, and 0.22 just pressing leap every 2 s; the flies on them
    // 0.95: the robot 1.57, swinging down onto them. Both with frightened flies coming back, WALL_BACK)
    // The gap's two: 3.3 and 5.8 (the steady robot 5.51 and 9.63, hopping across)
    // The last level has nowhere further to go: its number is a yardstick (how far along the brain's curve shows it)
    // The web bridge's two: 0.7 and 1.55 (the steady robot 1.17 and 2.61, walking over, 2026-12-16)
    CURRICULUM: [6, 3, 1.75, 1.5, 0.2, 0.35, 0.35, 0.6, 1.2, 0.95, 3.3, 5.8, 0.7, 1.55, 2],
  };

  YS.ClimbEnv = function (opt = {}) {
    const env = { match: null, d: null, rnd: null, level: 0, seed: 0, steps: 0, t: 0, energy: 1, info: null };
    let flipT = 0, fallFrom = null, inAir = false, leapt = false, landedT = 0, lv = E.LEVELS[0], K = null, pouncing = false, aimed = false;
    const meals = []; // flies caught this decision ({gold, pounce})

    // a fly sitting still on the counter (or wherever the spider is), some way off in front-ish: practice levels
    function perch(fl, calm, wary) {
      const d = env.d, sp = d.sp, M = env.match, r = env.rnd, [lo, hi] = lv.near;
      for (let i = 0; i < 30; i++) {
        const a = (r() - 0.5) * 2.4, dist = lo + r() * (hi - lo), h = norm(add(mul(d.aim.h, Math.cos(a)), mul(cross(d.aim.h, sp.up), Math.sin(a))));
        const s = M.sdf.onSurface(add(add(sp.p, mul(h, dist)), mul(sp.up, 2)));
        const at = add(s.p, mul(s.n, 0.12 * L));
        if (Math.abs(M.sdf.solid(at).d - 0.12 * L) > 0.05 * L || dot(s.n, sp.up) < 0.7 || Math.abs(dot(sub(at, sp.p), sp.up)) > 3) continue;
        Object.assign(fl, { state: 'land', p: at, up: s.n, v: [0, 0, 0], spot: null, timer: Infinity, alarm: -1, calm: !!calm, wary: wary ?? 1, gold: false, feel: 0 });
        return true;
      }
      return false;
    }
    const park = fl => Object.assign(fl, { state: 'gone', timer: Infinity }); // a fly not in this level
    // the walls' level: somewhere high on one of the kitchen's own walls, with clear wall under it (for flies to sit on)
    function wallStart() {
      const M = env.match, r = env.rnd, X = 209, Z = 154;
      for (let i = 0; i < 80; i++) {
        const k = Math.floor(r() * 4), u = r() * 2 - 1, y = 110 + r() * 90;
        const q = k < 2 ? [k ? X : -X, y, u * 140] : [u * 195, y, k === 2 ? Z : -Z];
        const s = M.sdf.onSurface(q);
        if (Math.abs(s.n[1]) > 0.1 || !(Math.abs(s.p[0]) > 205 || Math.abs(s.p[2]) > 150)) continue;
        const down = norm(flat([0, -1, 0], s.n)), flatWall = [15, 30, 45].every(dy => { const t = M.sdf.onSurface(add(s.p, mul(down, dy))); return dot(t.n, s.n) > 0.98 && Math.abs(dot(sub(t.p, s.p), s.n)) < 0.5; });
        if (flatWall) return s.p;
      }
      return null;
    }
    // a fly sitting on the spider's wall: below it to start (lv.wall: [near, far] cm down), then anywhere round about it,
    // above or below, out of its feel (lv.under: straight under it, start and after, when there's room below). Only the
    // wall it is on, not too near the floor or the ceiling
    // the gap's flies (lv.gap): across it from the spider, on the trolley's top or the worktop by its edge
    const TROLLEY = { x: [18, 52], z: -92, y: 91, far: [-71, -60], near: [-103, -94] }; // its width, the worktop's edge and height, flies' bands
    const gapAt = lv => 'gap' in lv; // (gap: null is a gap level too: anywhere along it)
    const across = p => p[2] > TROLLEY.z + 9; // on the trolley's side (else the worktop's)
    function gapPerch(fl) {
      const sp = env.d.sp, M = env.match, r = env.rnd, w = lv.gap, X = TROLLEY.x;
      for (let i = 0; i < 40; i++) {
        const band = across(sp.p) ? TROLLEY.near : TROLLEY.far;
        const x = w == null ? X[0] + r() * (X[1] - X[0]) : Math.max(X[0], Math.min(X[1], sp.p[0] + w * (r() * 2 - 1)));
        const s = M.sdf.onSurface([x, TROLLEY.y + 2, band[0] + r() * (band[1] - band[0])]), at = add(s.p, mul(s.n, 0.12 * L));
        if (s.n[1] < 0.95 || Math.abs(M.sdf.solid(at).d - 0.12 * L) > 0.05 * L) continue;
        Object.assign(fl, { state: 'land', p: at, up: s.n, v: [0, 0, 0], spot: null, timer: Infinity, alarm: -1, calm: false, wary: 1, gold: false, feel: 0 });
        return true;
      }
      return false;
    }
    // the web bridge's (lv.bridge): the trolley's top by its far edge, and the table by its near edge, across from it.
    // Flies sit on the other side from the spider (as for the gap), x along the edge: lv.bridge cm either way of the
    // bridge's foot (null: anywhere along the trolley's width)
    const BRIDGE = { x: [20, 50], top: [91, -47], table: [75, 8], topBand: [-68, -52], tableBand: [12, 26] }; // (its ends 3 cm in on each top: one at the very edge walked the spider over it, down the table's side)
    const bridgeAt = lv => 'bridge' in lv;
    const onTable = p => p[2] > -20; // (past halfway across)
    let bridgeX = 35;
    function bridgePerch(fl) {
      const sp = env.d.sp, M = env.match, r = env.rnd, w = lv.bridge, X = TROLLEY.x;
      for (let i = 0; i < 40; i++) {
        const table = !onTable(sp.p), band = table ? BRIDGE.tableBand : BRIDGE.topBand, y = table ? BRIDGE.table[0] : BRIDGE.top[0];
        const x = w == null ? X[0] + 2 + r() * (X[1] - X[0] - 4) : bridgeX + w * (r() * 2 - 1);
        const s = M.sdf.onSurface([x, y + 2, band[0] + r() * (band[1] - band[0])]), at = add(s.p, mul(s.n, 0.12 * L));
        if (s.n[1] < 0.95 || Math.abs(M.sdf.solid(at).d - 0.12 * L) > 0.05 * L) continue;
        Object.assign(fl, { state: 'land', p: at, up: s.n, v: [0, 0, 0], spot: null, timer: Infinity, alarm: -1, calm: false, wary: 1, gold: false, feel: 0 });
        return true;
      }
      return false;
    }
    function wallPerch(fl, start) {
      const d = env.d, sp = d.sp, M = env.match, r = env.rnd, n = sp.up, [lo, hi] = lv.wall;
      if (Math.abs(n[1]) > 0.3) return false; // (not on a wall just now: it comes back when the spider is)
      const down = norm(flat([0, -1, 0], n)), side = cross(n, down);
      for (let i = 0; i < 40; i++) {
        const under = lv.under && i < 30, below = start || under;
        const dy = below ? lo + r() * (hi - lo) : -30 + r() * 75, dx = (under ? lv.under : start ? 12 : 30) * (r() * 2 - 1);
        const s = M.sdf.onSurface(add(add(add(sp.p, mul(down, dy)), mul(side, dx)), mul(n, 2)));
        const at = add(s.p, mul(s.n, 0.12 * L));
        if (dot(s.n, n) < 0.95 || Math.abs(dot(sub(s.p, sp.p), n)) > 2 || at[1] < 15 || at[1] > 225 || len(sub(at, sp.p)) < lv.feel + 3) continue;
        if (Math.abs(M.sdf.solid(at).d - 0.12 * L) > 0.05 * L) continue;
        Object.assign(fl, { state: 'land', p: at, up: s.n, v: [0, 0, 0], spot: null, timer: Infinity, alarm: -1, calm: false, wary: 1, gold: false, feel: lv.feel });
        return true;
      }
      return false;
    }

    env.reset = (seed = 0, level = opt.level || 0) => {
      env.seed = seed >>> 0; env.level = level = Math.max(0, Math.min(E.LEVELS.length - 1, level | 0)); lv = E.LEVELS[level];
      const rnd = env.rnd = YS.seeded(env.seed);
      const M = env.match = YS.ClimbMatch({ rnd, pace: lv.pace || 1 });
      let sp = M.climber(M.startAt(0));
      // the walls' level: on a wall (a spot that settles onto something else, a top by it, is tried again), facing down
      // it, to its flies (its front eyes are on its body: it sees what that faces)
      for (let i = 0; lv.wall && i < 8; i++) { const at = wallStart(); if (!at) break; const c = M.climber(at); if (Math.abs(c.up[1]) < 0.1) { sp = c; sp.f = norm(flat([0, -1, 0], sp.up)); break; } }
      // the gap: on the worktop by its edge, facing the trolley across it
      if (gapAt(lv)) { sp = M.climber([TROLLEY.x[0] + 4 + rnd() * (TROLLEY.x[1] - TROLLEY.x[0] - 8), TROLLEY.y + 1, TROLLEY.z - 4 - rnd() * 4]); sp.f = [0, 0, 1]; }
      // the web bridge: the strand across, and the spider on the trolley by its far edge (in front of the bridge first,
      // anywhere along after), facing the table
      if (bridgeAt(lv)) {
        bridgeX = BRIDGE.x[0] + rnd() * (BRIDGE.x[1] - BRIDGE.x[0]);
        M.sdf.strands.push({ type: 'cap', a: [bridgeX, BRIDGE.top[0], BRIDGE.top[1]], b: [bridgeX, BRIDGE.table[0], BRIDGE.table[1]], r: T.SILK, id: 'bridge', web: null, mine: false });
        const x = lv.bridge != null ? bridgeX : TROLLEY.x[0] + 3 + rnd() * (TROLLEY.x[1] - TROLLEY.x[0] - 6);
        sp = M.climber([x, BRIDGE.top[0] + 1, BRIDGE.top[1] - 2 - rnd() * 4]); sp.f = [0, 0, 1];
      }
      // up on the ceiling, now and then (lv.ceiling): anywhere over the room, but clear of the fan
      if (lv.ceiling && rnd() < lv.ceiling) for (let i = 0; i < 20; i++) {
        const q = [(rnd() * 2 - 1) * 190, 239, (rnd() * 2 - 1) * 135];
        const hub = YS.KITCHEN.fan.hub; if (Math.hypot(q[0] - hub[0], q[2] - hub[2]) < 75) continue;
        const c = M.climber(q); if (c.up[1] < -0.9) { sp = c; break; }
      }
      sp.web = null;
      const d = env.d = M.add(YS.ClimbDriver(sp, M, { rnd }));
      if (lv.wall && Math.abs(sp.up[1]) < 0.1) { d.aim.up = sp.up.slice(); d.aim.h = sp.f.slice(); d.aim.pitch = 0; }
      else if (gapAt(lv) || bridgeAt(lv)) { d.aim.up = [0, 1, 0]; d.aim.h = norm([(rnd() - 0.5) * 0.3, 0, 1]); d.aim.pitch = 0; } // (facing across, about)
      else d.look(rnd() * 2 * Math.PI, 0); // facing anywhere
      const on = v => v === 'any' ? rnd() < 0.5 : !!v;
      if (M.fan.light !== on(lv.light === undefined ? true : lv.light)) M.fan.flip('light');
      if (M.fan.spin !== on(lv.fan)) M.fan.flip('fan');
      M.cooker.set(on(lv.hob)); // (the hob: off, but on the last level)
      if (lv.flies) M.flies.list.forEach((fl, i) => { if (i >= lv.flies) park(fl); else if (lv.near) perch(fl, lv.calm, lv.wary); else if (lv.wall) wallPerch(fl, true) || park(fl); else if (gapAt(lv)) gapPerch(fl) || park(fl); else if (bridgeAt(lv)) bridgePerch(fl) || park(fl); });
      d.energy = 1; d.sinceAte = 0; K = YS.ClimbPounce(d); pouncing = false;
      env.coach = null; env.steps = 0; env.t = 0; flipT = -E.FLIP_EVERY; fallFrom = null; inAir = false; leapt = false; landedT = 0; aimed = false;
      env.info = { caught: 0, gold: 0, pounces: 0, leaps: 0, falls: 0, flings: 0, flips: 0, burns: 0, wild: 0, webs: 0, turn: 0, steps: 0, level, seed: env.seed };
      d.feel = (kind, x) => { if (kind === 'leap') { env.info.leaps++; leapt = pouncing && aimed; landedT = 0; } else if (kind === 'fling') env.info.flings++; else if (kind === 'burn') env.info.burns++; else if (kind === 'eat') meals.push({ gold: !!x.gold, pounce: leapt }); };
      watch(d);
      return env.observe();
    };

    // what the spider was made to do over each decision, whoever drove it (the scripted robot too: a brain can
    // learn by copying it). info.act after a step: { move: [x, y] (mean), look: [yaw, pitch] (total), sneak, leap
    // (held at any moment), glue, snip, light, fan } in the same terms as an action
    let did = null;
    const fresh = () => ({ x: 0, y: 0, n: 0, yaw: 0, pitch: 0, sneak: false, leap: false, glue: false, snip: false, light: false, fan: false });
    function watch(d) {
      const spy = (k, f) => { const g = d[k]; d[k] = (...a) => { if (did) f(...a); return g(...a); }; };
      spy('look', (x, y) => { did.yaw += x; did.pitch += y; });
      spy('glue', () => { did.glue = true; }); spy('cutLine', () => { did.snip = true; });
      spy('flip', k => { if (k === 'light' || k === 'fan') did[k] = true; });
      spy('input', a => { if (a) { did.x += a.x; did.y += a.y; did.n++; if (a.sneak) did.sneak = true; } });
    }

    // (kept as env.seen: what the spider sensed as the decision starts, for its reflexes too)
    env.observe = () => (env.seen = YS.SpiderSenses(env.match, env.d, { noise: opt.noise || 0, rnd: env.rnd })).vec;

    // a: the action; null: the driver's own pilot plays (the scripted robot: YS.ClimbEnv.scripted)
    env.step = (a = {}) => { env.act(a); for (let i = 0; i < E.REPEAT; i++) env.frame(); return env.settle(); };
    // the same decision a frame at a time, to watch it (the brains page's clips): env.act(a), then env.frame() REPEAT
    // times, then env.settle() -> what env.step returns. env.step is just these, so it plays the same
    let cur = null;
    env.act = (a = {}) => {
      const d = env.d, info = env.info;
      cur = { lk: [0, 0], reward: E.TICK, frames: 0 };
      did = fresh();
      if (a) {
        const mv = a.move || [0, 0];
        const axes = { x: Math.max(-1, Math.min(1, +mv[0] || 0)), y: Math.max(-1, Math.min(1, +mv[1] || 0)), slow: false, sneak: !!a.sneak, crab: YS.ClimbDriver.ROBOT_CRAB };
        d.pilot = { poll(dt) { if (pouncing) { if (d.charge < 0 && !K.swinging) pouncing = false; else K.poll(dt); } }, axes: () => axes, get lining() { return K.lining; } }; cur.lk = a.look || cur.lk;
        const sense = () => YS.SpiderSenses(env.match, d, { noise: opt.noise || 0, rnd: env.rnd }), seen = () => YS.ClimbPounce.prey(sense());
        // lining up under a wall fly (the instinct, as in the live game): it has the legs and the aim till it swings
        const walk = g => { axes.x = g.x; axes.y = g.y; axes.sneak = !!g.sneak; cur.lk = [0, 0]; };
        let lined = false;
        if (!pouncing && K.lining) { const g = K.line(seen(), E.DT * E.REPEAT); if (g) { walk(g); lined = true; } else if (d.charge >= 0) pouncing = aimed = true; }
        // lowering on a drop's line, off the ceiling (the instinct, as in the live game): it reels down till it lands
        if (!pouncing && !lined && K.lowering) { walk({ x: 0, y: -1 }); lined = true; }
        // pouncing (hunter.js's instinct, as in the live game): it has the aim and the leap until it lets go
        if (pouncing) { axes.x = axes.y = 0; cur.lk = [0, 0]; K.steer(YS.ClimbPounce.prey(YS.SpiderSenses(env.match, d, { noise: opt.noise || 0, rnd: env.rnd })), E.DT * E.REPEAT); }
        // presses happen once, at the start of the decision, as a person's would between frames. Not while an instinct
        // has the spider (as hunter.js): it has the silk too (a glue mid-swing clamps the line early, and the swing misses)
        const own = !pouncing && !lined;
        if (own) K.landed(); // landed with a leap's line out: the bridge back across a gap, else snipped (an instinct, as hunter.js)
        if (own) d.lookAt(-Math.max(-E.LOOK, Math.min(E.LOOK, +cur.lk[1] || 0)) / E.LOOK); // where its eyes look, up or down (driver.js lookAt)
        // the turn-to-look reflex (bots.js k.orient, as hunter.js): a movement that stopped, and it faces it and looks
        const o = env.seen && K.orient(env.seen, E.DT * E.REPEAT);
        if (own && o) { if (o.turn) { d.look(o.turn, 0); cur.lk = [0, 0]; axes.x = 0; axes.y = o.step; axes.sneak = false; } d.lookAt(o.look); }
        if (own && a.glue) { const g = d.glue(); if (g === 'anchor' || g === 'strand') { info.webs++; cur.reward += E.WEB; } }
        // turning with nothing to hunt in front: going round and round (its own look only: the reflex's is above)
        const yaw = Math.abs(Math.max(-E.LOOK, Math.min(E.LOOK, +cur.lk[0] || 0)));
        if (own && yaw && !(env.seen && env.seen.front.some(f => f.kind === 'fly' || f.kind === 'gold'))) { info.turn += yaw; cur.reward += E.TURN * yaw; }
        if (own && a.snip) d.cutLine(true); // (its own line only, never a strand: as hunter.js)
        if (own) for (const k of ['light', 'fan']) if (a[k] && env.t - flipT >= E.FLIP_EVERY) { flipT = env.t; d.flip(k); info.flips++; cur.reward += E.FLIP; }
        if (pouncing || lined) { /* the instinct's */ }
        else if (a.leap && d.charge < 0) { // (as hunter.js)
          const s = sense(), prey = YS.ClimbPounce.prey(s), g = prey && !K.start(prey) && K.lineUp(prey);
          if (prey && (!g || g.mode === 'swing') && d.charge >= 0) { pouncing = aimed = true; axes.x = axes.y = 0; cur.lk = [0, 0]; }
          else if (g) walk(g);
          else if (K.drop()) { pouncing = true; aimed = false; axes.x = axes.y = 0; cur.lk = [0, 0]; } // on the ceiling: a drop, down to the flies (as hunter.js)
          else if (K.hop(s, prey)) { pouncing = true; aimed = false; axes.x = axes.y = 0; cur.lk = [0, 0]; } // a hop across a gap (as hunter.js)
          else if (K.leap(prey)) { info.wild++; cur.reward += E.WILD; } // (on a safety line: bots.js) none of the instincts': a leap at nothing much
        } else if (!a.leap && d.charge >= 0) d.aimUp();
      }
      meals.length = 0;
    };
    env.frame = () => {
      const M = env.match, d = env.d, sp = d.sp, info = env.info, lk = cur.lk, clampL = x => Math.max(-E.LOOK, Math.min(E.LOOK, +x || 0));
      if (lk[0]) d.look(clampL(lk[0]) / E.REPEAT, 0); // (up and down: said outright, in act)
      const y0 = sp.p[1];
      if (env.coach) env.coach.poll(E.DT); // it thinks on what the spider senses as the decision starts, like the brain
      M.step(E.DT);
      // a long fall with no safety line: from where it left the surface (a leap starts at the decision, before
      // this frame) to where it lands. A line out at any point in the flight makes it safe
      if (sp.state === 'air') {
        if (!inAir) { inAir = true; fallFrom = y0; }
        if (sp.line) fallFrom = null;
      } else if (inAir) {
        inAir = false; landedT = 0;
        if (fallFrom !== null && fallFrom - sp.p[1] > E.FALL_CM) { cur.reward += E.FALL; info.falls++; }
        fallFrom = null;
      }
      if (leapt && sp.state !== 'air' && (landedT += E.DT) > E.POUNCE_AFTER) leapt = false; // a pounce lasts the leap and a moment after
      d.energy = Math.max(0, d.energy - E.DRAIN * E.DT);
      if (d.charge >= 0 || d.pilot.lining) did.leap = true; // (lining up under a wall fly: the press goes on)
      cur.frames++;
    };
    env.settle = () => {
      const M = env.match, d = env.d, info = env.info;
      let reward = cur.reward;
      if (d.charge >= 0 || d.pilot.lining) did.leap = true;
      const n = did.n || 1;
      info.act = { move: [did.x / n, did.y / n], look: [did.yaw, -d.lookV() * E.LOOK], sneak: did.sneak, leap: did.leap, glue: did.glue, snip: did.snip, light: did.light, fan: did.fan };
      did = null; cur = null;
      env.t += E.DT * E.REPEAT; env.steps++; info.steps = env.steps;
      for (const { gold, pounce } of meals) {
        reward += gold ? E.GOLD : E.CATCH; info.caught++; if (gold) info.gold++;
        if (pounce) { reward += E.POUNCE; info.pounces++; }
        d.energy = Math.min(1, d.energy + (gold ? E.GOLD_MEAL : E.MEAL));
      }
      // practice levels: an eaten fly comes back as another sitting one, near the spider
      if (lv.near) for (const fl of M.flies.list.slice(0, lv.flies)) if (fl.state === 'gone') perch(fl, lv.calm, lv.wary) || park(fl);
      if (lv.wall) for (const fl of M.flies.list.slice(0, lv.flies)) if (fl.state === 'gone') wallPerch(fl, false) || park(fl);
      if (gapAt(lv)) for (const fl of M.flies.list.slice(0, lv.flies)) if (fl.state === 'gone') gapPerch(fl) || park(fl);
      if (bridgeAt(lv)) for (const fl of M.flies.list.slice(0, lv.flies)) if (fl.state === 'gone') bridgePerch(fl) || park(fl);
      // and a fly frightened off one comes back to it after a couple of seconds' flying (else a spooked fly is gone for
      // good, somewhere about the kitchen, and a hunt is one try: a brain walking down at it, as it had learned to
      // elsewhere, spooked it in its first seconds and had nothing to learn from for the rest of the hunt)
      if (lv.wall || gapAt(lv) || bridgeAt(lv)) for (const fl of M.flies.list.slice(0, lv.flies)) {
        fl.awayT = fl.state === 'fly' ? (fl.awayT || 0) + E.DT * E.REPEAT : 0;
        if (fl.awayT > E.WALL_BACK) { fl.awayT = 0; (gapAt(lv) ? gapPerch : bridgeAt(lv) ? bridgePerch : wallPerch)(fl, false); }
      }
      const done = d.energy <= 0 || env.t >= E.SECS;
      info.truncated = env.t >= E.SECS && d.energy > 0;
      return { obs: env.observe(), reward, done, info };
    };
    return env;
  };

  // a brain's level as one number (its curve keeps it; the brains page shows it): the practice level it is at, and
  // how far on to the next, as its flies a minute there against what moving up needs. 2.5: halfway through level 2
  YS.ClimbEnv.skill = (level, perMin) => level + Math.max(0, Math.min(0.99, (perMin || 0) / (E.CURRICULUM[level] || 1)));

  // the scripted robot (bots.js) playing the env, for baselines next to a learned brain: after reset, call this, then
  // env.step(null) (it plays through the driver itself, as in the live game). steady: it plays under a brain's (and a
  // person's) limits, so a brain can copy it: its aim turns at most LOOK in a decision (spread over it, as the env
  // does; what it hasn't reached when it next thinks, it decides again). Its pounces aim, and let go, as the pounce
  // instinct says, on the frame, as a brain's do (pressing leap at a fly hands the leap to the instinct, which lets go at the
  // power it planned: a swing onto a wall fly has millimetres to spare, and a decision late missed it)
  YS.ClimbEnv.scripted = (env, level, opt = {}) => {
    const d = env.d, mine = d.feel;
    if (!opt.steady) {
      const p = d.pilot = YS.BotPilot(d, env.match, { level, rnd: env.rnd }), its = d.feel;
      d.feel = (k, x) => { mine(k, x); its(k, x); };
      return p;
    }
    const px = Object.create(d), want = [0, 0], step = E.LOOK / E.REPEAT;
    let t = 0, next = 0;
    px.look = (x, y) => { if (d.charge >= 0) d.look(x, y); else { want[0] += x; want[1] += y; } }; // (charging: the instinct's)
    px.aimDown = () => { if (want[0] || want[1]) { d.look(want[0], want[1]); want[0] = want[1] = 0; } d.aimDown(); }; // (pressing leap: its aim, at once)
    const p = YS.BotPilot(px, env.match, { level, rnd: env.rnd }), its = px.feel;
    d.feel = (k, x) => { mine(k, x); if (its) its(k, x); };
    d.pilot = {
      axes: p.axes, bot: p, get lining() { return p.lining; },
      poll(dt) {
        t += dt;
        if (t >= next) { // a decision starts: the old turn is dropped
          next = t + E.DT * E.REPEAT - 1e-9;
          want[0] = want[1] = 0;
        }
        p.poll(dt);
        const k = [Math.max(-step, Math.min(step, want[0])), Math.max(-step, Math.min(step, want[1]))];
        if (k[0] || k[1]) { d.look(k[0], k[1]); want[0] -= k[0]; want[1] -= k[1]; }
      },
    };
    return d.pilot;
  };

  // the scripted robot as a coach (DAgger): while something else plays (a brain), it watches through a pretend driver
  // that moves nothing, and says what it would do in each decision, as the steady robot would (an action, in the
  // env's terms). A brain that learns from these learns what to do in the places its own mistakes take it. After
  // reset: const c = YS.ClimbEnv.coach(env); then after each env.step: c.said()
  YS.ClimbEnv.coach = (env, level) => {
    const d = env.d, px = Object.create(d), want = [0, 0], half = E.DT * E.REPEAT / 2 / T.CHARGE;
    let t = 0, next = 0, rec = null, letGo = false;
    const fresh = () => ({ hold: false, charging: false, release: false, glue: false, snip: false, light: false, fan: false });
    px.look = (x, y) => { want[0] += x; want[1] += y; };
    px.setPitch = () => {}; // (a leap's pitch: the instinct's, nothing a brain says)
    px.glue = () => { rec.glue = true; }; px.cutLine = () => { rec.snip = true; };
    px.flip = k => { if (k === 'light' || k === 'fan') rec[k] = true; };
    px.aimDown = () => { rec.hold = true; }; px.aimUp = () => { letGo = true; };
    px.ups = { play() {} }; px.feel = () => {};
    rec = fresh();
    const p = YS.BotPilot(px, env.match, { level, rnd: YS.seeded(env.seed ^ 0xc0ac4) });
    const c = env.coach = {
      bot: p,
      poll(dt) {
        t += dt;
        if (t >= next) { // a decision starts: holding a leap, would it let go now (as the steady robot does)?
          next = t + E.DT * E.REPEAT - 1e-9; rec = fresh(); want[0] = want[1] = 0;
          rec.charging = d.charge >= 0; rec.release = rec.charging && (letGo || !!(p.plan && d.power() + half >= p.plan.power)); letGo = false;
        }
        p.poll(dt);
      },
      // what it would have done this decision
      said() {
        const A = p.axes(), clampL = x => Math.max(-E.LOOK, Math.min(E.LOOK, x));
        const holding = rec.charging ? !rec.release : rec.hold || p.lining; // (lining up under a wall fly: a brain's press)
        return { move: [A.x, A.y], look: [clampL(want[0]), clampL(want[1])], sneak: !!A.sneak, leap: holding, glue: rec.glue, snip: rec.snip, light: rec.light, fan: rec.fan };
      },
    };
    return c;
  };
})(globalThis.YS = globalThis.YS || {});
