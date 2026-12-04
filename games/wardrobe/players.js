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
  // back to the front page without any outfit in the address, so the new player's own outfit shows
  const restart = () => { ST.flush(); location.replace(location.pathname); };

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
