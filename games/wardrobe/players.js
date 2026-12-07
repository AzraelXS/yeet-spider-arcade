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
  // a forgot-password link (emailed by server.py): taken out of the address at once, so it isn't left lying about
  const resetToken = (/[#&]reset=([A-Za-z0-9_-]+)/.exec(location.hash) || [])[1];
  if (resetToken) history.replaceState(null, '', location.pathname);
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
  // show one part of the box: 'login', 'new' (make a player), 'forgot', 'reset' (from the emailed link), 'me' (logged in)
  const PARTS = { login: 'plogin', new: 'padd', forgot: 'pforgot', reset: 'preset', me: 'pacct' };
  function show(part) {
    for (const k in PARTS) $(PARTS[k]).hidden = k !== part;
    $('ppwform').hidden = $('pemailform').hidden = true; note('');
    $('whotitle').textContent = { new: 'New player', forgot: 'Forgot your password?', reset: 'Choose a new password', me: me && `Hi, ${me.name}!` }[part] || 'Log in';
    const first = { login: 'lname', new: 'pname', forgot: 'fname', reset: 'rpw' }[part];
    if (first && !matchMedia('(pointer:coarse)').matches) $(first).focus(); // no surprise keyboard on a tablet
  }
  function open() {
    $('playmenu').hidden = true; $('shelf').hidden = true; box.hidden = false;
    $('wclose').hidden = !me; // until someone is logged in, logging in is the way in
    if (me) {
      const got = ST.BESTS.filter(x => ST.get(x.key) != null && ST.get(x.key) !== '').map(x => `${x.game}: ${x.fmt(ST.get(x.key))}`);
      $('ptro').textContent = got.length ? '🏆 ' + got.join(' · ') : 'No trophies yet. Go and win some!';
    }
    if (me) $('pmail').textContent = me.email ? `Grown-up’s email: ${me.email}` : 'No grown-up’s email yet: add one, in case the password gets forgotten.';
    show(me ? 'me' : 'login');
  }
  function close() { box.hidden = true; }
  who.onclick = open;
  $('wclose').onclick = close;
  $('tonew').onclick = () => show('new');
  $('tologin').onclick = () => show('login');
  const FORGOT_HINT = $('fhint').textContent;
  // sent: the form gives way to what happens next, so it's plain that something did
  const forgotSent = sent => {
    $('fhint').textContent = sent ? `Sent! If ${sent} has a grown-up’s email, a link is on its way: look in that inbox (and the spam folder). It works for an hour. No email on the player? A grown-up can help.` : FORGOT_HINT;
    $('fhint').classList.toggle('done', !!sent);
    for (const el of $('pforgot').querySelectorAll('label, .primary')) el.hidden = !!sent;
  };
  $('toforgot').onclick = () => { $('fname').value = $('lname').value; forgotSent(null); show('forgot'); };
  $('fback').onclick = () => show('login');
  $('pforgot').onsubmit = ev => {
    ev.preventDefault();
    const name = $('fname').value.trim(); if (!name) { note('Type your name.'); $('fname').focus(); return; }
    post('/api/forgot', { name }).then(() => forgotSent(name), e => note(e.message));
  };
  $('preset').onsubmit = ev => {
    ev.preventDefault();
    const password = $('rpw').value;
    if (password.length < PW_MIN) { note(`Choose a password with at least ${PW_MIN} letters.`); $('rpw').focus(); return; }
    if ($('rpw2').value !== password) { note('The two passwords are different. Type it again?'); $('rpw2').value = ''; $('rpw2').focus(); return; }
    post('/api/reset', { token: resetToken, password }).then(restart, e => note(e.message));
  };
  $('pemailbtn').onclick = () => { const f = $('pemailform'); f.hidden = !f.hidden; $('ppwform').hidden = true; note(''); if (!f.hidden) { $('eemail').value = me.email || ''; $('eemail').focus(); } };
  $('pemailform').onsubmit = ev => {
    ev.preventDefault();
    post('/api/email', { email: $('eemail').value, password: $('epw').value }).then(j => {
      me.email = j.email; $('epw').value = ''; $('pemailform').hidden = true;
      $('pmail').textContent = j.email ? `Grown-up’s email: ${j.email}` : 'No grown-up’s email yet.';
      note(j.email ? 'Email saved!' : 'Email taken off.');
    }, e => note(e.message));
  };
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
    post('/api/signup', { name, password, email: $('pemail').value, data }).then(restart, e => note(e.message));
  };
  $('pout').onclick = () => post('/api/logout', {}).then(restart, e => note(e.message));
  $('pchange').onclick = () => { const f = $('ppwform'); f.hidden = !f.hidden; $('pemailform').hidden = true; note(''); if (!f.hidden) $('pold').focus(); };
  $('ppwform').onsubmit = ev => {
    ev.preventDefault();
    const old = $('pold').value, nw = $('pnew').value;
    if (nw.length < PW_MIN) { note(`The new password needs at least ${PW_MIN} letters.`); $('pnew').focus(); return; }
    post('/api/password', { old, new: nw }).then(() => {
      $('pold').value = $('pnew').value = ''; $('ppwform').hidden = true;
      note('New password saved! Other devices will need it to log in again.');
    }, e => note(e.message));
  };
  // recording fly hunts to teach the robot spiders (games/climb/recorder.js): off unless a grown-up switches it on,
  // and only where the arcade allows it (server.py --recordings)
  const recOK = !!(globalThis.YS_SERVER && YS_SERVER.recordings);
  async function recShow() {
    if (!me || !recOK) return;
    const on = ST.get('ys-climb-record') === 'on';
    $('prec').hidden = false; $('precon').checked = on;
    const why = 'Records only what your spider senses and which controls you use in the Fly hunt, kept on this arcade computer, so robot spiders can learn to hunt like you.';
    $('precnote').textContent = why;
    try {
      const j = await fetch('/api/recordings').then(r => r.ok ? r.json() : Promise.reject());
      const full = j.bytes >= 0.98 * j.cap;
      $('precnote').textContent = `${why} ${j.takes ? `So far: ${j.takes} hunt${j.takes === 1 ? '' : 's'}, ${j.minutes} minute${j.minutes === 1 ? '' : 's'}.` : on ? 'Nothing recorded yet: go and hunt!' : ''}${full ? ' Full: delete some to record more.' : ''}`;
      $('precdel').hidden = !j.takes;
    } catch (e) { /* the note without the numbers */ }
  }
  $('precon').onchange = () => { ST.set('ys-climb-record', $('precon').checked ? 'on' : 'off'); ST.flush(); note($('precon').checked ? 'Recording on: hunt in the Fly hunt on your own (a red dot shows it\u2019s recording), then teach a brain in the robot gym with \u201cCopy my recorded hunts\u201d.' : 'Recording off.'); };
  $('precdel').onclick = () => {
    if (!confirm(`Delete all of ${me.name}’s Fly hunt recordings? They can’t be brought back.`)) return;
    post('/api/recordings/forget', {}).then(() => { note('Recordings deleted.'); recShow(); }, e => note(e.message));
  };
  $('who').addEventListener('click', recShow);

  if (resetToken) { open(); show('reset'); }
  else if (!me) open();
}
}
