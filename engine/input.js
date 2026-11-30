// YS engine · input: unified pointer handling (mouse, touch, pen) with pinch + wheel zoom
// handlers: down(p) -> return true to claim the pointer · drag(p, dx, dy) · up(p) · zoom(factor) · tap(p)
(function (YS) {
  YS.Pointers = function (el, h = {}) {
    const ptrs = new Map(); let pinch0 = 0;
    const pos = e => { const r = el.getBoundingClientRect(); return { id: e.pointerId, x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() }; };
    el.addEventListener('pointerdown', e => {
      el.setPointerCapture(e.pointerId);
      const p = pos(e); p.x0 = p.x; p.y0 = p.y; p.t0 = p.t;
      ptrs.set(e.pointerId, p);
      p.claimed = h.down ? !!h.down(p, ptrs.size) : false;
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); }
    });
    el.addEventListener('pointermove', e => {
      const p = ptrs.get(e.pointerId); if (!p) return;
      const n = pos(e), dx = n.x - p.x, dy = n.y - p.y; p.x = n.x; p.y = n.y; p.t = n.t;
      if (ptrs.size === 2 && pinch0 && h.zoom && ![...ptrs.values()].some(q => q.claimed)) {
        const [a, b] = [...ptrs.values()], d = Math.max(20, Math.hypot(a.x - b.x, a.y - b.y));
        h.zoom(pinch0 / d); pinch0 = d;
      } else if (h.drag) h.drag(p, dx, dy, ptrs.size);
    });
    const end = e => {
      const p = ptrs.get(e.pointerId); if (!p) return;
      ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = 0;
      if (h.tap && !p.claimed && Math.hypot(p.x - p.x0, p.y - p.y0) < 8 && p.t - p.t0 < 350) h.tap(p);
      if (h.up) h.up(p);
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', e => { e.preventDefault(); if (h.zoom) h.zoom(Math.exp(e.deltaY * 0.001)); }, { passive: false });
    return { count: () => ptrs.size };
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
