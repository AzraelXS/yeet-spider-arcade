// Spider dress-up · "Who's playing?": only when the arcade is served by server.py (YS.store.server).
// Each player keeps their own outfit, spiders and best scores on the home server. Picking a player sets a
// cookie and reloads, so the page comes back with that player's things in it (see engine/store.js).
// Runs before game.js, so it still works where the 3D scene can't start.
{
const ST = YS.store, LK = YS.look, $ = id => document.getElementById(id);
if (ST.server) {
  const me = ST.player;
  const who = $('who'), box = $('players'), note = msg => { $('pnote').textContent = msg; };
  who.hidden = false;
  who.textContent = me ? `${me.name} ▾` : 'Who’s playing?';

  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'The arcade server didn’t answer.'); return j; });
  // spiders brought over from the arcade opened from disk (game.js, "Move them to the home arcade"): they join
  // the picked player's shelf. Until someone is picked they wait in the address, which restart() keeps.
  let bring = (/[#&]bring=([^&]+)/.exec(location.hash) || [])[1];
  // back to the front page without any outfit in the address, so the new player's own outfit shows
  // (an address that differs only after the # doesn't load the page again, hence the reload)
  const restart = () => { ST.flush(); history.replaceState(null, '', location.pathname + (bring ? '#bring=' + bring : '')); location.reload(); };
  if (bring && me) {
    history.replaceState(null, '', location.pathname);
    const r = bringIn(bring); bring = null;
    if (r) setTimeout(() => {
      $('shelfbtn').click();
      $('snote').textContent = r.added ? `${r.added} spider${r.added === 1 ? '' : 's'} moved onto ${me.name}’s shelf!` + (r.full ? ` ${r.full} didn’t fit (the shelf is full).` : '')
        : r.full ? 'The shelf is full! Delete some to make room, then move them again.' : `${me.name} already has all of those spiders.`;
    }, 300);
  }
  function bringIn(raw) {
    let p; try { p = JSON.parse(decodeURIComponent(raw)); } catch (e) { return null; }
    if (!p || typeof p !== 'object') return null;
    const KEY = 'ys.shelf.v1', MAX = 40, same = (a, b) => JSON.stringify({ ...a, t: 0 }) === JSON.stringify({ ...b, t: 0 });
    let list = []; try { list = JSON.parse(ST.get(KEY) || '[]'); } catch (e) { /* unreadable: start empty */ }
    if (!Array.isArray(list)) list = [];
    const incoming = (Array.isArray(p.shelf) ? p.shelf : []).filter(x => x && x.look).map(x => LK.clean(x.look));
    const worn = p.look ? LK.clean(p.look) : null;
    if (worn && !same(worn, LK.fresh())) incoming.push(worn); // the outfit it was wearing, in case it was never saved
    let added = 0, full = 0;
    for (const L of incoming) {
      if (list.some(e => same(LK.clean(e.look), L))) continue;
      if (list.length >= MAX) { full++; continue; }
      list.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), look: L }); added++;
    }
    ST.set(KEY, JSON.stringify(list));
    if (worn && !ST.get(LK.KEY)) LK.set(worn); // a brand-new player starts out wearing it
    return { added, full };
  }

  function dots(look) {
    const span = document.createElement('span'); span.className = 'dots';
    const L = look ? LK.clean(look) : LK.fresh();
    for (const [v, d] of [[L.body, '#3b4049'], [L.plate, '#ff761a'], [L.eyes, '#59ffeb']]) {
      const i = document.createElement('i'), b = LK.parse(v || '').base || d;
      i.className = 'dot' + (b === 'rainbow' || b === 'candy' ? ' ' + b : '');
      if (b !== 'rainbow' && b !== 'candy') i.style.background = b;
      span.append(i);
    }
    return span;
  }
  function render(players) {
    $('plist').replaceChildren(...players.map(p => {
      const li = document.createElement('li'), b = document.createElement('button');
      const name = document.createElement('span'); name.className = 'pn'; name.textContent = p.name;
      const tro = document.createElement('span'); tro.className = 'tro';
      tro.textContent = ST.BESTS.filter(x => p.bests[x.key] != null).map(x => `${x.game}: ${x.fmt(p.bests[x.key])}`).join(' · ') || 'No trophies yet';
      b.append(dots(p.look), name);
      if (me && p.id === me.id) { b.className = 'me'; const s = document.createElement('small'); s.textContent = 'playing'; b.append(s); } else b.append(document.createElement('span'));
      b.append(tro);
      b.setAttribute('aria-label', `Play as ${p.name}`);
      b.onclick = () => { if (me && p.id === me.id) { close(); return; } post('/api/play', { player: p.id }).then(restart, e => note(e.message)); };
      li.append(b); return li;
    }));
    $('whotitle').textContent = players.length ? 'Who’s playing?' : 'What’s your name?';
    $('pname').placeholder = players.length ? 'New player’s name' : 'Your name';
  }
  function open() {
    note(''); $('playmenu').hidden = true; $('shelf').hidden = true; box.hidden = false;
    $('wclose').hidden = !me; // until someone is picked, picking is the way in
    fetch('/api/players').then(r => r.json()).then(j => render(j.players), () => note('The arcade server didn’t answer.'));
  }
  function close() { box.hidden = true; }
  who.onclick = open;
  $('wclose').onclick = close;
  $('padd').onsubmit = ev => {
    ev.preventDefault();
    const name = $('pname').value.trim(); if (!name) { $('pname').focus(); return; }
    // the first player made on this device takes along what it had saved before there were players
    const data = {};
    if (!me) try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^ys[.\-]/.test(k)) data[k] = localStorage.getItem(k); } } catch (e) { /* nothing to bring */ }
    post('/api/players', { name, data }).then(restart, e => note(e.message));
  };
  if (!me) open();
}
}
