// climb · eyes: the eye view, a small picture of what a spider's eight eyes tell it: its senses (senses.js), just as
// a robot's brain gets them. Canvas 2D, drawn only while it's open (ten times a second, as often as a brain looks).
//   const E = YS.EyeView(canvas)    E.draw(YS.SpiderSenses(match, driver))
// Top: all the way round (behind at both ends), the four wide motion eyes, where only moving things show, as smudges
// (the bright strip: where the front eyes look, up or down as the spider sits back or leans):
// a direction, roughly how far, never what. Below: the big front pair's narrow tunnel, sharp, with each thing named
// and its distance; how deep the view goes straight ahead tints it. The little eyes on top: light, left and right.
// The leg hairs: a ring segment toward a fly's buzz.
(function (YS) {
  const DEG = Math.PI / 180;
  const KIND = { fly: { c: '#d9e4ef', name: 'fly' }, gold: { c: '#ffd84a', name: 'golden fly' }, spider: { c: '#ff8a3d', name: 'spider' }, fan: { c: '#9aa7b4', name: 'fan blade' } };
  YS.EyeView = function (canvas) {
    const g = canvas.getContext('2d');
    let W = 0, H = 0;
    function size() {
      const d = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      W = canvas.clientWidth; H = canvas.clientHeight; g.setTransform(d, 0, 0, d, 0, 0);
    }
    const smudge = (x, y, r, a, col) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fill();
    };
    return {
      draw(s) {
        size();
        const S = YS.SENSES;
        g.clearRect(0, 0, W, H);
        // ---- all the way round: the motion eyes ----
        const top = 4, bandH = Math.round(H * 0.3), X = yaw => W / 2 + (yaw / Math.PI) * (W / 2 - 6), Y = p => top + bandH / 2 - (p / S.PITCH) * (bandH / 2 - 4);
        g.fillStyle = 'rgba(10,16,24,.75)'; g.fillRect(0, top, W, bandH);
        for (const e of S.EYES) { // each eye's field, faintly
          const a = X(e.from * DEG), b = X(e.to * DEG);
          g.fillStyle = 'rgba(89,255,235,.07)'; g.fillRect(a, top + 2, b - a, bandH - 4);
        }
        // the front eyes, in the middle: as high or low as the spider looks (s.tilt: sitting back, leaning forward)
        const tilt = s.tilt || 0, fy0 = Math.max(top, Y(tilt + S.FRONT_CONE)), fy1 = Math.min(top + bandH, Y(tilt - S.FRONT_CONE));
        g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(X(-S.FRONT_CONE), top, X(S.FRONT_CONE) - X(-S.FRONT_CONE), bandH);
        g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(X(-S.FRONT_CONE), fy0, X(S.FRONT_CONE) - X(-S.FRONT_CONE), fy1 - fy0);
        g.font = '10px system-ui'; g.fillStyle = 'rgba(163,179,197,.8)'; g.textBaseline = 'top';
        g.textAlign = 'left'; g.fillText('behind', 3, top + 2); g.textAlign = 'right'; g.fillText('behind', W - 3, top + 2);
        g.textAlign = 'center'; g.fillText('left', X(-90 * DEG), top + 2); g.fillText('right', X(90 * DEG), top + 2);
        for (const bl of s.blips) smudge(X(bl.yaw), Y(bl.pitch), 7 + 14 * (1 - bl.far), 0.35 + 0.5 * bl.speed, '255,200,120');
        // ---- the front eyes' tunnel ----
        const cy = top + bandH + (H - top - bandH) / 2 + 2, R = Math.min(W * 0.32, (H - top - bandH) / 2 - 6), cx = W / 2;
        const deep = s.depth[0] ?? 1; // 0: a surface right in front, 1: open to the range
        const gr = g.createRadialGradient(cx, cy, R * 0.1, cx, cy, R);
        gr.addColorStop(0, `rgba(${Math.round(30 + 60 * (1 - deep))},${Math.round(50 + 40 * (1 - deep))},70,.95)`); gr.addColorStop(1, 'rgba(8,12,18,.95)');
        g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R, 0, 2 * Math.PI); g.fill();
        g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1.5; g.stroke();
        g.strokeStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();
        // the buzz: a bright arc on the ring, toward the nearest flying fly
        if (s.buzz) {
          const ang = -Math.PI / 2 + s.buzz.yaw; // straight ahead is up; right is clockwise
          g.strokeStyle = `rgba(255,216,74,${Math.min(1, 0.25 + s.buzz.loud * 2)})`; g.lineWidth = 4;
          g.beginPath(); g.arc(cx, cy, R + 4, ang - 0.35, ang + 0.35); g.stroke();
        }
        // light: the little eyes on top
        for (const [k, x] of [['left', cx - R - 16], ['right', cx + R + 16]]) smudge(x, cy - R + 8, 12, Math.min(1, s.light[k] * 1.6), '255,235,170');
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 11px system-ui';
        for (const f of s.front) {
          const k = KIND[f.kind] || KIND.fly, x = cx + (f.yaw / S.FRONT_CONE) * R * 0.92, y = cy - (f.pitch / S.FRONT_CONE) * R * 0.92;
          const r = Math.max(3, Math.min(10, 120 / Math.max(f.dist, 1)));
          g.fillStyle = k.c; g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fill();
          if (f.moving) { g.strokeStyle = k.c; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, r + 3, 0, 2 * Math.PI); g.stroke(); }
          g.fillStyle = '#fff'; g.fillText(`${k.name}${f.stuck ? ' (stuck)' : ''} ${Math.round(f.dist)} cm`, x, y - r - 8);
        }
        if (Math.abs(tilt) > 0.05) { g.fillStyle = 'rgba(163,179,197,.85)'; g.font = '11px system-ui'; g.fillText(`${tilt > 0 ? 'looking up' : 'looking down'} ${Math.round(Math.abs(tilt) / DEG)}°`, cx, cy + R + 10); g.font = '600 11px system-ui'; }
        if (!s.front.length) { g.fillStyle = 'rgba(163,179,197,.7)'; g.font = '11px system-ui'; g.fillText(deep < 0.15 ? 'a wall, close' : 'nothing ahead', cx, cy); }
      },
    };
  };
})(globalThis.YS = globalThis.YS || {});
