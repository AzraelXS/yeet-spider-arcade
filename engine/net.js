// YS engine · net: playing together on the home server (server.py, /api/live). Everyone who opens the same game on
// the server is in one room. Only when served with players (YS.store.server); opened from disk it returns null and
// the game plays alone as before.
//   const net = YS.Net('climb', { look: () => YS.look.current, welcome(m), join(peer), leave(peer), host(isMe), lost(), message(m, peer) });
//   net.send({ t: 's', ... })   to everyone else ('to: id' for one); the server marks it with `from`
//   net.id, net.host, net.peers (Map id -> {id, name, player, look}), net.open, net.isHost()
// It reconnects by itself. While it is not connected this page counts as its own host.
(function (YS) {
  YS.Net = function (game, on = {}) {
    if (!YS.store.server || !globalThis.WebSocket) return null;
    const N = { id: null, host: null, peers: new Map(), open: false };
    N.isHost = () => !N.open || N.host === N.id;
    let ws = null, retry = 1;
    const call = (k, ...a) => { try { if (on[k]) on[k](...a); } catch (e) { console.error(e); } };
    function connect() {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live?game=${encodeURIComponent(game)}`);
      ws.onopen = () => { retry = 1; ws.send(JSON.stringify({ t: 'hi', look: on.look ? on.look() : null, away: document.hidden })); };
      ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (err) { return; } if (m && typeof m === 'object') handle(m); };
      ws.onclose = () => {
        const was = N.open, host = N.isHost();
        N.open = false; N.id = null; N.peers.clear();
        if (was) { call('lost'); if (!host) call('host', true); }
        setTimeout(connect, retry * 1000); retry = Math.min(retry * 2, 15);
      };
    }
    function handle(m) {
      if (m.t === 'full') { call('full'); return; }
      if (m.t === 'welcome') {
        const was = N.isHost();
        N.id = m.you; N.host = m.host; N.open = true;
        for (const p of m.peers || []) N.peers.set(p.id, p);
        call('welcome', m);
        if (was !== N.isHost()) call('host', N.isHost());
        return;
      }
      if (m.t === 'join') { N.peers.set(m.id, m); call('join', m); }
      if (m.t === 'leave') { const p = N.peers.get(m.id); N.peers.delete(m.id); if (p) call('leave', p); }
      if ('host' in m && m.t !== 'welcome' && m.host !== N.host) { const was = N.isHost(); N.host = m.host; if (was !== N.isHost()) call('host', N.isHost()); }
      if (m.t === 'join' || m.t === 'leave' || m.t === 'host') return;
      call('message', m, N.peers.get(m.from));
    }
    N.send = m => { if (N.open && ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
    // a page in the background stops running: let the others know, so someone else runs the shared things
    document.addEventListener('visibilitychange', () => N.send({ t: 'away', v: document.hidden }));
    setInterval(() => N.send({ t: 'ping' }), 10000);
    connect();
    return N;
  };
})(globalThis.YS = globalThis.YS || {});
