// Spider dress-up · logging in: only when the arcade is served by server.py (YS.store.server).
// Each player keeps their own outfit, spiders and best scores on the server, behind a name and a password.
// Logging in (or making a new player) sets a session cookie and reloads, so the page comes back with that
// player's things in it (see engine/store.js). Logged in, the same box shows your trophies, a new password, log out.
// Runs before game.js, so it still works where the 3D scene can't start.
{
const ST = YS.store, LK = YS.look, $ = id => document.getElementById(id);
if (ST.server) {
  const me = ST.player;
  const who = $('who'), box = $('players'), note = msg => { $('pnote').textContent = msg; };
  who.hidden = false;
  who.textContent = me ? `${me.name} ▾` : 'Log in';
  who.setAttribute('aria-label', me ? `${me.name}: my account` : 'Log in');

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

  const PW_MIN = 6;
  // show one part of the box: 'login', 'new' (make a player), 'me' (logged in)
  function show(part) {
    $('plogin').hidden = part !== 'login'; $('padd').hidden = part !== 'new'; $('pacct').hidden = part !== 'me';
    $('ppwform').hidden = true; note('');
    $('whotitle').textContent = part === 'new' ? 'New player' : part === 'me' ? `Hi, ${me.name}!` : 'Log in';
    const first = { login: 'lname', new: 'pname' }[part];
    if (first && !matchMedia('(pointer:coarse)').matches) $(first).focus(); // no surprise keyboard on a tablet
  }
  function open() {
    $('playmenu').hidden = true; $('shelf').hidden = true; box.hidden = false;
    $('wclose').hidden = !me; // until someone is logged in, logging in is the way in
    if (me) {
      const got = ST.BESTS.filter(x => ST.get(x.key) != null && ST.get(x.key) !== '').map(x => `${x.game}: ${x.fmt(ST.get(x.key))}`);
      $('ptro').textContent = got.length ? '🏆 ' + got.join(' · ') : 'No trophies yet. Go and win some!';
    }
    show(me ? 'me' : 'login');
  }
  function close() { box.hidden = true; }
  who.onclick = open;
  $('wclose').onclick = close;
  $('tonew').onclick = () => show('new');
  $('tologin').onclick = () => show('login');
  $('plogin').onsubmit = ev => {
    ev.preventDefault();
    const name = $('lname').value.trim(), password = $('lpw').value;
    if (!name) { note('Type your name.'); $('lname').focus(); return; }
    if (!password) { note('Type your password.'); $('lpw').focus(); return; }
    post('/api/login', { name, password }).then(restart, e => { note(e.message); $('lpw').select(); });
  };
  $('padd').onsubmit = ev => {
    ev.preventDefault();
    const name = $('pname').value.trim(), password = $('ppw').value;
    if (!name) { note('Type your name.'); $('pname').focus(); return; }
    if (password.length < PW_MIN) { note(`Choose a password with at least ${PW_MIN} letters.`); $('ppw').focus(); return; }
    if ($('ppw2').value !== password) { note('The two passwords are different. Type it again?'); $('ppw2').value = ''; $('ppw2').focus(); return; }
    // the first player made on this device takes along what it had saved before there were players
    const data = {};
    if (!me) try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^ys[.\-]/.test(k)) data[k] = localStorage.getItem(k); } } catch (e) { /* nothing to bring */ }
    post('/api/signup', { name, password, data }).then(restart, e => note(e.message));
  };
  $('pout').onclick = () => post('/api/logout', {}).then(restart, e => note(e.message));
  $('pchange').onclick = () => { const f = $('ppwform'); f.hidden = !f.hidden; note(''); if (!f.hidden) $('pold').focus(); };
  $('ppwform').onsubmit = ev => {
    ev.preventDefault();
    const old = $('pold').value, nw = $('pnew').value;
    if (nw.length < PW_MIN) { note(`The new password needs at least ${PW_MIN} letters.`); $('pnew').focus(); return; }
    post('/api/password', { old, new: nw }).then(() => {
      $('pold').value = $('pnew').value = ''; $('ppwform').hidden = true;
      note('New password saved! Other devices will need it to log in again.');
    }, e => note(e.message));
  };
  if (!me) open();
}
}
