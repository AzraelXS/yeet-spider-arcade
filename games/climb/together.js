// climb · together: the fly hunt with everyone else on the home server (engine/net.js, server.py /api/live).
//   - the others' spiders show up in their own outfits, with their names (and flies caught) over them. Each page
//     sends its spider's body 20 times a second; here it is shown a moment late, smoothly between those, and the
//     legs step for themselves on this side (Climber.puppet)
//   - everyone's web strands are shared: walk on them, trap flies in them, snip them. The server keeps them for
//     whoever comes in later, until everyone has gone
//   - one page, the host, runs the flies for everyone (flies.js); the others show them and claim what they catch
//   - the fan (fan.js): its switches are everyone's (a flip goes to all), the host sends where the blades are, and a
//     spider riding it sends where it is on it, like a rider on another spider
//   - spiders can climb on each other: every other spider is two capsules in the world (sdf.bodies), and one standing
//     on another is carried along by it. A rider sends where it is on its carrier (in the carrier's own frame), so
//     on every page it sits on the carrier as shown there, however late the messages are
//   - robot spiders (bots.js) this page plays: each joins the room as a spider of its own ('bot+'), which the server
//     names (a robot always shows as one) and this page speaks for ('as': its id). They hunt, ride and are ridden
//     like anyone; they go home with the page
// Opened from disk, or with nobody else around, it changes nothing: the game plays alone as before.
(function (YS) {
  const { add, sub, mul, dot, len, lerp } = YS.math;
  const { inF, outF, dirIn, dirOut } = YS.climbMath, T = YS.CLIMB;
  const BODY_K = 0.25 * T.L, RIDE_REACH = 1.6; // corner rounding where a spider meets the floor; how near (x RIDE) counts as on it
  const SEND = 1 / 20, FLY_SEND = 1 / 10, DELAY = 0.12, BUF = 24;
  const r2 = x => Math.round(x * 100) / 100, r3 = x => Math.round(x * 1000) / 1000, v3 = v => v.map(r3);
  const ok3 = v => Array.isArray(v) && v.length === 3 && v.every(x => Number.isFinite(x) && Math.abs(x) < 1e4);
  const nl = (a, b, t) => { const v = lerp(a, b, t), l = len(v); return l > 1e-6 ? mul(v, 1 / l) : b; };
  const now = () => performance.now() / 1000;

  // joined(slot): called on coming into a room with others in it; slot (0..4) is this page's own start spot.
  // fan: the kitchen's fan (fan.js), or none. opt.offline: never connect and say nothing (a replay, recorder.js).
  // opt.cooker: the hob (cooker.js). Its switch rides on the fan's messages (hob: on or off), and so do the host's
  // crisped flies (cr: where each was), for the others to see the smoke
  YS.ClimbTogether = function (sp, sdf, flies, joined, fan, opt = {}) {
    const others = new Map(); // id -> {id, name, look, c (a Climber), buf: [{ts, o}], off, sneak, squint, eat, caught, seen, tag}
    const tags = opt.offline ? null : document.getElementById('tags'), toast = opt.offline ? () => {} : (m, ms) => YS.ui.toast(m, ms);
    let sendT = 0, flyT = 0, stamp = 0, on = null, onSince = 0, meF = null;
    // this page's robots: {key, name, look, ref, id (the room's, once it answers), d (its driver)}.
    // locals(key) -> {Fprev, F, id} for a spider played on this page (match.js sets it), to ride on
    const bots = [];
    let locals = () => null;
    const net = opt.offline ? null : YS.Net('climb', { look: () => YS.look.current, welcome, join, leave, host, lost, full, message });
    const myId = () => net && net.open ? net.id : 'me';

    // ---- the others ----
    function look(L) { try { return L ? YS.look.clean(L) : YS.look.fresh(); } catch (e) { return YS.look.fresh(); } }
    function add1(p) {
      if (others.has(p.id)) return others.get(p.id);
      const tag = document.createElement('div'); tag.className = 'tag'; tag.hidden = true;
      const nm = document.createElement('b'); nm.textContent = p.name || 'Spider'; const n = document.createElement('span');
      tag.append(nm, n); if (tags) tags.append(tag);
      const o = { id: p.id, name: p.name || 'Spider', look: look(p.look), c: YS.Climber(sdf), buf: [], off: null, sneak: false, squint: false, eat: 0, caught: 0, seen: false, tag, count: n };
      others.set(p.id, o);
      return o;
    }
    function drop(id) { const o = others.get(id); if (o) { o.tag.remove(); others.delete(id); } }
    const names = list => list.length < 3 ? list.join(' and ') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];

    // ---- web strands ----
    // a strand glued to the fan carries its ends in the fan's own frame too (fa, fb), so it turns with every page's fan
    const wire = s => { if (fan) fan.tag(s); return { id: s.id, a: v3(s.a), b: v3(s.b), r: s.r, web: s.web || null, ...(s.fa && { fa: v3(s.fa) }), ...(s.fb && { fb: v3(s.fb) }) }; };
    function strandIn(s) {
      if (!s || typeof s.id !== 'string' || !ok3(s.a) || !ok3(s.b) || !(s.r > 0 && s.r <= 1)) return;
      const web = typeof s.web === 'string' ? (look({ web: s.web }).web || null) : null;
      const at = sdf.strands.findIndex(x => x.id === s.id), it = { type: 'cap', a: s.a, b: s.b, r: s.r, id: s.id, web };
      if (fan) { it.fanChecked = true; it.len0 = len(sub(s.b, s.a)); if (ok3(s.fa)) it.fa = s.fa; if (ok3(s.fb)) it.fb = s.fb; }
      if (at >= 0) { if (!sdf.strands[at].mine) sdf.strands[at] = it; } else sdf.strands.push(it);
    }
    function strandsOut(ids) { for (const id of ids) { const i = sdf.strands.findIndex(x => x.id === id); if (i >= 0) sdf.strands.splice(i, 1); } }
    sp.onWeb = (kind, s) => { if (net) net.send(kind === 'add' ? { t: 'web+', s: wire(s) } : { t: 'web-', ids: [s.id] }); };

    // ---- what the server says ----
    function welcome(m) {
      for (const id of [...others.keys()]) drop(id);
      for (const p of m.peers || []) add1(p);
      // the room's strands, plus mine it doesn't have yet (made before connecting, or while the connection was down)
      const mine = sdf.strands.filter(s => s.mine), theirs = new Set((m.strands || []).map(s => s.id));
      strandsOut(sdf.strands.filter(s => !s.mine).map(s => s.id));
      for (const s of m.strands || []) strandIn(s);
      for (const s of mine) if (!theirs.has(s.id)) net.send({ t: 'web+', s: wire(s) });
      if (others.size) toast(`Hunting with ${names([...others.values()].map(o => o.name))}!`, 1800);
      if (joined && others.size) joined(1 + (m.you - 1) % 4);
      for (const b of bots) { b.id = b.d.netId = null; enlist(b); } // the robots come along (a new connection, so again)
    }
    const enlist = b => net && net.open && net.send({ t: 'bot+', ref: b.key, name: b.name, look: b.look });
    function join(p) { const o = add1(p); toast(p.bot ? `${p.owner || 'Someone'} brought a robot friend: ${o.name}!` : `${o.name} joined the hunt!`, 1500); sendT = SEND; }
    function leave(p) { const o = others.get(p.id); if (o) toast(`${o.name} went home`, 1300); drop(p.id); }
    function host(mine) { if (mine) { flies.adopt(); if (fan) fan.adopt(); } }
    const ck = opt.cooker, hobOf = () => ck ? { hob: ck.on } : {};
    if (fan) fan.onFlip = () => { if (net) net.send({ t: 'fan', light: fan.light, spin: fan.spin, ...hobOf() }); };
    if (fan && ck) ck.onFlip = fan.onFlip;
    if (fan && ck) ck.onCrisp = fl => { if (net && net.isHost() && others.size) net.send({ t: 'fan', ...fan.snap(), hob: ck.on, cr: [v3(fl.p)] }); };
    function lost() { const had = others.size; for (const id of [...others.keys()]) drop(id); if (had) toast('Lost the arcade server', 1500); }
    function full() { toast('The kitchen is full!', 1800); }
    function message(m) {
      if (m.t === 's') return state(m);
      if (m.t === 'bot') { const b = bots.find(x => x.key === m.ref); if (b) { b.id = b.d.netId = Number.isInteger(m.id) ? m.id : null; if (!b.id) toast('No room for a robot in this kitchen', 1500); } return; }
      if (m.t === 'flies') { if (!net.isHost() && m.from === net.host) flies.follow(m.f); return; }
      if (m.t === 'eat') { if (net.isHost() && Number.isInteger(m.i) && ok3(m.p)) flies.claim(m.i, m.p, m.from); return; }
      if (m.t === 'fan' && fan) { // the host's, or a flip
        const theHost = m.from === net.host && !net.isHost();
        if (theHost) fan.follow(m); else fan.set(m.light, m.spin);
        if (ck && typeof m.hob === 'boolean') { if (theHost) ck.follow(m.hob); else ck.set(m.hob); }
        if (ck && theHost && Array.isArray(m.cr)) for (const p of m.cr.slice(0, 4)) if (ok3(p)) ck.crisp({ p });
        return;
      }
      if (m.t === 'web+') return strandIn(m.s);
      if (m.t === 'web-' && Array.isArray(m.ids)) strandsOut(m.ids.filter(i => typeof i === 'string'));
    }
    function state(m) {
      const o = others.get(m.from);
      if (!o || !Number.isFinite(m.ts) || ![m.p, m.up, m.n, m.f, m.v].every(ok3) || (m.st !== 'stick' && m.st !== 'air')) return;
      let line = null;
      if (m.li && Array.isArray(m.li.pts) && m.li.pts.length && m.li.pts.length <= 12 && m.li.pts.every(ok3)) line = { pts: m.li.pts, taut: !!m.li.taut };
      const t = now(), lag = t - m.ts;
      o.off = o.off === null || lag < o.off ? lag : o.off + 0.0005; // the quickest a message has come: clock gap + least delay
      const last = o.buf[o.buf.length - 1];
      if (last && m.ts <= last.ts) return;
      const rel = (typeof m.on === 'number' || typeof m.on === 'string') && [m.lp, m.lu, m.ln, m.lf].every(ok3) ? { on: m.on, lp: m.lp, lu: m.lu, ln: m.ln, lf: m.lf } : { on: null };
      o.buf.push({ ts: m.ts, o: { p: m.p, up: m.up, n: m.n, f: m.f, v: m.v, state: m.st, airT: +m.at || 0, squash: +m.q || 0, line, ...rel } });
      if (o.buf.length > BUF) o.buf.shift();
      const u = Array.isArray(m.u) && m.u.length === 3 && m.u.every(Number.isFinite) ? m.u.map(x => Math.max(-1, Math.min(1, x))) : [0, 0, 0];
      o.u = { w: Math.max(0, u[0]), l: u[1], r: u[2] }; // uppies: the front legs raised
      o.lt = Number.isFinite(m.lt) ? Math.max(-0.5, Math.min(0.5, m.lt)) : 0; // its lean (looking up or down)
      o.sneak = !!m.sn; o.squint = !!m.sq; o.caught = m.c | 0;
      if (m.et > 0.5 && o.eat <= 0) o.eat = 0.9;
    }

    // where another spider is now: a moment behind, between the two messages around then
    function body(o) {
      const b = o.buf, rt = now() - o.off - DELAY;
      if (!b.length) return null;
      let i = b.length - 1; while (i > 0 && b[i - 1].ts > rt) i--;
      const B = b[i], A = b[i - 1];
      if (!A || rt >= B.ts) { // past the newest: carry on a little the way it was going
        const ahead = Math.min(0.2, Math.max(0, rt - B.ts));
        return { ...B.o, p: add(B.o.p, mul(B.o.v, ahead)) };
      }
      const k = Math.max(0, Math.min(1, (rt - A.ts) / (B.ts - A.ts))), a = A.o, c = B.o, near = k < 0.5 ? a : c;
      const ride = a.on !== null && a.on === c.on; // on the same spider both times: slide along its back
      return { p: lerp(a.p, c.p, k), up: nl(a.up, c.up, k), n: nl(a.n, c.n, k), f: nl(a.f, c.f, k), v: lerp(a.v, c.v, k),
        state: near.state, airT: lerp([a.airT], [c.airT], k)[0], squash: a.squash + (c.squash - a.squash) * k, line: near.line,
        on: near.on, lp: ride ? lerp(a.lp, c.lp, k) : near.lp, lu: ride ? nl(a.lu, c.lu, k) : near.lu, ln: ride ? nl(a.ln, c.ln, k) : near.ln, lf: ride ? nl(a.lf, c.lf, k) : near.lf };
    }

    // ---- every frame ----
    // mine: {sneak, squint, eatT, caught}
    // one other spider for this frame: where it is (on whatever it rides, placed first), legs stepping
    function show(o, dt, depth = 0) {
      if (o.stamp === stamp) return o.F;
      o.stamp = stamp; o.Fprev = o.F;
      const s = body(o); if (!s) return null;
      let Fc = null;
      if (s.on !== null && s.on !== undefined) {
        if (s.on === myId()) Fc = meF;
        else if (s.on === 'fan') Fc = fan ? fan.F1 : null;
        else if (others.has(s.on)) { if (depth < 4) Fc = show(others.get(s.on), dt, depth + 1); }
        else { const b = bots.find(x => x.id === s.on); if (b) Fc = b.d.F; }
      }
      if (Fc) {
        s.p = outF(Fc, s.lp); s.up = dirOut(Fc, s.lu); s.n = dirOut(Fc, s.ln); s.f = dirOut(Fc, s.lf);
        if (o.carF && o.carOn === s.on) o.c.carry(o.carF, Fc); // its feet ride along too
      }
      o.carF = Fc; o.carOn = Fc ? s.on : null; o.on = s.on;
      const all = sdf.bodies; sdf.bodies = all.filter(b => b.owner !== o.id); // its feet don't stand on itself
      s.u = o.u; s.lt = o.lt; o.c.puppet(s, dt); sdf.bodies = all;
      o.seen = true; o.F = o.c.drawFrame();
      return o.F;
    }
    function tick(dt, mine) {
      // what this spider is standing on, from last frame: another spider carries it along
      const under = sp.state === 'stick' ? sdf.bodyAt(sp.p, T.RIDE * RIDE_REACH) : null, was = on;
      on = under ? under.owner : null;
      if (on !== null && on !== was && now() - onSince > 2) { const o = others.get(on) || locals(on); if (o) toast(`Piggyback on ${o.name}!`, 1200); }
      if (on !== null) onSince = now();
      meF = sp.drawFrame(); stamp++;
      for (const o of others.values()) { o.eat = Math.max(0, o.eat - dt); show(o, dt); }
      const ride = on !== null && (others.get(on) || locals(on));
      if (ride && ride.Fprev && ride.F) sp.carry(ride.Fprev, ride.F);
      // the others are something to climb: one under this spider holds it up; walking or leaping, it climbs onto any.
      // Standing still it isn't shoved about by spiders climbing it, and it never stands on its own rider
      sdf.bodies.length = 0;
      const going = sp.state === 'air' || len(sp.v) > 0.5 * T.V;
      for (const o of others.values()) {
        if (!o.seen || o.on === myId()) continue;
        if (going || o.id === on || dot(sub(o.c.p, sp.p), sp.up) < -0.1 * T.SIZE) sdf.bodies.push(...o.c.shapes(o.id, BODY_K));
      }
      if (!net || !net.open) return;
      sendT += dt; flyT += dt;
      if (sendT >= SEND) {
        sendT = 0;
        const s = sp.snap();
        const m = { t: 's', ts: r3(now()), p: v3(s.p), up: v3(s.up), n: v3(s.n), f: v3(s.f), v: s.v.map(r2), st: s.state, at: r2(s.airT), q: r3(s.squash),
          li: s.line ? { pts: s.line.pts.map(v3), taut: s.line.taut } : null, sn: mine.sneak ? 1 : 0, sq: mine.squint ? 1 : 0, u: [s.u.w, s.u.l, s.u.r].map(r2), lt: r2(sp.leanWant), et: r2(mine.eatT), c: mine.caught };
        const RF = ride && ride.F ? ride.F : fan && sp.onFan ? fan.F1 : null;
        const onId = RF === fan?.F1 ? 'fan' : others.has(on) ? on : ride && ride.id;
        if (RF && onId != null) Object.assign(m, { on: onId, lp: v3(inF(RF, s.p)), lu: v3(dirIn(RF, s.up)), ln: v3(dirIn(RF, s.n)), lf: v3(dirIn(RF, s.f)) });
        net.send(m);
        for (const b of bots) if (b.id) net.send(spiderMsg(b));
      }
      if (flyT >= FLY_SEND) { flyT = 0; if (net.isHost() && others.size) { net.send({ t: 'flies', f: flies.snap() }); if (fan) net.send({ t: 'fan', ...fan.snap(), ...hobOf() }); } }
    }
    // a robot of this page, as the others see it (like this page's own spider, speaking 'as' the robot)
    function spiderMsg(b) {
      const d = b.d, c = d.sp, s = c.snap(), u = s.u;
      const m = { t: 's', as: b.id, ts: r3(now()), p: v3(s.p), up: v3(s.up), n: v3(s.n), f: v3(s.f), v: s.v.map(r2), st: s.state, at: r2(s.airT), q: r3(s.squash),
        li: s.line ? { pts: s.line.pts.map(v3), taut: s.line.taut } : null, sn: d.sneaking ? 1 : 0, sq: d.charge >= 0 || d.sneaking ? 1 : 0, u: [u.w, u.l, u.r].map(r2), lt: r2(c.leanWant), et: r2(d.eatT), c: d.caught };
      const RF = d.riding ? (fan && fan.F1) : d.on && d.on.F, onId = d.riding ? 'fan' : d.on && (d.on.key === 'me' ? myId() : others.has(d.on.key) ? d.on.key : (bots.find(x => x.key === d.on.key) || {}).id);
      if (RF && onId != null) Object.assign(m, { on: onId, lp: v3(inF(RF, s.p)), lu: v3(dirIn(RF, s.up)), ln: v3(dirIn(RF, s.n)), lf: v3(dirIn(RF, s.f)) });
      return m;
    }
    // the flies for this frame. mine: this page's spiders [{p, speed, air, sneak, mouth, key}], its own first. Host: run
    // them, scared of every spider here. Otherwise: show the host's, and tell the host what these catch.
    // Returns flies.update's events (k: which of mine caught it)
    const idOf = x => x.key === 'me' ? myId() : (bots.find(b => b.key === x.key) || {}).id || x.key;
    function hunt(dt, list, t) {
      const mine = list.map(x => ({ ...x, id: idOf(x) }));
      if (net && !net.isHost()) {
        const ev = flies.mirror(dt, mine);
        for (const e of ev) net.send({ t: 'eat', i: e.i, p: v3(mine[e.k].p), to: net.host, ...(Number.isInteger(mine[e.k].id) && e.k ? { as: mine[e.k].id } : {}) });
        return ev;
      }
      const all = [...mine];
      for (const o of others.values()) if (o.seen) {
        const c = o.c;
        all.push({ id: o.id, p: c.p, speed: c.state === 'stick' ? len(c.v) : 0, air: c.state === 'air', sneak: o.sneak, mouth: c.mouth(), remote: true });
      }
      return flies.update(dt, all, t);
    }
    // name tags over the others (dimmed when something is in the way: they still show where everyone is)
    function label(cam, W, H) {
      for (const o of others.values()) {
        const at = add(o.c.p, mul(o.c.up, 0.75 * T.L)), q = o.seen && cam.project(at, W, H);
        if (!q || q[0] < -60 || q[0] > W + 60 || q[1] < -30 || q[1] > H + 30) { o.tag.hidden = true; continue; }
        o.tag.hidden = false;
        o.tag.style.transform = `translate(${q[0].toFixed(1)}px, ${q[1].toFixed(1)}px) translate(-50%, -100%)`;
        const far = len(sub(at, cam.eye));
        o.tag.classList.toggle('behind', sdf.march(cam.eye, at, 0) < far - 0.3 * T.L);
        const n = o.caught ? ` · ${o.caught}` : ''; if (o.count._v !== n) { o.count._v = n; o.count.textContent = n; }
      }
    }

    // a robot joins (bots.js): b = {name, look, d (its driver, already in the match)}; and goes home
    function addBot(b) { b.key = b.d.key; b.id = b.d.netId = null; bots.push(b); b.d.sp.onWeb = sp.onWeb; enlist(b); }
    function removeBot(b) { const i = bots.indexOf(b); if (i < 0) return; bots.splice(i, 1); if (b.id && net) net.send({ t: 'bot-', id: b.id }); }
    // every other spider as something to climb (a robot of this page uses all of them)
    const shapesAll = () => [...others.values()].filter(o => o.seen).flatMap(o => o.c.shapes(o.id, BODY_K));
    return {
      net, tick, hunt, label, addBot, removeBot, shapesAll, setLocals: f => { locals = f; },
      frameOf: id => { const o = others.get(id); return o && o.F ? { Fprev: o.Fprev, F: o.F } : null; },
      others: () => [...others.values()].filter(o => o.seen),
      crew: () => [...others.values()].map(o => o.name),
      slot: () => net && net.open && others.size ? 1 + (net.id - 1) % 4 : 0,
      riding: () => { const o = on !== null && others.get(on); return o ? o.name : null; },
      alone: () => !net || !net.open || !others.size,
      isHost: () => !net || net.isHost(),
    };
  };
})(globalThis.YS = globalThis.YS || {});
