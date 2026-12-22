// YS engine · picture: how hard the graphics card works, picked by the player from a little menu (the cog by the title)
//   YS.picture.res       how much of the screen's sharpness is drawn, per side (1, 0.75, 0.5, 0.35): gfx.js g.resize
//   YS.picture.shadows   'best' (shadow maps and shaded nooks) | 'soft' (shadow maps only) | 'simple' (flat shadows)
//   YS.picture.set({res, shadows})   takes effect on the next frame, and is saved
//   YS.picture.button(after)   puts the cog right after that element (arcade-link.js: after the wardrobe link)
// A tablet and a phone want different picks, but a player's saves (YS.store) follow them to every device. So each pick
// is saved under the size of the screen it was made on: the iPad's stays with the iPad.
(function (YS) {
  const RES = [[1, 'Sharpest'], [0.75, 'Sharp'], [0.5, 'Medium'], [0.35, 'Chunky']];
  const SHADOWS = [['best', 'Best'], ['soft', 'Soft'], ['simple', 'Simple']];
  // (the short side first, so turning the device doesn't matter)
  const key = () => { const s = [screen.width, screen.height].map(Math.round).sort((a, b) => a - b); return `ys-picture-${s[0]}x${s[1]}`; };
  const known = (list, v) => list.some(([k]) => k === v);
  const P = YS.picture = { res: 1, shadows: 'best' };
  const take = o => { if (o && known(RES, o.res)) P.res = o.res; if (o && known(SHADOWS, o.shadows)) P.shadows = o.shadows; };
  try { take(JSON.parse(YS.store.get(key()))); } catch (e) { /* unreadable: the defaults */ }
  P.set = o => { take(o); YS.store.set(key(), JSON.stringify({ res: P.res, shadows: P.shadows })); };

  let box = null, cog = null, raf = 0;
  const rows = [];
  const row = (title, list, k) => {
    const h = document.createElement('h3'), r = document.createElement('div');
    h.textContent = title; r.className = 'row'; r.setAttribute('role', 'group'); r.setAttribute('aria-label', title);
    for (const [v, label] of list) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
      b.onclick = () => { P.set({ [k]: v }); show(); };
      rows.push(() => b.setAttribute('aria-pressed', String(P[k] === v))); r.append(b);
    }
    box.append(h, r);
  };
  const show = () => rows.forEach(f => f());
  function make() {
    box = document.createElement('div'); box.id = 'ys-picture'; box.className = 'modal'; box.hidden = true;
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Picture settings');
    row('Sharpness', RES, 'res'); row('Shadows', SHADOWS, 'shadows');
    const p = document.createElement('p'), x = document.createElement('button');
    p.id = 'ys-picture-now'; x.type = 'button'; x.className = 'primary'; x.textContent = 'Done'; x.onclick = close;
    box.append(p, x); document.body.append(box);
    // keys pressed in here aren't the game's
    for (const t of ['keydown', 'keyup']) box.addEventListener(t, e => { e.stopPropagation(); if (t === 'keydown' && e.key === 'Escape') close(); });
  }
  // the game plays on behind the menu, so each pick shows at once; the line at the bottom counts what it costs
  function count() {
    let n = 0, t0 = performance.now(), told = false;
    const say = fps => {
      const c = document.getElementById('c'), size = c ? `${c.width} × ${c.height} pixels` : '';
      document.getElementById('ys-picture-now').textContent = [size, fps ? `${fps} frames a second` : 'counting…'].filter(Boolean).join(' · ');
    };
    const tick = now => {
      n++; if (!told) { told = true; say(0); }
      if (now - t0 >= 1000) { say(Math.round(n * 1000 / (now - t0))); n = 0; t0 = now; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  function close() { box.hidden = true; cancelAnimationFrame(raf); cog.setAttribute('aria-expanded', 'false'); cog.focus({ preventScroll: true }); }
  P.button = after => {
    cog = document.createElement('button'); cog.id = 'ys-cog'; cog.type = 'button'; cog.textContent = '\u2699\uFE0E'; cog.title = 'Picture settings';
    cog.setAttribute('aria-label', 'Picture settings'); cog.setAttribute('aria-expanded', 'false');
    cog.onclick = () => {
      if (!box) make();
      if (!box.hidden) return close();
      show(); box.hidden = false; cog.setAttribute('aria-expanded', 'true'); count();
      box.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
    };
    after.after(cog);
  };
})(globalThis.YS = globalThis.YS || {});
