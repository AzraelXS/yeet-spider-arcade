// climb · together: the fly hunt with everyone else on the home server (engine/net.js, server.py /api/live).
//   - the others' spiders show up in their own outfits, with their names (and flies caught) over them. Each page
//     sends its spider's body 20 times a second; here it is shown a moment late, smoothly between those, and the
//     legs step for themselves on this side (Climber.puppet)
//   - everyone's web strands are shared: walk on them, trap flies in them, snip them. The server keeps them for
//     whoever comes in later, until everyone has gone
//   - one page, the host, runs the flies for everyone (flies.js); the others show them and claim what they catch
// Opened from disk, or with nobody else around, it changes nothing: the game plays alone as before.
(function (YS) {
  const { add, sub, mul, len, lerp } = YS.math;
  const SEND = 1 / 20, FLY_SEND = 1 / 10, DELAY = 0.12, BUF = 24;
  const r2 = x => Math.round(x * 100) / 100, r3 = x => Math.round(x * 1000) / 1000, v3 = v => v.map(r3);
  const ok3 = v => Array.isArray(v) && v.length === 3 && v.every(x => Number.isFinite(x) && Math.abs(x) < 1e4);
  const nl = (a, b, t) => { const v = lerp(a, b, t), l = len(v); return l > 1e-6 ? mul(v, 1 / l) : b; };
  const now = () => performance.now() / 1000;

  // joined(n): called on coming into a room with n others already in it
  YS.ClimbTogether = function (sp, sdf, flies, joined) {
    const others = new Map(); // id -> {id, name, look, c (a Climber), buf: [{ts, o}], off, sneak, squint, eat, caught, seen, tag}
    const tags = document.getElementById('tags'), toast = (m, ms) => YS.ui.toast(m, ms);
    let sendT = 0, flyT = 0;
    const net = YS.Net('climb', { look: () => YS.look.current, welcome, join, leave, host, lost, full, message });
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
    const wire = s => ({ id: s.id, a: v3(s.a), b: v3(s.b), r: s.r, web: s.web || null });
    function strandIn(s) {
      if (!s || typeof s.id !== 'string' || !ok3(s.a) || !ok3(s.b) || !(s.r > 0 && s.r <= 1)) return;
      const web = typeof s.web === 'string' ? (look({ web: s.web }).web || null) : null;
      const at = sdf.strands.findIndex(x => x.id === s.id), it = { type: 'cap', a: s.a, b: s.b, r: s.r, id: s.id, web };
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
      if (joined) joined(others.size);
    }
    function join(p) { const o = add1(p); toast(`${o.name} joined the hunt!`, 1500); sendT = SEND; }
    function leave(p) { const o = others.get(p.id); if (o) toast(`${o.name} went home`, 1300); drop(p.id); }
    function host(mine) { if (mine) flies.adopt(); }
    function lost() { const had = others.size; for (const id of [...others.keys()]) drop(id); if (had) toast('Lost the arcade server', 1500); }
    function full() { toast('The kitchen is full!', 1800); }
    function message(m) {
      if (m.t === 's') return state(m);
      if (m.t === 'flies') { if (!net.isHost() && m.from === net.host) flies.follow(m.f); return; }
      if (m.t === 'eat') { if (net.isHost() && Number.isInteger(m.i) && ok3(m.p)) flies.claim(m.i, m.p, m.from); return; }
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
      o.buf.push({ ts: m.ts, o: { p: m.p, up: m.up, n: m.n, f: m.f, v: m.v, state: m.st, airT: +m.at || 0, squash: +m.q || 0, line } });
      if (o.buf.length > BUF) o.buf.shift();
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
      return { p: lerp(a.p, c.p, k), up: nl(a.up, c.up, k), n: nl(a.n, c.n, k), f: nl(a.f, c.f, k), v: lerp(a.v, c.v, k),
        state: near.state, airT: lerp([a.airT], [c.airT], k)[0], squash: a.squash + (c.squash - a.squash) * k, line: near.line };
    }

    // ---- every frame ----
    // mine: {sneak, squint, eatT, caught}
    function tick(dt, mine) {
      for (const o of others.values()) {
        const s = body(o); o.eat = Math.max(0, o.eat - dt);
        if (s) { o.c.puppet(s, dt); o.seen = true; }
      }
      if (!net || !net.open) return;
      sendT += dt; flyT += dt;
      if (sendT >= SEND) {
        sendT = 0;
        const s = sp.snap();
        net.send({ t: 's', ts: r3(now()), p: v3(s.p), up: v3(s.up), n: v3(s.n), f: v3(s.f), v: s.v.map(r2), st: s.state, at: r2(s.airT), q: r3(s.squash),
          li: s.line ? { pts: s.line.pts.map(v3), taut: s.line.taut } : null, sn: mine.sneak ? 1 : 0, sq: mine.squint ? 1 : 0, et: r2(mine.eatT), c: mine.caught });
      }
      if (flyT >= FLY_SEND) { flyT = 0; if (net.isHost() && others.size) net.send({ t: 'flies', f: flies.snap() }); }
    }
    // the flies for this frame. me: {p, speed, air, sneak, mouth}. Host: run them, scared of every spider here.
    // Otherwise: show the host's, and tell the host what this spider catches. Returns flies.update's events
    function hunt(dt, me, t) {
      const mine = { ...me, id: myId() };
      if (net && !net.isHost()) {
        const ev = flies.mirror(dt, mine);
        for (const e of ev) net.send({ t: 'eat', i: e.i, p: v3(me.p), to: net.host });
        return ev;
      }
      const all = [mine];
      for (const o of others.values()) if (o.seen) {
        const c = o.c;
        all.push({ id: o.id, p: c.p, speed: c.state === 'stick' ? len(c.v) : 0, air: c.state === 'air', sneak: o.sneak, mouth: c.mouth(), remote: true });
      }
      return flies.update(dt, all, t);
    }
    // name tags over the others (dimmed when something is in the way: they still show where everyone is)
    function label(cam, W, H) {
      for (const o of others.values()) {
        const at = add(o.c.p, mul(o.c.up, 0.75)), q = o.seen && cam.project(at, W, H);
        if (!q || q[0] < -60 || q[0] > W + 60 || q[1] < -30 || q[1] > H + 30) { o.tag.hidden = true; continue; }
        o.tag.hidden = false;
        o.tag.style.transform = `translate(${q[0].toFixed(1)}px, ${q[1].toFixed(1)}px) translate(-50%, -100%)`;
        const far = len(sub(at, cam.eye));
        o.tag.classList.toggle('behind', sdf.march(cam.eye, at, 0) < far - 0.3);
        const n = o.caught ? ` · ${o.caught}` : ''; if (o.count._v !== n) { o.count._v = n; o.count.textContent = n; }
      }
    }

    return {
      net, tick, hunt, label,
      others: () => [...others.values()].filter(o => o.seen),
      crew: () => [...others.values()].map(o => o.name),
      alone: () => !net || !net.open || !others.size,
      isHost: () => !net || net.isHost(),
    };
  };
})(globalThis.YS = globalThis.YS || {});
