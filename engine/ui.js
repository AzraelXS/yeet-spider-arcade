// YS engine · ui: toast messages, text that only touches the DOM when it changes, and the main loop
(function (YS) {
  YS.ui = {
    toast(msg, ms = 1500) {
      const t = document.getElementById('toast'); if (!t) return;
      t.textContent = msg; t.classList.add('on');
      clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), ms);
    },
    text(id, s) { const el = document.getElementById(id); if (el && el._v !== s) { el._v = s; el.textContent = s; } },
  };
  // requestAnimationFrame loop with clamped dt (seconds)
  YS.loop = fn => {
    let last = performance.now();
    const tick = now => { const dt = Math.min(0.05, (now - last) / 1000); last = now; fn(dt, now); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };
})(globalThis.YS = globalThis.YS || {});
