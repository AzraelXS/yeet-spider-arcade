// YS engine · input: unified pointer handling (mouse, touch, pen) with pinch + wheel zoom
// handlers: down(p) -> return true to claim the pointer · drag(p, dx, dy) · up(p) · zoom(factor) · tap(p)
// zoomRange: [near, far] plus a zoom(factor) that returns the distance it settled on adds the touch zoom slider (YS.ZoomSlider)
(function (YS) {
  // Tablets (iPad Safari above all) have touch gestures of their own: press and hold selects text and brings up a menu or
  // the magnifier, a second tap zooms, two thumbs pinch the page. holdStill(el) keeps them off something that is held or
  // dragged. It cancels the touch events only: the pointer events still come, but no click does, so it isn't for
  // buttons that listen for one.
  YS.holdStill = function (el) {
    const no = e => {
      if (e.cancelable) e.preventDefault();
      const a = document.activeElement; // (a cancelled touch no longer takes the keyboard away from a name being typed)
      if (e.type === 'touchstart' && a && a !== el && a.matches('input,textarea')) a.blur();
    };
    for (const t of ['touchstart', 'touchmove', 'touchend']) el.addEventListener(t, no, { passive: false });
  };
  // and for the whole page of a game: no selecting, menus or zooming (html.game in base.css has the rest)
  let still = false;
  function stillPage() {
    if (still) return; still = true;
    document.documentElement.classList.add('game');
    for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, e => e.preventDefault(), { passive: false }); // Safari's page pinch
    document.addEventListener('touchmove', e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
  }
  YS.Pointers = function (el, h = {}) {
    stillPage(); YS.holdStill(el);
    const ptrs = new Map(); let pinch0 = 0;
    const slider = h.zoom && h.zoomRange ? YS.ZoomSlider(h) : null;
    const pos = e => { const r = el.getBoundingClientRect(); return { id: e.pointerId, x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() }; };
    el.addEventListener('pointerdown', e => {
      el.setPointerCapture(e.pointerId);
      const p = pos(e); p.x0 = p.x; p.y0 = p.y; p.t0 = p.t; p.touch = e.pointerType === 'touch';
      ptrs.set(e.pointerId, p);
      p.claimed = h.down ? !!h.down(p, ptrs.size) : false;
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); }
    });
    el.addEventListener('pointermove', e => {
      const p = ptrs.get(e.pointerId); if (!p) return;
      const n = pos(e), dx = n.x - p.x, dy = n.y - p.y; p.x = n.x; p.y = n.y; p.t = n.t;
      if (ptrs.size === 2 && pinch0 && h.zoom && ![...ptrs.values()].some(q => q.claimed)) {
        const [a, b] = [...ptrs.values()], d = Math.max(20, Math.hypot(a.x - b.x, a.y - b.y));
        h.zoom(pinch0 / d); pinch0 = d; if (slider) slider.show();
      } else if (h.drag) h.drag(p, dx, dy, ptrs.size);
    });
    const end = e => {
      const p = ptrs.get(e.pointerId); if (!p) return;
      ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = 0;
      const tapped = Math.hypot(p.x - p.x0, p.y - p.y0) < 8 && p.t - p.t0 < 350;
      // a quick tap where the zoom slider sits (by the left edge, level with it; or round it, laid along the top) on a touch screen calls it up instead of tapping the game
      const r = el.getBoundingClientRect();
      if (slider && p.touch && tapped && slider.near(r.left + p.x0, r.top + p.y0)) slider.show();
      else if (h.tap && !p.claimed && tapped) h.tap(p);
      if (h.up) h.up(p);
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', e => { e.preventDefault(); if (h.zoom) h.zoom(Math.exp(e.deltaY * 0.001)); }, { passive: false });
    return { count: () => ptrs.size };
  };
  // the touch zoom slider: a vertical +/- track on the left edge, out of sight until a tap by that edge (or a pinch)
  // calls it up, and fading away again after a few idle seconds. Top is near, bottom is far, on a log scale.
  // Pages can place it with the CSS variables --zoom-top (its centre) and --zoom-h on the root, or lay it on its side
  // (flex-direction: row-reverse on .zoomer, the thumb placed by --t as left: near on the right, + on the right); then
  // a tap round where it sits calls it up.
  YS.ZoomSlider = function (h) {
    const [lo, hi] = h.zoomRange, span = Math.log(hi / lo), IDLE = 2600;
    const box = document.createElement('div'); box.className = 'zoomer';
    box.innerHTML = '<button class="zin" aria-label="Zoom in">+</button><div class="ztrack" role="slider" aria-label="Zoom"><i></i></div><button class="zout" aria-label="Zoom out">\u2212</button>';
    document.body.append(box);
    const track = box.querySelector('.ztrack'), thumb = track.firstChild;
    let cur = null, hideT = 0, held = null;
    YS.holdStill(track);
    const read = () => { const v = h.zoom(1); if (typeof v === 'number') cur = v; };
    const draw = () => { if (cur !== null) thumb.style.setProperty('--t', Math.min(1, Math.max(0, Math.log(cur / lo) / span))); };
    const goTo = d => { if (cur === null) return; const v = h.zoom(d / cur); cur = typeof v === 'number' ? v : d; draw(); };
    const wake = () => { clearTimeout(hideT); if (held === null) hideT = setTimeout(() => box.classList.remove('on'), IDLE); };
    const show = () => { read(); draw(); box.classList.add('on'); wake(); };
    requestAnimationFrame(() => { read(); draw(); }); // (where it starts, for a page that always shows it)
    const side = () => getComputedStyle(box).flexDirection.startsWith('row');
    const from = e => {
      const r = track.getBoundingClientRect(), f = side() ? 1 - (e.clientX - r.left - 14) / Math.max(1, r.width - 28) : (e.clientY - r.top - 14) / Math.max(1, r.height - 28);
      goTo(lo * Math.exp(Math.min(1, Math.max(0, f)) * span));
    };
    track.addEventListener('pointerdown', e => { e.preventDefault(); track.setPointerCapture(e.pointerId); held = e.pointerId; read(); from(e); clearTimeout(hideT); });
    track.addEventListener('pointermove', e => { if (held === e.pointerId) from(e); });
    const let_go = e => { if (held === e.pointerId) { held = null; wake(); } };
    track.addEventListener('pointerup', let_go); track.addEventListener('pointercancel', let_go);
    const step = k => e => { e.preventDefault(); read(); if (cur !== null) goTo(cur * k); wake(); };
    box.querySelector('.zin').addEventListener('click', step(0.8));
    box.querySelector('.zout').addEventListener('click', step(1.25));
    const reach = () => Math.max(64, Math.min(96, innerWidth * 0.16));
    const near = (x, y) => {
      const r = box.getBoundingClientRect();
      return side() ? x > r.left - 30 && x < r.right + 30 && y < r.bottom + 40 : x < reach() && y > r.top - 24 && y < r.bottom + 24;
    };
    return { show, near, reach, el: box };
  };
  // velocity of a dragged point from a short history (for flicks / throws)
  YS.FlickTracker = function (windowMs = 110) {
    let hist = [];
    return {
      reset(p) { hist = p ? [{ t: performance.now(), p }] : []; },
      add(p) { const now = performance.now(); hist.push({ t: now, p }); hist = hist.filter(h => now - h.t < windowMs); },
      velocity(maxSpeed = 80) {
        const now = performance.now(), last = hist[hist.length - 1], first = hist[0];
        if (!last || now - last.t > 70 || last.t - first.t < 12) return [0, 0, 0];
        let v = YS.math.mul(YS.math.sub(last.p, first.p), 1000 / (last.t - first.t));
        const s = YS.math.len(v); if (s > maxSpeed) v = YS.math.mul(v, maxSpeed / s);
        return v;
      },
    };
  };
})(globalThis.YS = globalThis.YS || {});
