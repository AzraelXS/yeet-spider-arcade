// YS engine · store: where the arcade keeps things between visits (the outfit, the My spiders shelf, best scores,
// settings). Values are strings, like localStorage.
//   Opened from disk (or from a server with no player picked yet): plain localStorage, as before.
//   Served by server.py with a player logged in: server.py puts that player's saved data into the page
//   (window.YS_SERVER), and every change is sent back to it, so each player's spiders and scores live on the
//   home server and follow them to any device. The session cookie says who is writing; a tab left open from
//   before someone else logged in on this device can't write into the new player's things (409).
(function (YS) {
  const S = globalThis.YS_SERVER || null;
  const player = S && S.player || null;
  const mem = player ? Object.assign({}, S.data || {}) : null;
  const pending = {};
  let timer = 0, gone = false; // gone: logged out (or someone else logged in) since this page loaded

  function flush(keepalive) {
    clearTimeout(timer); timer = 0;
    if (gone) return;
    const keys = Object.keys(pending); if (!keys.length) return;
    const data = {}; for (const k of keys) { data[k] = pending[k]; delete pending[k]; }
    // the player id rides along, so a write from an old tab still lands with the player who made it
    fetch('/api/data', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ player: player.id, data }), keepalive: !!keepalive })
      .then(r => { if (r.status === 401 || r.status === 409) { gone = true; return; } if (!r.ok) throw 0; })
      .catch(() => { if (gone) return; for (const k in data) if (!(k in pending)) pending[k] = data[k]; if (!timer) timer = setTimeout(flush, 5000); });
  }
  if (mem) {
    addEventListener('pagehide', () => flush(true));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(true); });
  }

  // best scores, shared by the games (which save them) and the player picker (which shows them)
  const BESTS = [
    { key: 'ys-crossing-best', game: 'Crossing', fmt: v => `${v} rows` },
    { key: 'ys-golf-best', game: 'Golf', low: true, fmt: v => `${v} stroke${+v === 1 ? '' : 's'}` },
    { key: 'ys-climb-best', game: 'Fly hunt', fmt: v => `${v} flies` },
    { key: 'ys-lab-best', game: 'Yeet lab', fmt: v => `${(+v).toFixed(1)} m` },
  ];

  const store = {
    server: !!S, player, BESTS,
    get(k) {
      if (mem) return k in mem ? mem[k] : null;
      try { return localStorage.getItem(k); } catch (e) { return null; }
    },
    // false when it can't be kept (storage blocked)
    set(k, v) {
      v = String(v);
      if (mem) { if (mem[k] !== v) { mem[k] = v; pending[k] = v; if (!timer) timer = setTimeout(flush, 600); } return true; }
      try { localStorage.setItem(k, v); return true; } catch (e) { return false; }
    },
    // record a score for one of BESTS; true if it beat the saved one (and is now saved)
    best(k, v) {
      const b = BESTS.find(x => x.key === k), old = store.get(k);
      const better = old === null || old === '' || (b && b.low ? v < +old : v > +old);
      if (better) store.set(k, v);
      return better;
    },
    flush: () => flush(true), // keepalive: it gets there even if the page is about to go
  };
  YS.store = store;
})(globalThis.YS = globalThis.YS || {});
