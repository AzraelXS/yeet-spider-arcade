// climb · flies: robot flies to hunt. They buzz between open spots, land on any surface (walls and ceilings too),
// take off when the spider rushes them, and stick fast in web strands. Painted in the wardrobe's shiny finishes.
//   state: 'fly' | 'land' | 'stuck' | 'eaten' | 'gone'
// Playing together, one page (the host) runs them with update() and sends snap() to the others, which show them with
// follow() + mirror() and tell the host what they catch (claim()). A page that becomes host carries on with adopt().
(function (YS) {
  const { add, sub, mul, dot, cross, len, norm, lerp, clamp, damp } = YS.math;
  // in centimetres, sized with the spider (YS.CLIMB's L): a fly about 7 mm long, half the spider, as a house fly is
  // next to a bold jumping spider. How near they let it come goes with its size too. But they get about the kitchen
  // in kitchen terms (crossing it in a quarter of a minute, keeping off the walls), and react as quickly as real flies do
  const { L, V } = YS.CLIMB;
  const F = YS.FLIES = {
    COUNT: 10, SCALE: 1.5 * L, CRUISE: 30, FLEE: 45, CATCH: 0.62 * L,
    SPOOK_RUN: 5.5 * L, SPOOK_WALK: 2.6 * L, SPOOK_SNEAK: 1.3 * L, SPOOK_AIR: 2.2 * L, REACT: 0.2, // how close the spider gets before it is noticed
    GOLD: 0.15, RESPAWN: 4, PERCH: [14, 20], // seconds a landed fly stays put: [at least, plus up to]
    LURE_LAND: 0.4, LURE_AIR: 0.25,          // how often a landing, and a wander, is at a lure (the window, the lamp, food, the hob) when there is one
    NEAR_LAND: 0.6, NEAR: [15, 70],           // how often a landing is near a spider (any one), and how near: somewhere to hunt wherever it is
    TOP: 200, STUCK: 2.5,                     // no landing up by the ceiling (but at a lure); seconds getting no nearer before giving up on a goal
  };
  const PAINT = ['#d9dde5.chrome', '#7fd0ff.chrome', '#ff8a50.metal', '#c9a0ff.pearl', '#9dff8a.metal', '#d9dde5.chrome.glitter'];
  const ROOM = { min: [-200, 8, -150], max: [200, 230, 150] }; // where they fly: the kitchen, off its walls

  // lures: [{land: {min, max}, air: {min, max}, on(), weight}], places flies are drawn to, as real ones are to a window
  // or a lamp: they land on what is in the land box, and buzz about in the air box. One with on() only draws them while
  // it says so; weight (1 if not given) is how strongly, next to the others
  // near: {busy(p): no landing here (a fan that is turning), knock(p): a velocity, when something moving hits a fly at p}
  // near.pace: how fast they fly (1; less to practise on). A fly with .calm never notices a spider, one with .wary
  // (0..1) notices it only that much nearer (practice again: env.js)
  YS.Flies = function (sdf, rnd = Math.random, lures = [], near = {}) {
    const list = [], pace = near.pace || 1, CRUISE = F.CRUISE * pace, FLEE = F.FLEE * pace;
    const inBox = b => b.min.map((lo, a) => lo + rnd() * (b.max[a] - lo));
    const lure = k => { // one of the lures that are on, by weight
      const on = lures.filter(l => !l.on || l.on()); if (!on.length || rnd() >= F[k]) return null;
      let w = rnd() * on.reduce((s, l) => s + (l.weight || 1), 0);
      for (const l of on) if ((w -= l.weight || 1) < 0) return l;
      return on[on.length - 1];
    };
    const busy = p => !!(near.busy && near.busy(p));
    // can a fly at a get to b in a straight line? (a goal it can't see would hold it against whatever is in the way:
    // under the table, flies once spent a third of their time pressed against its underside)
    const sees = (a, b) => !a || sdf.march(a, b, 1.5) >= len(sub(b, a)) - 2;
    const openSpot = (far, minD = 12, box = ROOM, from = null) => {
      for (let i = 0; i < 60; i++) { const p = inBox(box); if (sdf.solid(p).d > minD && (!far || len(sub(p, far)) > 70) && (i > 40 || sees(from, p))) return p; }
      return [0, 120, 0];
    };
    const wander = from => { const l = lure('LURE_AIR'); return l ? openSpot(null, 12, l.air, from) : openSpot(null, 12, ROOM, from); };
    let spiders0 = []; // the spiders, as update() last had them (flies land near them: somewhere to hunt wherever one is)
    const nearBox = () => {
      if (!spiders0.length || rnd() >= F.NEAR_LAND) return null;
      const s = spiders0[Math.floor(rnd() * spiders0.length)], r = F.NEAR[1], c = s.p;
      return { min: [c[0] - r, Math.max(0, c[1] - 30), c[2] - r], max: [c[0] + r, c[1] + 30, c[2] + r], from: c };
    };
    function landSpot(from) { // a point on some surface with room above it, that a spider can walk up to and pounce on
      const l = lure('LURE_LAND'), nb = l ? null : nearBox();
      for (let i = 0; i < 40; i++) {
        let p = inBox(l ? l.land : nb || ROOM), e;
        for (let k = 0; k < 6; k++) { e = sdf.solid(p); p = sub(p, mul(e.n, e.d)); }
        const at = add(p, mul(e.n, 0.12 * L)), clear = sdf.solid(add(p, mul(e.n, 4)));
        if (!(clear.d > 3.5 && Math.abs(sdf.solid(at).d - 0.12 * L) < 0.02 * L && !busy(at))) continue;
        if (!l && (e.n[1] < -0.3 || at[1] > F.TOP)) continue; // not upside down (under the table), nor up by the ceiling
        if (nb && len(sub(at, nb.from)) < F.NEAR[0]) continue; // near, not on top of it
        if (i < 30 && !sees(from, at)) continue;
        return { p: at, n: e.n };
      }
      return null;
    }
    function spawn(fl, far) {
      const gold = rnd() < F.GOLD;
      Object.assign(fl, {
        state: 'fly', p: openSpot(far), v: [0, 0, 0], goal: null, spot: null, best: Infinity, stuckT: 0, timer: 0, alarm: -1, gold, feel: 0,
        paint: gold ? '#ffcf4a.chrome.glitter' : PAINT[Math.floor(rnd() * PAINT.length)], seed: rnd() * 100, up: [0, 1, 0], fwd: [0, 0, 1],
      });
    }
    for (let i = 0; i < F.COUNT; i++) { const fl = {}; spawn(fl); list.push(fl); }
    const newGoal = fl => { fl.goal = wander(fl.p); fl.best = Infinity; fl.stuckT = 0; };

    const along = (s, p) => { const ab = sub(s.b, s.a); return clamp(dot(sub(p, s.a), ab) / dot(ab, ab), 0, 1); };
    // how near a spider came to p this frame: along its move from s.from to s.p (a fast swing on the line or a leap goes
    // further in a frame than a fly can be caught across: it used to pass right through). A jump of more than 8 cm in a
    // frame is a spider put somewhere (a reset), not a move
    function nearest(s, p) {
      const a = s.from || s.p, ab = sub(s.p, a), l2 = dot(ab, ab);
      if (l2 < 1e-9 || l2 > 64) return len(sub(p, s.p));
      return len(sub(p, add(a, mul(ab, clamp(dot(sub(p, a), ab) / l2, 0, 1)))));
    }
    const strandAt = p => { for (const s of sdf.strands) if (len(sub(p, lerp(s.a, s.b, along(s, p)))) < 0.3 * L) return s; return null; };
    // the first strand a flying fly's move p0 -> p1 passes through, and where on the move: {s, p} or null. (Checking only
    // where it ends up let a fly skip over silk: it moves about half a centimetre a frame, more than a strand is thick)
    function strandOn(p0, p1) {
      const d1 = sub(p1, p0), a = dot(d1, d1);
      if (a < 1e-9) { const s = strandAt(p1); return s && { s, p: p1 }; }
      let best = null;
      for (const s of sdf.strands) { // closest points of two segments: u along the move, w along the strand
        const d2 = sub(s.b, s.a), r = sub(p0, s.a), e = dot(d2, d2), f = dot(d2, r), b = dot(d1, d2), c = dot(d1, r), den = a * e - b * b;
        let u = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0, w = (b * u + f) / e;
        if (w < 0) { w = 0; u = clamp(-c / a, 0, 1); } else if (w > 1) { w = 1; u = clamp((b - c) / a, 0, 1); }
        const q = add(p0, mul(d1, u));
        if (len(sub(q, add(s.a, mul(d2, w)))) < 0.3 * L && (!best || u < best.u)) best = { s, p: q, u };
      }
      return best;
    }
    const stick = (fl, s) => { fl.state = 'stuck'; fl.strand = s; fl.st = along(s, fl.p); fl.spot = null; }; // st: how far along it
    const takeOff = (fl, away) => { fl.state = 'fly'; fl.spot = null; fl.v = mul(norm(add(fl.up, away || [0, 0, 0])), away ? FLEE : 3 * V * pace); newGoal(fl); fl.alarm = -1; };

    const reachOf = s => s.air ? F.SPOOK_AIR : s.speed > 0.6 * YS.CLIMB.SPEED ? F.SPOOK_RUN : s.sneak || s.speed < 0.3 * V ? F.SPOOK_SNEAK : F.SPOOK_WALK;
    const eatenBy = (fl, spiders) => { const s = spiders.find(s => s.id === fl.by); if (s) fl.p = s.mouth; };
    // spiders: [{id, p, speed, air (bool), sneak (bool), mouth, remote}], this page's own spider first. Every spider
    // spooks them; only this page's spiders (not remote) catch here: the others claim theirs.
    // Returns [{type: 'eat', fly, k}], k: which of the spiders caught it
    const ev = [];
    function update(dt, spiders, t) {
      ev.length = 0;
      const me = spiders[0]; spiders0 = spiders;
      for (const fl of list) {
        if (fl.state === 'gone') { fl.timer -= dt; if (fl.timer <= 0) spawn(fl, me.p); continue; }
        if (fl.state === 'eaten') { eatenBy(fl, spiders); fl.timer -= dt; if (fl.timer <= 0) { fl.state = 'gone'; fl.timer = F.RESPAWN; } continue; }
        const k = spiders.findIndex(s => !s.remote && nearest(s, fl.p) < F.CATCH);
        if (k >= 0) { fl.state = 'eaten'; fl.by = spiders[k].id; fl.timer = 0.9; ev.push({ type: 'eat', fly: fl, k }); continue; }
        if (fl.state === 'stuck') { if (!sdf.strands.includes(fl.strand)) takeOff(fl); else fl.p = lerp(fl.strand.a, fl.strand.b, fl.st); continue; } // strands can move (the fan)
        // does it notice a spider? a rush is seen from further away than a sneak. It runs from the scariest one
        let spider = me, worst = -Infinity;
        // (fl.feel: cm. One that feels footsteps through what it sits on notices a spider moving on a surface that near, sneak
        // or not: practice's flies on the walls, env.js)
        for (const s of spiders) { const w = Math.max(reachOf(s) * (fl.wary ?? 1), fl.feel && s.settled && s.speed > 0.05 * V ? fl.feel : 0) - len(sub(fl.p, s.p)); if (w > worst) { worst = w; spider = s; } }
        const toS = sub(fl.p, spider.p);
        if (worst > 0 && fl.alarm < 0 && !fl.calm) fl.alarm = F.REACT;
        if (fl.alarm >= 0) { fl.alarm -= dt; if (fl.alarm < 0) { if (fl.state === 'land') takeOff(fl, norm(toS)); else fl.v = add(fl.v, mul(norm(toS), FLEE * 0.6)); fl.alarm = -1; fl.flee = 1.2; } }
        if (fl.state === 'land') { fl.timer -= dt; if (fl.timer <= 0 || busy(fl.p)) takeOff(fl); continue; }
        // flying: head for the goal with a wobble, keep off surfaces unless landing
        fl.flee = Math.max(0, (fl.flee || 0) - dt);
        if (!fl.goal) newGoal(fl);
        const goal = fl.spot ? fl.spot.p : fl.goal, toG = sub(goal, fl.p), dg = len(toG);
        const wob = [Math.sin(t * 3.1 + fl.seed), Math.sin(t * 4.3 + fl.seed * 2) * 0.7, Math.cos(t * 2.7 + fl.seed)];
        const speed = fl.flee > 0 ? FLEE : fl.spot ? Math.min(CRUISE, V + dg * 2) : CRUISE;
        fl.v = lerp(fl.v, add(mul(toG, speed / (dg || 1)), mul(wob, 1.6 * V * (fl.spot ? clamp(dg / 14, 0, 1) : 1))), damp(fl.flee > 0 ? 1.5 : 3, dt));
        const e = sdf.solid(fl.p);
        if (!(fl.spot && dg < 20) && e.d < 8) fl.v = add(fl.v, mul(e.n, (8 - e.d) * 30 * dt));
        const was = fl.p;
        fl.p = add(fl.p, mul(fl.v, dt));
        const s2 = sdf.solid(fl.p); if (s2.d < 0.1 * L) fl.p = add(fl.p, mul(s2.n, 0.1 * L - s2.d));
        const hit = near.knock && near.knock(fl.p);
        if (hit) { fl.v = hit; fl.flee = 1.2; fl.spot = null; newGoal(fl); }  // batted away by a fan blade
        const web = strandOn(was, fl.p);
        if (web) { fl.p = web.p; stick(fl, web.s); continue; }
        if (fl.spot && dg < 0.25 * L) { fl.state = 'land'; fl.p = fl.spot.p; fl.up = fl.spot.n; fl.timer = F.PERCH[0] + rnd() * F.PERCH[1]; fl.spot = null; continue; }
        if (!fl.spot && dg < 7) { if (rnd() < 0.75) { fl.spot = landSpot(fl.p); fl.spotT = fl.spot && 3 + 1.5 * len(sub(fl.spot.p, fl.p)) / CRUISE; } if (!fl.spot) newGoal(fl); }
        if (fl.spot && (fl.spotT -= dt) < 0) { fl.spot = null; newGoal(fl); } // couldn't get there: try elsewhere
        // getting no nearer (something in the way after all): give up on it and go somewhere else
        if (fl.spot || dg < fl.best - 2) { fl.best = dg; fl.stuckT = 0; } else if ((fl.stuckT += dt) > F.STUCK && !fl.flee) newGoal(fl); // (a landing has its own time limit)
        if (len(fl.v) > 0.5 * V) fl.fwd = norm(fl.v);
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

    // ---- playing together ----
    const STATES = ['fly', 'land', 'stuck', 'eaten', 'gone'], r2 = x => Math.round(x * 100) / 100, v2 = v => v.map(r2);
    // the host's flies, small enough to send ten times a second
    const snap = () => list.map(fl => [STATES.indexOf(fl.state), v2(fl.p), fl.state === 'fly' ? v2(fl.v) : [0, 0, 0], v2(fl.fwd), v2(fl.up), fl.paint, r2(fl.seed), fl.gold ? 1 : 0, fl.by == null ? null : fl.by]);
    // from the host: where each fly is headed (mirror() glides there). A fly this page has just caught stays caught
    // here for a moment, until the host has heard about it
    function follow(rows) {
      if (!Array.isArray(rows)) return;
      rows.forEach((r, i) => {
        const fl = list[i]; if (!fl || !Array.isArray(r) || !STATES[r[0]]) return;
        if (fl.hold > 0 && r[0] < 3) return;
        const ok = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
        if (![r[1], r[2], r[3], r[4]].every(ok)) return;
        const was = fl.state;
        fl.state = STATES[r[0]]; fl.to = r[1]; fl.v = r[2]; fl.fwd = r[3]; fl.up = r[4];
        if (typeof r[5] === 'string') fl.paint = r[5];
        fl.seed = +r[6] || 0; fl.gold = !!r[7]; fl.by = r[8];
        if (fl.state === 'eaten' && was !== 'eaten') fl.timer = 0.9;
        if (was === 'gone' || len(sub(fl.p, fl.to)) > 40) fl.p = fl.to.slice();
      });
    }
    // not the host: glide toward what the host said, and catch flies this page's spiders reach (send the claims).
    // mine: [{id, p, mouth}], this page's spiders. Returns [{type: 'eat', fly, i (which fly), k (which spider)}]
    function mirror(dt, mine) {
      ev.length = 0;
      for (const [i, fl] of list.entries()) {
        fl.hold = Math.max(0, (fl.hold || 0) - dt);
        if (fl.state === 'gone') continue;
        if (fl.state === 'eaten') { const m = mine.find(s => s.id === fl.by); if (m) fl.p = m.mouth; else if (fl.to) fl.p = lerp(fl.p, fl.to, damp(14, dt)); fl.timer = Math.max(0.2, (fl.timer || 0.9) - dt); continue; }
        if (fl.to) { fl.to = add(fl.to, mul(fl.v, dt)); fl.p = lerp(add(fl.p, mul(fl.v, dt)), fl.to, damp(8, dt)); }
        const k = mine.findIndex(s => nearest(s, fl.p) < F.CATCH);
        if (k >= 0) { fl.state = 'eaten'; fl.by = mine[k].id; fl.timer = 0.9; fl.hold = 1.5; ev.push({ type: 'eat', fly: fl, i, k }); }
      }
      return ev;
    }
    // the host hears another page caught fly i near p: theirs, unless it is gone already or nowhere near
    function claim(i, p, by) {
      const fl = list[i];
      if (!fl || !(fl.state === 'fly' || fl.state === 'land' || fl.state === 'stuck') || len(sub(fl.p, p)) > 17) return false;
      fl.state = 'eaten'; fl.by = by; fl.timer = 0.9; fl.spot = null;
      return true;
    }
    // this page has just become the host: carry on from what the old host last said
    function adopt() {
      for (const fl of list) {
        if (fl.to) fl.p = fl.to; fl.alarm = -1; fl.flee = 0; fl.spot = null; fl.hold = 0;
        if (fl.state === 'fly') newGoal(fl);
        else if (fl.state === 'land') fl.timer = 3 + rnd() * 6;
        else if (fl.state === 'stuck') { const s = strandAt(fl.p); if (s) stick(fl, s); else takeOff(fl); }
        else { fl.state = 'gone'; fl.timer = F.RESPAWN / 2; }
      }
    }
    return { list, update, parts, alive, spawn, snap, follow, mirror, claim, adopt };
  };
})(globalThis.YS = globalThis.YS || {});
