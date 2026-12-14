// climb · match: the fly hunt's rules, without a screen. The kitchen (sdf.js, kitchen.js), the fan, the flies, and
// the spiders played on this page, each a Climber with a ClimbDriver (driver.js) and whoever drives it. game.js draws
// it and plays the page's own spider; a robot's page or a trainer can run it with no page at all.
//   const M = YS.ClimbMatch({ rnd, pace });   pace: how fast the flies go (1, or less for practice)
//     M.add(driver)   M.step(dt)   M.sdf, M.fan, M.cooker, M.flies, M.drivers, M.t
// The first driver added is the page's own spider ("me" playing together, through M.crew: together.js).
(function (YS) {
  const { add, sub, mul, dot, len } = YS.math, { inF, outF } = YS.climbMath;
  const T = YS.CLIMB, KIT = YS.KITCHEN, L = T.L;

  // a seeded random number generator (mulberry32): seed -> function giving 0..1. A match given one plays the same
  // way every time from the same seed and controls (env.js, recorder.js)
  YS.seeded = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

  YS.ClimbMatch = function (opt = {}) {
    const rnd = opt.rnd || Math.random;
    const sdf = YS.Sdf(KIT.solids, 4.8 * T.SIZE, T.RIDE);
    // the ceiling fan, its lamp and their wall switch (fan.js). The lamp draws flies while it is on; the air under the
    // fan blows down on a falling spider
    const fan = YS.Fan(sdf, KIT);
    // the cooker's hob (cooker.js): off to start with. Lit, it burns flies to a crisp, and sends a spider that steps
    // on a ring back to the start (after a yelp and a hop)
    const cooker = YS.Cooker(sdf, KIT);
    // (this match's own copy of the lures: the lamp's follows this match's light)
    const lures = KIT.lures.map(l => l.lamp ? { ...l, on: () => fan.light } : l);
    // the mug of coffee on the table (kitchen.js): a spider that goes in it is fished out, back on the counter, and no
    // fly lands in it
    const MUG = KIT.mug, inCoffee = (p, over = 0) => Math.hypot(p[0] - MUG.c[0], p[2] - MUG.c[2]) < MUG.ri && p[1] < MUG.coffee + over && p[1] > MUG.c[1] - 1;
    const flies = YS.Flies(sdf, rnd, lures, { busy: p => fan.busy(p) || inCoffee(p, 1), knock: fan.knock, pace: opt.pace });
    // splashes: [{p, t, seed}], one for each spider that fell in, while it lasts (scene.js draws the drops)
    const M = { sdf, fan, cooker, flies, drivers: [], t: 0, crew: null, rnd, splashes: [], inCoffee };
    // each spider starts in its own spot along the counter
    M.startAt = n => add(KIT.start, [(n % 2 ? 1 : -1) * 1.5 * L * Math.ceil(n / 2), 0, 0]);
    // a new spider on the kitchen counter: its Climber, ready for a driver
    M.climber = (at = KIT.start) => { const c = YS.Climber(sdf); c.wind = fan.wind; c.rnd = rnd; c.place(at); return c; };
    // back to the start: the spider at its spot (slot), its strands gone, and (alone) the flies all somewhere new
    M.reset = (d, slot = 0, alone = true) => { d.sp.place(M.startAt(slot)); d.sp.clearWebs(); if (alone) for (const fl of flies.list) flies.spawn(fl, d.sp.p); d.resetAim(); };
    // key: what the spider is called on this page (the page's own is 'me', its robots 'bot-1'...): the owner of its
    // shapes in sdf.bodies, and its name to the flies when it has no other
    let made = 0;
    M.add = d => { d.key = d.key || (M.drivers.length ? 'bot-' + ++made : 'me'); M.drivers.push(d); return d; };
    M.remove = d => { const i = M.drivers.indexOf(d); if (i >= 0) M.drivers.splice(i, 1); };
    // what the flies need to know about one of this page's spiders
    // (from: where it was at the start of this frame, so a fly it swings or leaps right through is caught: flies.js)
    // (settled: on a surface a moment, not just landed: flies that feel footsteps feel walking, not the landing)
    M.prey = d => { const sp = d.sp; return { p: sp.p, from: d.fromP || sp.p, settled: (d.groundT || 0) > 0.4, speed: sp.state === 'stick' ? len(sp.v) : 0, air: sp.state === 'air', sneak: d.sneaking, mouth: sp.mouth(), key: d.key }; };

    // ---- spiders on spiders: what each of this page's spiders can climb, and riding on what it stands on ----
    const BODY_K = 0.25 * L, RIDE_REACH = 1.6, byKey = k => M.drivers.find(d => d.key === k);
    // d's world of bodies: the others playing (for this page's own spider, as together.js picked them), and this
    // page's other spiders. Like together.js: walking or leaping it climbs any of them; standing still only one
    // under it (or the one it rides), so a climber doesn't shove it about; and it never stands on its own rider
    function bodiesFor(d, remote) {
      const sp = d.sp, going = sp.state === 'air' || len(sp.v) > 0.5 * T.V, out = remote.slice();
      for (const e of M.drivers) {
        if (e === d || (e.on && e.on.key === d.key)) continue;
        if (going || (d.on && d.on.key === e.key) || dot(sub(e.sp.p, sp.p), sp.up) < -0.1 * T.SIZE) out.push(...e.sp.shapes(e.key, BODY_K));
      }
      return out;
    }
    // where a spider on this page is, this frame and last: to carry what rides on it
    const framesOf = k => { const e = byKey(k); return e && e.F ? { Fprev: e.Fprev, F: e.F, id: e.netId, name: e.name } : null; };
    M.framesOf = framesOf;

    // a spider caught a fly
    function ate(d, fl) {
      d.caught += fl.gold ? 3 : 1; d.eatT = 0.9; d.sinceAte = 0;
      d.feel('eat', fl);
      d.say(fl.gold ? 'Golden fly! +3' : ['Crunch!', 'Got one!', 'Yum, robot fly', 'Snack time'][d.caught % 4], 900);
    }

    // a spider on a lit ring: "Ow, hot!", a hop up and off it, and a moment later it is back at the start (its spot:
    // slot, as M.reset). d.burnT counts down the hop. It feels 'burn' (env.js counts them)
    function scorch(d, dt) {
      const sp = d.sp;
      if (d.burnT > 0) {
        if ((d.burnT -= dt) > 0) return;
        d.burnT = 0;
        sp.cut(); sp.place(M.startAt(d.slot != null ? d.slot : d === M.drivers[0] && M.crew ? M.crew.slot() : Math.max(0, M.drivers.indexOf(d)))); d.resetAim();
        d.say('Back to the start. Phew!', 1000);
        return;
      }
      if (!cooker.scorches(sp)) return;
      const r = cooker.rings.reduce((a, b) => Math.hypot(sp.p[0] - a.c[0], sp.p[2] - a.c[2]) < Math.hypot(sp.p[0] - b.c[0], sp.p[2] - b.c[2]) ? a : b);
      let out = [sp.p[0] - r.c[0], 0, sp.p[2] - r.c[2]]; const o = Math.hypot(out[0], out[2]);
      out = o > 0.5 ? mul(out, 1 / o) : [0, 0, 1];
      if (d.charge >= 0) d.charge = -1;
      sp.cut(); sp.leap(add(mul(out, 22), [0, 48, 0]));
      d.burnT = YS.COOKER.BACK;
      d.say(['Ow ow ow, hot!', 'Yowch! Hot feet!', 'Eek, too hot!'][Math.floor(rnd() * 3)], 1100); d.feel('burn');
    }

    // a spider in the coffee: "Splash!", brown drops fly up, and a moment later it is back at its spot on the counter
    // (as a burnt one is). d.dunkT counts down to that. It feels 'splash'
    const DUNK = 0.6, SPLASH = 1;
    function dunk(d, dt) {
      const sp = d.sp;
      if (d.dunkT > 0) {
        if ((d.dunkT -= dt) > 0) return;
        d.dunkT = 0;
        sp.cut(); sp.place(M.startAt(d.slot != null ? d.slot : d === M.drivers[0] && M.crew ? M.crew.slot() : Math.max(0, M.drivers.indexOf(d)))); d.resetAim();
        d.say('Back on the counter, all wet!', 1100);
        return;
      }
      if (d.burnT > 0 || !inCoffee(sp.p)) return;
      if (d.charge >= 0) d.charge = -1;
      sp.cut(); d.dunkT = DUNK;
      M.splashes.push({ p: [sp.p[0], MUG.coffee, sp.p[2]], t: 0, seed: rnd() * 10 });
      d.say(['Splash! Coffee bath!', 'Sploosh! Too hot, too wet!', 'Blub blub! Coffee!'][Math.floor(rnd() * 3)], 1100); d.feel('splash');
    }

    // ---- one frame ----
    M.step = dt => {
      const ds = M.drivers, me = ds[0], crew = M.crew;
      for (const d of ds) { d.fromP = d.sp.p; d.before(dt); }
      // the fan: standing on it, a spider goes round with it, until it pulls harder than the feet can grip. Its blades
      // cut the silk they sweep through (this page's strands here; the others' on their own pages)
      const onFan = ds.map(d => fan.under(d.sp));
      for (const s of fan.update(dt)) (s.maker || me.sp).unweb(s);
      ds.forEach((d, i) => {
        const sp = d.sp, was = d.riding;
        d.riding = sp.onFan = onFan[i];
        if (onFan[i]) {
          sp.carry(fan.F0, fan.F1);
          if (fan.pull(sp.p) > YS.FAN.GRIP) { sp.cut(); sp.leap(fan.fling(sp.p, sp.n)); d.riding = sp.onFan = false; d.say('Wheeee!', 1000); d.feel('fling'); }
          else if (!was && fan.w > 0.3) d.say('Riding the fan!', 900);
        }
        // a safety line glued to the fan turns with it (every point of it: a corner it bends round on the blade too),
        // and is never cut by it: hang on it and the fan whirls you round. A line pulled past its length while the
        // spider is on something yanks it off
        const li = sp.line;
        if (li && li.fan === undefined) li.fan = fan.holds(li.pts[0]);
        if (li && li.fan) {
          if (fan.w) li.pts = li.pts.map(q => outF(fan.F1, inF(fan.F0, q)));
          if (sp.hanging() && Math.abs(fan.w) > 0.5 * YS.FAN.SPIN && !d.whirled) { d.whirled = true; d.say(['Wheeee! Carnival ride!', 'Round and round!', 'Spinny spider!'][Math.floor(rnd() * 3)], 1200); d.feel('fling'); }
          if (sp.state === 'stick' && !d.riding && sp.lineLen() > T.LINE + 8) { const a = li.pts[li.pts.length - 1]; sp.leap(add(mul(sub(a, sp.p), 1.5 / (len(sub(a, sp.p)) || 1) * 100), [0, 40, 0])); li.taut = true; li.L = T.LINE; }
        } else if (sp.line && fan.cutting()) {
          const q = [...sp.line.pts, sp.p];
          if (d.riding || q.some((a, k) => k && fan.crosses(q[k - 1], a))) { sp.cut(); d.say('The fan cut your line!', 1100); d.feel('lineCut'); }
        }
        // the ride (and the camera turning with it, game.js) ends the moment it isn't hanging from the fan: a line
        // cut mid-whirl too, or the next line it hangs from would whirl the camera as if it were still on the fan
        if (!sp.hanging() || !(sp.line && sp.line.fan)) d.whirled = false;
        d.wasAir = sp.state === 'air';
      });
      for (const d of ds) { d.Fprev = d.F || d.sp.drawFrame(); d.F = d.sp.drawFrame(); }
      // the others playing, and this page's own spider riding on them (together.js)
      if (crew && me) crew.tick(dt, { sneak: me.sneaking, squint: me.charge >= 0 || me.sneaking, eatT: me.eatT, caught: me.caught });
      const solo = ds.length < 2, remote = solo ? null : sdf.bodies.slice(), everyone = solo ? null : crew ? crew.shapesAll() : [];
      for (const d of ds) {
        const sp = d.sp;
        if (!solo) {
          sdf.bodies = bodiesFor(d, d === me ? remote : everyone);
          if (d !== me) { // a robot rides what it stands on (this page's own spider rides with together.js)
            const under = sp.state === 'stick' ? sdf.bodyAt(sp.p, T.RIDE * RIDE_REACH) : null, fr = under && (framesOf(under.owner) || (crew && crew.frameOf(under.owner)));
            d.on = under ? { key: under.owner, F: fr && fr.F } : null;
            if (fr && fr.Fprev && fr.F) sp.carry(fr.Fprev, fr.F);
          }
        }
        sp.step(dt, d.inp);
        // landed on the switch, or walked into a lever
        const landed = d.wasAir && sp.state === 'stick', k = landed ? fan.press(sp.contact(), sp) : fan.nudge(sp, dt);
        if (k) d.flipped(k);
        const h = landed ? cooker.press(sp.contact(), sp) : cooker.nudge(sp, dt);
        if (h) d.flipped(h);
        scorch(d, dt); dunk(d, dt);
      }
      for (const f of M.splashes) f.t += dt;
      if (M.splashes.length && M.splashes[0].t > SPLASH) M.splashes = M.splashes.filter(f => f.t <= SPLASH);
      if (!solo) sdf.bodies = bodiesFor(me, remote); // left as this page's own spider sees them, for together.js
      // the flies: together, the host runs them (crew.hunt); alone, this page does
      if (me) {
        const prey = ds.map(M.prey), ev = crew ? crew.hunt(dt, prey, M.t) : flies.update(dt, prey.map(x => ({ ...x, id: x.key })), M.t);
        for (const e of ev) ate(ds[e.k || 0], e.fly);
      }
      // a lit ring burns any fly that touches it, or flies in the hot air over it, to a crisp (where the flies are run)
      cooker.update(dt);
      if (cooker.on && (!crew || crew.isHost())) for (const fl of flies.list) {
        if ((fl.state === 'fly' || fl.state === 'land' || fl.state === 'stuck') && cooker.burns(fl.p)) { cooker.crisp(fl); fl.state = 'gone'; fl.timer = YS.FLIES.RESPAWN; fl.spot = null; }
      }
      for (const d of ds) {
        const sp = d.sp;
        d.eatT = Math.max(0, d.eatT - dt); d.sinceAte = (d.sinceAte || 0) + dt; d.groundT = sp.state === 'air' ? 0 : (d.groundT || 0) + dt;
        if (sp.caught) { sp.caught = false; d.say('The line caught you', 1000); d.feel('caught'); }
        if (sp.hit > 140) d.feel('thud', sp.hit);
        sp.hit = 0;
      }
      M.t += dt;
      for (const d of ds) d.after(dt);
    };
    return M;
  };
})(globalThis.YS = globalThis.YS || {});
