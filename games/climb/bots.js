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
//   - a fly across a gap too wide to leap, and a strand in view that runs that way: walk over on it
//   - over a web bridge and nothing about there for a while: back over it
//   - nothing to see: listen for a buzz and go that way; else wander toward the light (flies like the window and
//     the lamp), stopping now and then to watch, since a still spider sees movement best
//   - hot feet (a lit ring on the cooker's hob, felt through the leg hairs): back off and turn round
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
  const SWING_BELOW = 6, SWING_REACH = 45, SWING_LAND = 8, SWING_ASIDE = 1.2, LINE_FOR = 8;
  // the hop: a leap, with the safety line, to a spot across a gap, HOP_MIN to HOP_MAX cm off (a full leap goes some
  // 27 cm on the level); a gap: somewhere along the way it is GAP cm or more from anything (not a hop along a surface)
  // the turn-to-look reflex (k.orient): s it lasts, s before another, how far (radians) a blip may go in a decision
  // and be the same one, and facing within ORIENT_FACING is facing it
  const ORIENT = 1, ORIENT_AGAIN = 0.5, ORIENT_MATCH = 25 * DEG, ORIENT_FACING = 8 * DEG;
  // the stalk (k.lineUp's other half): a still fly out of a pounce's reach and within STALK_REACH cm, sneaking once
  // within STALK_SNEAK cm, for at most LINE_FOR s
  const STALK_REACH = 60, STALK_SNEAK = 8;
  // the way back: LONELY s with nothing seen, heard or moving where it crossed to over a web bridge, and back over it
  // it goes, to hunt where it was (a fly that landed over there, up on a higher top, is out of sight from below; a look
  // right round now and then, tried first, cost it 5-15% of its flies on the levels with no bridge, 2026-12-16)
  const LONELY = 16;
  // the ceiling (2026-12-17): no fly sits up there (flies.js TOP), and a robot up there went round and round. The drop:
  // a leap press on the ceiling with nothing to pounce on lets go straight down on a safety line (DROP_PITCH: as far from
  // the ceiling as the aim tips), and the lowering instinct reels it down till it lands, on the table, the worktop or
  // the floor, where the flies are. The scripted robot drops after CEILING_FOR s up there with nothing to hunt
  const CEILING_UP = -0.7, DROP_PITCH = 1.3, DROP_POWER = 0.1, CEILING_FOR = 3;
  // the web bridge (BotPilot's bridgeWay): the longest a walk over one to a fly it saw may take, and how long it
  // remembers where it saw a strand (s; it turns away from one to face a fly)
  const BRIDGE_FOR = 25, SILK_KEEP = 120, STEP_ON = 8;
  const HOP_MIN = 6, HOP_MAX = 30, GAP = 3; // (aside: on a wall, a swing only comes back straight under where it took off: get right above the fly first)
  // cm: a still fly this far below (at least) and this near (at most) may be swung onto, landing this near it (out of a fly's notice of a spider landing, and in a pounce's reach)

  // ---- the pounce: a leap at a fly the front eyes can see, aimed to land on it. The scripted robot's, and (an
  // instinct, not learned) a brain robot's too: its brain says when to leap, this aims and powers it (hunter.js, env.js).
  //   const k = YS.ClimbPounce(driver)
  //   k.start(prey) -> true if it found a leap that lands on prey (a senses.front entry): it aims, puts out a safety
  //                    line and starts powering up       k.steer(prey or null, secs since last)  each decision while it powers up
  //   k.poll(dt)     every frame: let go when the power is right        YS.ClimbPounce.prey(senses): prey worth a pounce
  //   k.wallWay(prey), k.lineUp(prey), k.line(prey, dt), k.lining: getting above a still fly on a wall, for a swing
  //   k.hopTo(at), k.hop(senses): a leap across a gap to a spot on a surface (the hop); k.bridge(): landed across one
  //                  with the line out, it fixes the line as a strand, a bridge back
  //   k.leap(prey): a brain's press no other instinct took, on a safety line; k.landed(): each own decision, a leap's
  //                  line once landed: the bridge, else snipped
  //   k.orient(senses, dt): each of a brain's own decisions, the turn-to-look reflex: null, or {turn, step, look} (see there)
  YS.ClimbPounce = function (d) {
    const sp = d.sp;
    let fix = null, plan = null, lostT = 0, tried = null, swung = null; // swung: the swing it let go on (it has the spider till it lands) // fix: the front eyes' readings of a still fly, averaged ({sum, n, at})
    // a flight as it will go: with the safety line it glues first (start), which catches it after a drop and swings it
    const flight = (dir, power, secs, clampAt) => sp.predict(sp.p, sp.leapV(dir, power), sp.p[1], 0, secs, { anchor: sp.line ? null : sp.contact(), swing: true, clampAt });
    // a leap that passes through `at` (world): pitch of the aim and power, checked against the real flight (sp.predict:
    // the arc a person sees while aiming). For each pitch, the launch direction u is known (leapV), and a flight
    // p(t) = s u t - g t²/2 ŷ meets the target where w u - z ŷ = r (w = s t, z = g t²/2): least squares in w, z
    // gives the speed and time, and how near it passes. The quickest that hits is tried against the real flight.
    // On a wall gravity pulls along the surface, so a leap to the side is aimed a little uphill of the fly too (tilt)
    function leapFor(at) {
      const target = add(at, mul(d.aim.up, 0.2)), r = sub(target, sp.p); // a landed fly sits lower than a spider rides
      const h = flat(r, d.aim.up); if (len(h) < 0.05) return null;
      const hn = norm(h), best = [], uphill = flat(flat([0, 1, 0], d.aim.up), hn), heads = [[hn, 0]];
      if (len(uphill) > 0.3) for (const a of [0.15, 0.3, 0.5, 0.75]) heads.push([norm(add(mul(hn, Math.cos(a)), mul(norm(uphill), Math.sin(a)))), a]);
      for (const [head, tilt] of heads) for (let pitch = -0.4; pitch <= 1.21; pitch += 0.05) {
        const dir = add(mul(head, Math.cos(pitch)), mul(d.aim.up, Math.sin(pitch))), u = norm(sp.leapV(dir, 0));
        const uy = u[1], det = 1 - uy * uy; if (det < 1e-4) continue;
        const ur = dot(u, r), yr = r[1], w = (ur - uy * yr) / det, z = (uy * ur - yr) / det; // [1 -uy; -uy 1][w z] = [u.r; -y.r]
        if (w <= 0 || z <= 0) continue;
        const tt = Math.sqrt(2 * z / T.GRAV), sp0 = w / tt, power = (sp0 - T.LEAP_MIN) / (T.LEAP_MAX - T.LEAP_MIN);
        const miss = len(sub(add(mul(u, w), [0, -z, 0]), r));
        if (power >= 0 && power <= 1 && miss < 0.3 * F.CATCH) best.push({ pitch, power, when: tt, miss, dir, tilt });
      }
      best.sort((a, b) => a.when - b.when);
      for (const c of best.slice(0, 5)) {
        const fl = flight(c.dir, c.power);
        if (fl.pts.some(q => len(sub(q, at)) < 0.9 * F.CATCH) || len(sub(fl.end, at)) < 0.9 * F.CATCH) return c;
      }
      return null;
    }
    // a swing: for a fly well below, or on a wall anywhere not above it (there a leap can't come back to the wall: it
    // drifts off it as it falls, and only the line brings it back), out on the line and back in, through the fly or onto
    // the surface near it (within SWING_LAND: then another go from there; through it needs more aim than a robot letting
    // go on a frame has). The line catches after a drop of CLIMB.CATCH; on a wall it is clamped (glue, in the air) once
    // the spider is as far from where it took off as the fly is (clampAt), so it swings round on a line that long, back to
    // the wall at the fly. Searched over the leap's direction along the surface, its pitch and its power for the flight
    // that passes nearest the fly, each flown as it will go, line and all. Costly (some 100 flights), so not again until
    // the spider or the fly has moved
    function swingFor(at) {
      const r = sub(at, sp.p), up = d.aim.up, onWall = Math.abs(up[1]) < 0.5;
      if (r[1] > (onWall ? 2 : -SWING_BELOW) || len(r) > SWING_REACH) return null;
      const clampAt = onWall ? len(r) : 0;
      if (onWall && Math.abs(dot(r, norm(cross([0, 1, 0], up)))) > SWING_ASIDE) return null; // not under it: no swing gets there
      if (tried && len(sub(tried.p, sp.p)) < 1.5 && len(sub(tried.at, at)) < 1.5) return null;
      tried = { p: sp.p, at };
      const h = flat(r, up), hn = len(h) > 0.05 ? norm(h) : d.aim.h, side = cross(up, hn);
      // how near a flight gets: through it (m: nearest it passes) or, landing, beside it (score: through counts first)
      const near = (dir, power) => {
        const fl = flight(dir, power, 1.6, clampAt); let m = Infinity, k = -1;
        fl.pts.forEach((q, i) => { const e = len(sub(q, at)); if (e < m) { m = e; k = i; } });
        const beside = fl.kind === 'land' ? len(sub(fl.end, at)) : Infinity;
        return { m, k: m < 0.8 * F.CATCH ? k : fl.pts.length - 1, score: m < 0.8 * F.CATCH ? m - 100 : Math.min(m, beside), beside };
      };
      // a leap: turned phi from straight at the fly (along the surface; pi: away), pitched off the surface
      const dirOf = (phi, pitch) => { const head = add(mul(hn, Math.cos(phi)), mul(side, Math.sin(phi))); return add(mul(head, Math.cos(pitch)), mul(up, Math.sin(pitch))); };
      let b = { score: Infinity }, at3 = null;
      const look = (phi, pitch, power) => { power = Math.max(0, Math.min(1, power)); const n = near(dirOf(phi, pitch), power); if (n.score < b.score) { b = n; at3 = [phi, pitch, power]; } return n.score; };
      // a coarse look over directions (toward it, and up and away), pitches and powers (72 flights), then a closer one round the best (power by
      // golden sections, then the turn and the pitch a little either way)
      for (const phi of [-0.4, 0, 0.4, Math.PI - 0.4, Math.PI, Math.PI + 0.4]) for (const pitch of [0, 0.45, 0.9]) for (const pw of [0.2, 0.45, 0.7, 0.95]) look(phi, pitch, pw);
      for (let round = 0; round < 2 && at3; round++) {
        const [phi, pitch, pw] = at3; let lo = Math.max(0, pw - 0.2), hi = Math.min(1, pw + 0.2);
        for (let i = 0; i < 5; i++) { const a1 = hi - 0.618 * (hi - lo), a2 = lo + 0.618 * (hi - lo); if (look(phi, pitch, a1) < look(phi, pitch, a2)) hi = a2; else lo = a1; }
        const [ph2, pi2, pw2] = at3, st = 0.2 / (round + 1);
        for (const [dp, dq] of [[st, 0], [-st, 0], [0, st], [0, -st]]) look(ph2 + dp, Math.max(-0.2, Math.min(1.3, pi2 + dq)), pw2);
      }
      let best = null;
      // (on a wall, only through it: from the wall beside a fly there is no leap to it, a leap drifts off the wall)
      if (at3 && (b.m < 0.8 * F.CATCH || !onWall && b.beside < SWING_LAND)) {
        const [phi, pitch, power] = at3;
        best = { pitch, power, dir: dirOf(phi, pitch), back: Math.abs(phi) > 0.05, k: b.k, when: b.k / 60, swing: true, through: b.m < 0.8 * F.CATCH, score: b.score, clampAt };
      }
      if (best) tried = null;
      return best;
    }
    // a straight way from a to b through open air: far enough, and somewhere along it clear of everything by GAP
    const across = (a, b) => {
      const r = sub(b, a), l = len(r); if (l < HOP_MIN) return false;
      return [0.35, 0.5, 0.65].some(f => sp.sdf.solid(add(a, mul(r, f))).d >= GAP);
    };
    const pitchTo = p => d.setPitch(p); // (the leap's: the eyes stay where they look)
    // turn the aim to point (along the surface) straight at a place the front eyes have put a fly
    const aimAt = at => {
      const h = flat(sub(at, sp.p), d.aim.up); if (len(h) < 0.05) return;
      const hn = norm(h), a = d.aim;
      d.look(-Math.atan2(dot(cross(a.h, hn), a.up), dot(a.h, hn)), 0);
    };
    // turn the aim (along the surface) to the way a leap direction goes
    const aimAlong = dir => { const h = flat(dir, d.aim.up); if (len(h) > 0.05) aimAt(add(sp.p, mul(norm(h), 10))); };
    // average the front eyes' readings of a still fly (a new fly, or one that has moved, starts it again)
    function fixate(prey) {
      if (!fix || len(sub(prey.at, fix.at)) > 1.5) fix = { sum: [0, 0, 0], n: 0, at: prey.at };
      fix.sum = add(fix.sum, prey.at); fix.n++; fix.at = mul(fix.sum, 1 / fix.n);
      return fix.at;
    }
    // on a wall, a still fly below: get straight above it, crabbing across (and up, first, if near enough for it to
    // feel the footsteps), then swing down onto it (a swing only comes back straight under where it took off). Where
    // it is: the front eyes' readings averaged all along (fixate), a single one wobbles more than the swing has to
    // spare. Each decision: null (not a fly for this), or { mode, x, y }: the walk (axes) for this decision; mode
    // 'swing' when it has started the swing. The scripted robot's way, and a brain robot's instinct (lineUp below)
    function wallWay(prey) {
      if (!prey || prey.moving || Math.abs(sp.up[1]) >= 0.5 || prey.at[1] >= sp.p[1] - SWING_BELOW) return null;
      const at = fixate(prey), r = sub(at, sp.p), n = fix.n;
      const across = norm(cross([0, 1, 0], sp.up)), aside = dot(r, across), upWall = norm(flat([0, 1, 0], sp.up));
      const h = d.aim.h, right = cross(h, sp.n), walk = (mode, w) => ({ mode, y: dot(w, h), x: dot(w, right) });
      aimAt(at);
      if (len(r) < 18) return walk('get above it', mul(upWall, 0.6)); // (out of its feel first)
      if (Math.abs(aside) > 0.4) return walk('get above it', mul(across, Math.sign(aside) * 0.6 * clamp(Math.abs(aside) / 3, 0.15, 1))); // (slower as it lines up)
      if (n < Math.min(12, Math.max(3, Math.round(len(r) / 3)))) return { mode: 'fixate', x: 0, y: 0 }; // (a still look, longer the further)
      if (k.start(prey)) return { mode: 'swing', x: 0, y: 0 };
      return walk('above it', mul(upWall, 0.25)); // no swing from here: a little further up, and look again
    }
    // a still fly on this side of any gap, out of a pounce's reach but within STALK_REACH: creep up on it, as the scripted
    // robot does (face it, walk, sneaking when near: flies notice a running spider), hold still a moment to fix it with
    // the front eyes once in reach, then pounce. Each decision: null (not a fly for this), or { mode, x, y, sneak };
    // mode 'swing' once the pounce has started (as wallWay). A brain robot's instinct too (lineUp below): before this, a
    // brain pressing leap at such a fly got a plain leap toward it, short hop after short hop, and spooked it (in the
    // whole kitchen, 45 of its 63 leap presses, 2026-12-12)
    function stalkWay(prey) {
      if (!prey || (prey.moving && !prey.stuck) || prey.dist > STALK_REACH || across(sp.p, prey.at)) return null;
      if (prey.dist < POUNCE) {
        const at = fixate(prey); aimAt(at);
        if (fix.n < 3) return { mode: 'fixate', x: 0, y: 0, sneak: false };
        return k.start(prey) ? { mode: 'swing', x: 0, y: 0 } : { mode: 'stalk', x: 0, y: 0.35, sneak: true }; // (no leap from here: a little nearer)
      }
      aimAt(prey.at);
      const near = prey.dist < STALK_SNEAK;
      return { mode: 'stalk', x: 0, y: near ? 0.35 : 0.55, sneak: near };
    }
    let lining = null, seenBlips = [], target = null, targetT = -99, now = 0; // a brain's press it is lining up for: { t } (secs at it)
    // the safety line before every leap, as real jumping spiders always glue one: `mine` is the one an instinct glued,
    // for landed() to tidy away (a line the brain glued itself is its own business)
    let mine = null, drop = null; // drop: the line of a drop off the ceiling, while it lowers on it
    const safety = () => { if (!sp.line) { d.glue(); mine = sp.line; } };
    // the hop: leap across a gap to `at` (a spot on a surface), landing there; true if it found a leap that does
    function hopTo(at) {
      if (!at) return false;
      const n = sp.sdf.solid(at).n, target = add(at, mul(n, T.RIDE)), r = len(sub(target, sp.p));
      if (r > HOP_MAX || !across(sp.p, target)) return false;
      const c = leapFor(target); if (!c) return false;
      if (c.back || c.tilt) aimAlong(c.dir); else aimAt(target); pitchTo(c.pitch);
      plan = { ...c, hop: true }; lostT = 0;
      safety(); // the safety line: it becomes the bridge back, landed (bridge)
      d.aimDown();
      return true;
    }
    // a hop toward a fly across a gap too far for one leap: to the furthest spot on the way to it, across the gap, that
    // a hop reaches (along the straight way there, where that runs just over a surface)
    function hopToward(at) {
      const r = sub(at, sp.p), l = len(r), u = mul(r, 1 / l);
      for (let t = Math.min(l, HOP_MAX) - 2; t >= HOP_MIN; t -= 2) {
        const q = add(sp.p, mul(u, t)), s = sp.sdf.onSurface(q);
        if (len(sub(s.p, q)) < 2.5 && sp.sdf.solid(s.p).d < 0.5 && hopTo(s.p)) return true; // (onto something solid: a spot on a strand, a web bridge, was a fall)
      }
      return false;
    }
    const k = {
      leapFor, swingFor, aimAt, pitchTo, fixate, wallWay, stalkWay, across, hopTo, hopToward,
      // a brain's leap press that no pounce took: a hop at the still fly it sees, if that is across a gap in reach (out of
      // a pounce's), else to where its front eyes look, if that is
      hop: (s, prey) => !!(prey && !prey.moving && across(sp.p, prey.at) && (prey.dist < HOP_MAX && hopTo(fixate(prey)) || hopToward(prey.at))) || !!(s && s.spot) && hopTo(s.spot),
      // landed with the line out, across a gap from where it was glued: fix it there, a strand to walk back on. An
      // instinct, a brain's and the scripted robot's alike (else a robot snips it, and a brain leaves it be)
      bridge() {
        if (sp.state === 'air' || !sp.line || sp.line.taut || sp.hanging() || sp.line.drop) return false; // (a drop's line: no way back up wanted)
        const pts = sp.line.pts; if (!across(pts[pts.length - 1], sp.contact())) return false;
        return d.glue() === 'strand';
      },
      // a brain's leap press that no pounce, lining up or hop took: a leap as it aims (YS.ClimbPounce.wild says if it's
      // worth one), on a safety line, so a leap off the ceiling or a wall, or one that drops further than it meant, is
      // caught and leaves it hanging (another press lets go: no fall) rather than a fall. Before this a brain on the
      // ceiling never pressed leap (a fall), and walked round up there till a wall took it down
      leap(prey) { if (!YS.ClimbPounce.wild(d, prey)) return false; safety(); d.aimDown(); return true; },
      // the drop (CEILING_UP): a leap press on the ceiling that no pounce took. True if it starts one: the leap is the
      // instinct's (as a hop's) till it lets go, a moment later, then k.lowering has the legs till it lands
      onCeiling: () => sp.state === 'stick' && sp.up[1] < CEILING_UP,
      drop() {
        if (!k.onCeiling() || d.charge >= 0) return false;
        safety(); drop = { line: sp.line, flew: false }; if (sp.line) sp.line.drop = true; pitchTo(DROP_PITCH);
        plan = { power: DROP_POWER, drop: true }; lostT = 0;
        d.aimDown();
        return true;
      },
      // hanging on a drop's line: reel down (the walk's y, as a person's) till it lands. Then landed() snips the line
      get lowering() {
        if (drop && (sp.line !== drop.line || drop.flew && sp.state !== 'air')) drop = null; // (landed, or the line is gone)
        if (drop && sp.state === 'air') drop.flew = true;
        return !!drop && sp.hanging();
      },
      // the turn-to-look reflex (a brain's, not learned): something moving in a side eye that stops there or goes out of
      // sight (most often a fly landing: still, only the front eyes see it) and the spider whips round to face where
      // it last moved and tips its eyes to it, as real ones do, so the front eyes get a look. Before this, of the still
      // flies a brain could have seen, half were off to its side, out of the front eyes' cone, and it never turned to
      // them (2026-12-11, docs/ai-player-plan.md). Each own decision: null (nothing to do), or { turn: radians to turn
      // the aim by now (the scripted robot's snap, in one go), step: a tiny step forward so the body follows the aim,
      // look: where its eyes should look up or down (driver.js lookAt) }. It turns till it faces the place, then holds
      // its eyes there for the rest of ORIENT s; the brain keeps its legs, and can walk off
      orient(s, dt) {
        now += dt;
        const F = s.frame, toW = b => norm(add(add(mul(F.z, Math.cos(b.pitch) * Math.cos(b.yaw)), mul(F.x, -Math.cos(b.pitch) * Math.sin(b.yaw))), mul(F.y, Math.sin(b.pitch))));
        const blips = s.blips.map(b => ({ w: toW(b), far: b.far, speed: b.speed }));
        const was = seenBlips; seenBlips = blips;
        if (sp.state !== 'stick' || d.charge >= 0 || sp.hanging() || s.front.some(f => PREY.includes(f.kind))) { target = null; return null; }
        // gone: a blip within senses.js MID (40 cm: in a hunt's reach) with no blip now within MATCH of it (a fly goes some
        // 4 cm in a decision: 20 degrees, 10 cm off). Further off, it whipped round at every fly leaving its sight
        const gone = was.filter(o => o.far < 1 && !blips.some(b => dot(b.w, o.w) > Math.cos(ORIENT_MATCH))).sort((a, b) => a.far - b.far || a.speed - b.speed)[0];
        if (gone && now - targetT > ORIENT_AGAIN) { target = gone.w; targetT = now; }
        if (!target || now - targetT > ORIENT) { target = null; return null; }
        const x = dot(target, F.x), y = dot(target, F.y), z = dot(target, F.z), yaw = Math.atan2(-x, z), pitch = Math.atan2(y, Math.hypot(x, z));
        const { SIT, LEAN } = YS.ClimbDriver.TILT, look = clamp(pitch > 0 ? pitch / SIT : pitch / LEAN, -1, 1);
        return Math.abs(yaw) > ORIENT_FACING ? { turn: yaw - s.body.aimYaw, step: 0.12, look } : { turn: 0, step: 0, look };
      },
      // each of a brain's own decisions: landed (stuck to a surface away from where it glued) with an instinct's line
      // out: a bridge back, if it crossed a gap, else snipped, as the scripted robot does (a slack line left out holds
      // it back once it walks a line's length away)
      landed() {
        if (k.bridge()) { mine = null; return; }
        const li = sp.line; if (!li || li !== mine) { mine = null; return; }
        if (sp.state !== 'stick' || li.taut || d.charge >= 0 || len(sub(sp.contact(), li.pts[li.pts.length - 1])) < 3) return;
        d.cutLine(true); mine = null;
      },
      // the lining-up instinct (hunter.js, env.js): a brain pressing leap at a still fly below on its wall, in a swing's
      // reach, that no swing gets to from where it is (or at a still fly on its side of any gap, out of a pounce's reach:
      // the stalk, stalkWay), hands its legs and aim to this until it swings (then the pounce
      // has it), loses the fly, or LINE_FOR s go by. The brain learns when to go for a wall fly; this does the footwork,
      // as the pounce does the aiming. k.lineUp(prey) on the press: null if not one for it, else this decision's
      // { mode, x, y } (mode 'swing': it swung at once). k.line(prey, dt) each decision while k.lining: the same, or
      // null (done: swinging, or given up: the brain has it back)
      lineUp(prey) {
        if (prey && sp.line && !sp.line.taut && sp.state !== 'air') d.cutLine(); // (a line left out from the last one: no swing gets anywhere on it)
        const g = prey && (!prey.moving && prey.dist <= SWING_REACH && wallWay(prey) || stalkWay(prey));
        if (g && g.mode !== 'swing') lining = { t: 0 };
        return g || null;
      },
      get lining() { return !!lining; },
      line(prey, dt) {
        if (lining && sp.line && !sp.line.taut && sp.state !== 'air') d.cutLine();
        const g = lining && (lining.t += dt) <= LINE_FOR && (wallWay(prey) || stalkWay(prey));
        if (!g || g.mode === 'swing') { lining = null; return null; }
        return g;
      },
      get fix() { return fix; }, get plan() { return plan; }, set plan(v) { plan = v; },
      // out on a swing it let go: leave the line alone (climbing it, or walking) until it lands
      get swinging() { if (sp.state !== 'air') swung = null; return !!swung; },
      start(prey) {
        const at = prey.moving ? prey.at : fixate(prey), c = prey.dist < POUNCE && leapFor(at) || !prey.moving && swingFor(at);
        if (!c) return false;
        if (c.back || c.tilt) aimAlong(c.dir); else aimAt(at); pitchTo(c.pitch); plan = c; lostT = 0;
        safety(); // a safety line first, as real ones do
        d.aimDown();
        return true;
      },
      steer(prey, dt) { // aiming: keep the leap on it; lost it a while: go anyway
        if (plan && (plan.swing || plan.hop || plan.drop)) return; // (a swing was worked out once, for a still fly, a hop for a spot, and a drop goes straight down: it holds)
        if (prey) { const at = fixate(prey), c = leapFor(at); if (c) { if (c.tilt) aimAlong(c.dir); else aimAt(at); pitchTo(c.pitch); plan = c; lostT = 0; } }
        else if ((lostT += dt) > 0.4) plan = { power: d.power() };
      },
      poll(dt) {
        if (d.charge >= 0 && plan && d.power() + dt / (2 * T.CHARGE) >= plan.power) { swung = plan.swing ? plan : null; d.aimUp(); plan = null; } // let go (on the nearest frame)
        // out on a swing that clamps: clamp the line once it is as far out as planned (half a frame early: the nearest frame)
        else if (swung && swung.clampAt && sp.state === 'air' && sp.line && !sp.line.taut && sp.lineLen() + 0.5 * len(sp.v) * dt >= swung.clampAt) d.glue();
      },
    };
    return k;
  };
  // prey worth going after: a fly sitting still (or stuck in silk), or one flying close by
  YS.ClimbPounce.prey = s => s.front.find(f => PREY.includes(f.kind) && (!f.moving || f.stuck || f.dist < 25));
  YS.ClimbPounce.REACH = POUNCE;
  // a leap press the instinct couldn't make a pounce of (hunter.js, env.js): a plain leap, as held, unless the prey is in a
  // pounce's reach (a wild leap at it would only spook it), or sits still below on the spider's wall, in a swing's reach
  // but not straight under it (a swing can't get there, and a leap off the wall is a fall: a brain trying leap on a wall
  // learnt that leap there means falling, so never learnt to line up first)
  YS.ClimbPounce.wild = (d, prey) => {
    if (!prey) return true;
    if (prey.dist < POUNCE) return false;
    const r = sub(prey.at, d.sp.p);
    return !(Math.abs(d.aim.up[1]) < 0.5 && !prey.moving && r[1] <= 2 && len(r) <= SWING_REACH);
  };

  YS.BotPilot = function (d, match, opt = {}) {
    const sp = d.sp, rnd = opt.rnd || Math.random, lv = LEVELS[opt.level] || LEVELS.normal;
    const A = { x: 0, y: 0, slow: false, sneak: false, crab: YS.ClimbDriver.ROBOT_CRAB };
    const K = YS.ClimbPounce(d); // its pounce (and its fixing a still fly with the front eyes)
    const B = { mode: 'wander', senses: null, axes: () => A, level: opt.level || 'normal', get plan() { return K.plan; }, set plan(v) { K.plan = v; } };
    // robots on one page take turns thinking (each its own slot in the tenth of a second), so they never all think in one frame
    let t = 0, next = ((opt.turn || 0) * 0.37 % 1) / lv.hz, still = 0, turnT = 0, hiT = -99, hotT = -99, wanderTurn = 0, stuckT = 0, lastP = sp.p.slice(), memo = null, route = null, quietT = 0, strands = [], back = null, ceilT = 0;

    // turn the aim by `yaw` (radians, + right) and set its pitch
    const turnBy = yaw => d.look(yaw, 0);
    const { pitchTo, aimAt, fixate } = K;
    // a bearing the senses gave (from the body) as a turn of the aim
    const aimTurn = (s, yaw) => yaw - s.body.aimYaw;

    function think() {
      const s = B.senses = YS.SpiderSenses(match, d, { noise: lv.noise, rnd });
      A.x = A.y = 0; A.slow = A.sneak = false; B.lining = false;
      remember(s);
      if (K.swinging) { B.mode = 'swinging'; return; }
      if (K.lowering) { B.mode = 'lowering'; A.y = -1; return; } // (off the ceiling, down to the flies)
      if (sp.hanging()) { B.mode = 'climbing the line'; A.y = 1; return; }
      if (sp.state === 'air') { B.mode = 'leaping'; return; }
      const prey = YS.ClimbPounce.prey(s);
      if (d.charge >= 0) { K.steer(prey, 1 / lv.hz); return; } // aiming: keep the leap on it, let go when the power is right (in poll)
      // hot feet (a lit ring on the hob just ahead: senses.js): back off and turn round, before anything else
      if (s.body.heat > 0.05) { B.mode = 'too hot!'; if (t - hotT > 1.5) { hotT = t; turnBy(Math.PI * (0.75 + 0.5 * rnd())); } A.y = -0.7; return; }
      if (sp.line && !sp.line.taut && !K.bridge()) d.cutLine(); // landed with a line out: a bridge, if it crossed a gap; else snip it, no silk left lying about
      // a friend in front: wave hello now and then
      const pal = s.front.find(f => f.kind === 'spider' && f.dist < 30);
      if (pal && t - hiT > 25) { hiT = t; d.ups.play(1); }
      if (prey || s.blips.length || s.buzz && s.buzz.loud > 0.02) quietT = 0; else quietT += 1 / lv.hz;
      if (prey) {
        memo = { at: prey.at, t };
        // on a wall, a still fly below: get straight above it, then swing down onto it (the pounce's wallWay)
        const w = K.wallWay(prey);
        // (lining: what a brain presses leap for, the lining-up instinct then doing the same: in a swing's reach)
        if (w) { B.mode = w.mode; A.x = w.x; A.y = w.y; B.lining = w.mode !== 'swing' && prey.dist <= SWING_REACH; return; }
        // close enough: hold still and fix it with the front eyes a moment (averaging out their wobble), then pounce
        if (prey.dist < POUNCE && !prey.moving && (!K.fix || K.fix.n < 3)) { B.mode = 'fixate'; B.lining = true; fixate(prey); aimAt(prey.at); return; }
        if (K.start(prey)) { B.mode = 'pounce'; return; }
        // a still fly across a gap, out of a pounce's reach but in a leap's: hop across to it (walking round is long)
        if (K.hop(null, prey)) { B.mode = 'hop'; return; }
        // across a gap no hop gets over: over a bridge, if it has seen one that goes its way
        if ((!prey.moving || prey.stuck) && prey.dist > HOP_MAX && K.across(sp.p, prey.at) && bridgeWay(s, prey.at)) return;
        B.mode = 'stalk'; B.lining = (!prey.moving || prey.stuck) && prey.dist <= STALK_REACH; // (what a brain presses leap for: the stalk instinct)
        turnBy(aimTurn(s, prey.yaw));
        A.y = prey.dist < 8 ? 0.35 : 0.55; A.sneak = prey.dist < 8; // under a run, which flies notice from further off
        return;
      }
      if (route && bridgeWay(s)) return; // (out of sight now: on over the bridge, to where it was)
      // on the ceiling with nothing to hunt a while: drop off it, down to where the flies are
      ceilT = K.onCeiling() ? ceilT + 1 / lv.hz : 0;
      if (ceilT > CEILING_FOR && K.drop()) { B.mode = 'drop'; return; } // (and again, as the coach, each decision it's still up there)
      if (quietT > LONELY && back) { route = { at: back, t, q: null, u: null, from: sp.p.slice() }; back = null; quietT = 0; if (bridgeWay(s)) return; }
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
      // a surface across a gap, there where it looks: hop over now and then, to hunt there (and leave a bridge back)
      if (s.spot && rnd() < 0.04 && K.hop(s)) { B.mode = 'hop'; return; }
      // getting nowhere (stuck under something, against the fan's motor...): turn right round and hop
      if (len(sub(sp.p, lastP)) > 3) { lastP = sp.p.slice(); stuckT = 0; }
      else if ((stuckT += 1 / lv.hz) > 6) { stuckT = 0; turnBy(Math.PI * (0.5 + rnd())); pitchTo(0.5); if (!sp.line) d.glue(); d.aimDown(); B.plan = { power: 0.5 + 0.4 * rnd() }; }
    }
    const maybePause = () => { if (rnd() < 0.012) still = lv.still * (1 + 2 * rnd()); };

    // the web bridge: a fly across a gap no hop gets over, and a strand in view that runs its way: walk to the strand
    // and along it (real ones walk their draglines back and forth). route: { at: where the fly was, t: since when,
    // q, u: the strand, where it was nearest and which way it runs toward the fly }, kept till it is on the fly's
    // side (nothing but air between: not across), or BRIDGE_FOR s go by. All from its senses: the strands it sees
    // (senses.js silk) and where its front eyes put the fly, as for any stalk. true if it walks the bridge this decision
    // the strands it has seen lately, where (q: a point on it) and which way they run (u), in the world: { q, u, t }
    function remember(s) {
      const F = s.frame;
      for (const k of s.silk) {
        const u = norm(add(add(mul(F.x, k.runs[0]), mul(F.y, k.runs[1])), mul(F.z, k.runs[2]))); if (!(len(u) > 0.5)) continue;
        const same = strands.find(o => Math.abs(dot(o.u, u)) > 0.95 && len(flat(sub(k.q, o.q), o.u)) < 2);
        if (same) { same.q = k.q; same.u = u; same.t = t; } else strands.push({ q: k.q, u, t });
      }
      strands = strands.filter(o => t - o.t < SILK_KEEP).slice(-6);
    }
    function bridgeWay(s, at) {
      if (at) { if (!route) route = { at, t, q: null, u: null, from: sp.p.slice() }; else if (len(sub(route.at, at)) > 3) { route.at = at; route.t = t; } } // (another look, or another fly: where it goes, not how)
      if (!route) return false;
      if (t - route.t > BRIDGE_FOR || !s.body.onSilk && !K.across(sp.p, route.at)) { // (over, and off the silk: on the fly's side; or given up)
        if (t - route.t <= BRIDGE_FOR && route.crossed) { back = route.from; quietT = 0; } // (the way back, for later)
        route = null; return false;
      }
      const way = (q, u) => { const g = sub(route.at, q), o = dot(u, g) >= 0 ? u : mul(u, -1); return len(g) > 1 && dot(o, norm(g)) > 0.5 ? o : null; };
      if (s.body.onSilk) { // on it: on toward the fly (aimed straight at it: the silk takes it along, and where two
        // strands meet, onto the one going its way; a strand's own way there may be off its end, 2026-12-16)
        aimAt(route.at); route.crossed = true; B.mode = 'on the bridge'; A.y = len(sub(route.at, sp.p)) < 30 ? 0.5 : 0.8; return true; // (slower near the fly: flies notice a running spider)
      }
      let best = null; // (the nearest it has seen lately that runs the fly's way)
      for (const o of strands) { const u = !o.bad && way(o.q, o.u), r = len(sub(o.q, sp.p)); if (u && (!best || r < best.dist)) best = { q: o.q, u, dist: r, o }; }
      if (best) { // (the same strand seen from somewhere else: the same foot. Another: line up afresh)
        const foot = footOf(best.q, best.u);
        if (![6, 9, 12].some(r => sp.sdf.solid(add(foot, mul(best.u, r))).d > 1.5)) { best.o.bad = true; return false; } // (one that doesn't leave the surface, out over a gap: no bridge)
        if (!route.q || len(sub(foot, route.foot)) > 3 || dot(best.u, route.u) < 0.95) route.on = false;
        route.q = best.q; route.u = best.u; route.foot = foot; route.strand = best.o;
      }
      if (!route.q) { if (at) route = null; return false; } // (no strand its way seen: the stalk, as before)
      // line up behind its foot first, then face along it and step on (coming at it from the side, it walked past it, over
      // the edge it starts from); stepping on that hasn't got it onto the silk in STEP_ON s: line up again
      const along = norm(flat(route.u, sp.up)), stage = sub(route.foot, mul(along, 4)), r = len(flat(sub(stage, sp.p), sp.up));
      if (route.on && t - route.on > STEP_ON) { // (twice, and that's not a strand it gets onto: forget it)
        route.on = false;
        if ((route.tries = (route.tries || 0) + 1) >= 2) { route.strand.bad = true; route = null; return false; }
      }
      if (!route.on && r < 1.5) route.on = t + 1e-6; // (when it began stepping on)
      // (turning on the spot first, a tiny step at a time, then walking: turning as it walked, it swung wide of the strand)
      const facing = w => dot(norm(flat(sp.f, sp.up)), w) > Math.cos(25 * DEG);
      if (route.on) { aimAt(add(route.foot, mul(route.u, 10))); B.mode = 'onto the bridge'; A.y = facing(along) ? 0.4 : 0.12; return true; }
      aimAt(stage); B.mode = 'to the bridge'; A.y = r < 3 && !facing(norm(flat(sub(stage, sp.p), sp.up))) ? 0.12 : r < 6 ? 0.4 : 0.6; return true;
    }
    // where a strand seen at q, running u (toward the fly), comes down to a surface on the near side: its foot. Back
    // along it from q to where it first runs within a cm of a surface, and on back as far as it stays that near (the
    // same foot from wherever it was seen: from in front of its end, q is out past the edge)
    const footOf = (q, u) => {
      let r = 0; while (r <= 60 && sp.sdf.solid(sub(q, mul(u, r))).d >= 1) r += 0.5;
      if (r > 60) return q;
      while (r <= 70 && Math.abs(sp.sdf.solid(sub(q, mul(u, r + 0.5))).d) < 1) r += 0.5; // (not into it, where one ends on a surface it slopes down to)
      return sub(q, mul(u, r));
    };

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
