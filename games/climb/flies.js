// climb · flies: robot flies to hunt. They buzz between open spots, land on any surface (walls and ceilings too),
// take off when the spider rushes them, and stick fast in web strands. Painted in the wardrobe's shiny finishes.
//   state: 'fly' | 'land' | 'stuck' | 'eaten' | 'gone'
(function (YS) {
  const { add, sub, mul, dot, cross, len, norm, lerp, clamp, damp } = YS.math;
  const F = YS.FLIES = {
    COUNT: 7, SCALE: 1.5, CRUISE: 4.5, FLEE: 11, CATCH: 0.62,
    SPOOK_RUN: 5.5, SPOOK_WALK: 2.6, SPOOK_SNEAK: 1.3, SPOOK_AIR: 2.2, REACT: 0.2, // how close the spider gets before it is noticed
    GOLD: 0.15, RESPAWN: 4,
  };
  const PAINT = ['#d9dde5.chrome', '#7fd0ff.chrome', '#ff8a50.metal', '#c9a0ff.pearl', '#9dff8a.metal', '#d9dde5.chrome.glitter'];
  const ROOM = { min: [-29, 1, -21], max: [29, 31, 21] };

  YS.Flies = function (sdf, rnd = Math.random) {
    const list = [];
    const inRoom = () => ROOM.min.map((lo, a) => lo + rnd() * (ROOM.max[a] - lo));
    const openSpot = (far, minD = 1.8) => { for (let i = 0; i < 60; i++) { const p = inRoom(); if (sdf.solid(p).d > minD && (!far || len(sub(p, far)) > 10)) return p; } return [0, 16, 0]; };
    function landSpot() { // a point on some surface with room above it
      for (let i = 0; i < 40; i++) {
        let p = inRoom(), e;
        for (let k = 0; k < 6; k++) { e = sdf.solid(p); p = sub(p, mul(e.n, e.d)); }
        const at = add(p, mul(e.n, 0.12)), clear = sdf.solid(add(p, mul(e.n, 0.6)));
        if (clear.d > 0.5 && Math.abs(sdf.solid(at).d - 0.12) < 0.02) return { p: at, n: e.n };
      }
      return null;
    }
    function spawn(fl, far) {
      const gold = rnd() < F.GOLD;
      Object.assign(fl, {
        state: 'fly', p: openSpot(far), v: [0, 0, 0], goal: openSpot(), spot: null, timer: 0, alarm: -1, gold,
        paint: gold ? '#ffcf4a.chrome.glitter' : PAINT[Math.floor(rnd() * PAINT.length)], seed: rnd() * 100, up: [0, 1, 0], fwd: [0, 0, 1],
      });
    }
    for (let i = 0; i < F.COUNT; i++) { const fl = {}; spawn(fl); list.push(fl); }

    const strandAt = p => { for (const s of sdf.strands) { const ab = sub(s.b, s.a), t = clamp(dot(sub(p, s.a), ab) / dot(ab, ab), 0, 1); if (len(sub(p, add(s.a, mul(ab, t)))) < 0.3) return s; } return null; };
    const takeOff = (fl, away) => { fl.state = 'fly'; fl.spot = null; fl.v = mul(norm(add(fl.up, away || [0, 0, 0])), away ? F.FLEE : 3); fl.goal = openSpot(); fl.alarm = -1; };

    // spider: {p, speed, air (bool), sneak (bool), mouth}. Returns what happened: [{type: 'eat', fly}]
    const ev = [];
    function update(dt, spider, t) {
      ev.length = 0;
      for (const fl of list) {
        if (fl.state === 'gone') { fl.timer -= dt; if (fl.timer <= 0) spawn(fl, spider.p); continue; }
        if (fl.state === 'eaten') { fl.p = spider.mouth; fl.timer -= dt; if (fl.timer <= 0) { fl.state = 'gone'; fl.timer = F.RESPAWN; } continue; }
        const toS = sub(fl.p, spider.p), d = len(toS);
        if (d < F.CATCH) { fl.state = 'eaten'; fl.timer = 0.9; ev.push({ type: 'eat', fly: fl }); continue; }
        if (fl.state === 'stuck') { if (!sdf.strands.includes(fl.strand)) takeOff(fl); continue; }
        // does it notice the spider? a rush is seen from further away than a sneak
        const reach = spider.air ? F.SPOOK_AIR : spider.speed > 3 ? F.SPOOK_RUN : spider.sneak || spider.speed < 0.3 ? F.SPOOK_SNEAK : F.SPOOK_WALK;
        if (d < reach && fl.alarm < 0) fl.alarm = F.REACT;
        if (fl.alarm >= 0) { fl.alarm -= dt; if (fl.alarm < 0) { if (fl.state === 'land') takeOff(fl, norm(toS)); else fl.v = add(fl.v, mul(norm(toS), F.FLEE * 0.6)); fl.alarm = -1; fl.flee = 1.2; } }
        if (fl.state === 'land') { fl.timer -= dt; if (fl.timer <= 0) takeOff(fl); continue; }
        // flying: head for the goal with a wobble, keep off surfaces unless landing
        fl.flee = Math.max(0, (fl.flee || 0) - dt);
        const goal = fl.spot ? fl.spot.p : fl.goal, toG = sub(goal, fl.p), dg = len(toG);
        const wob = [Math.sin(t * 3.1 + fl.seed), Math.sin(t * 4.3 + fl.seed * 2) * 0.7, Math.cos(t * 2.7 + fl.seed)];
        const speed = fl.flee > 0 ? F.FLEE : fl.spot ? Math.min(F.CRUISE, 1 + dg * 2) : F.CRUISE;
        fl.v = lerp(fl.v, add(mul(toG, speed / (dg || 1)), mul(wob, 1.6 * (fl.spot ? clamp(dg / 2, 0, 1) : 1))), damp(fl.flee > 0 ? 1.5 : 3, dt));
        const e = sdf.solid(fl.p);
        if (!(fl.spot && dg < 3) && e.d < 1.2) fl.v = add(fl.v, mul(e.n, (1.2 - e.d) * 30 * dt));
        fl.p = add(fl.p, mul(fl.v, dt));
        const s2 = sdf.solid(fl.p); if (s2.d < 0.1) fl.p = add(fl.p, mul(s2.n, 0.1 - s2.d));
        const web = strandAt(fl.p);
        if (web) { fl.state = 'stuck'; fl.strand = web; fl.spot = null; continue; }
        if (fl.spot && dg < 0.25) { fl.state = 'land'; fl.p = fl.spot.p; fl.up = fl.spot.n; fl.timer = 8 + rnd() * 10; fl.spot = null; continue; }
        if (!fl.spot && dg < 1) { if (rnd() < 0.75) { fl.spot = landSpot(); fl.spotT = 8; } if (!fl.spot) fl.goal = openSpot(); }
        if (fl.spot && (fl.spotT -= dt) < 0) { fl.spot = null; fl.goal = openSpot(); } // couldn't get there: try elsewhere
        if (len(fl.v) > 0.5) fl.fwd = norm(fl.v);
        fl.up = norm(lerp(fl.up, [0, 1, 0], damp(4, dt)));
      }
      return ev;
    }

    function frame(fl) {
      let z = sub(fl.fwd, mul(fl.up, dot(fl.fwd, fl.up)));
      z = len(z) > 0.1 ? norm(z) : norm(cross(fl.up, [1, 0.1, 0.3]));
      const x = cross(fl.up, z); // engine frames: x = cross(y, z)
      return { o: sub(fl.p, mul(add(fl.up, z), 0.08)), x, y: fl.up, z };
    }
    function parts(g, t) {
      const out = [], L = YS.look;
      for (const fl of list) {
        if (fl.state === 'gone') continue;
        const flap = fl.state === 'land' ? 0.1 + 0.05 * Math.sin(t * 3 + fl.seed) : fl.state === 'stuck' ? 0.5 + 0.6 * Math.sin(t * 70 + fl.seed) : 0.35 + 0.55 * Math.sin(t * 55 + fl.seed);
        const s = fl.state === 'eaten' ? F.SCALE * Math.max(0.2, fl.timer) : F.SCALE;
        out.push(...YS.flyParts(g, frame(fl), s, {
          body: L.colour(fl.paint, fl.seed), bodyO: { spec: 1 }, wing: L.colour('#bfe6ff.pearl'), wingO: { spec: 0.6 },
          eye: fl.gold ? [1, 0.4, 0.1] : [1, 0.15, 0.1], eyeGlow: 0.85,
        }));
      }
      return out;
    }
    const alive = () => list.filter(f => f.state === 'fly' || f.state === 'land' || f.state === 'stuck');
    return { list, update, parts, alive, spawn };
  };
})(globalThis.YS = globalThis.YS || {});
