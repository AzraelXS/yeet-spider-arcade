// climb · brainview: a robot's brain drawn as it thinks (canvas 2D: no WebGL, and nothing at all while closed). Its
// layers left to right: the inputs (the senses and the short memory, in labelled groups), two layers of thinking
// neurons, the outputs (the controls). Each neuron glows with its value, warm for plus and cool for minus. The
// strongest connections (about 2000 of the 35,000) are lines: warm ones excite, cool ones calm, thicker the stronger,
// and brighter while the neuron they come from is busy. Tap a neuron to pick it: its own connections light up.
//   const V = YS.BrainView(canvas, { inputs: [group label of each input], outputs: [label of each output] })
//   V.set(net)                 a brain (engine/brain.js) to draw; picks its connections
//   V.draw(keep, { pick, out }) keep: forward()'s layer values (keep[0] the inputs), or null for the bare wiring;
//                              pick: {layer, i}; out(i, value) -> text shown by each output's label
//   V.hit(x, y) -> {layer, i} or null   (CSS pixels on the canvas)
// A brain caught growing (the brains page's time-lapse: net.born, each layer's size before, and net.bornF, how far in)
// shows its new neurons fading in, each with a green ring.
(function (YS) {
  const LINES = 2000, WARM = '255,138,61', COOL = '89,190,255', BUCKETS = 6;
  YS.BrainView = function (canvas, opt) {
    const g = canvas.getContext('2d'), inputs = opt.inputs, outputs = opt.outputs;
    let net = null, W = 0, H = 0, pos = null, links = [], r = [], groups = [];
    const LEFT = 84, RIGHT = 124, TOP = 16, BOT = 8;

    function layout() {
      const d = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight;
      if (w === W && h === H && pos) return;
      W = w; H = h; canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); g.setTransform(d, 0, 0, d, 0, 0);
      const sizes = net.sizes, cols = sizes.map((_, l) => LEFT + (W - LEFT - RIGHT) * l / (sizes.length - 1));
      pos = sizes.map((n, l) => {
        const ys = new Float32Array(n);
        if (l === 0) { // the inputs, with a little gap between groups
          const gaps = inputs.reduce((a, gname, i) => a + (i && gname !== inputs[i - 1] ? 1 : 0), 0), gap = 4, step = (H - TOP - BOT - gaps * gap) / Math.max(1, n - 1);
          let y = TOP; groups = [];
          for (let i = 0; i < n; i++) {
            if (i && inputs[i] !== inputs[i - 1]) y += gap;
            ys[i] = y;
            if (!i || inputs[i] !== inputs[i - 1]) groups.push({ name: inputs[i] || '', from: y, to: y }); else groups[groups.length - 1].to = y;
            y += step;
          }
        } else { const m = Math.min(1, (n - 1) / 30), span = (H - TOP - BOT) * (0.35 + 0.65 * m), y0 = TOP + (H - TOP - BOT - span) / 2; for (let i = 0; i < n; i++) ys[i] = n > 1 ? y0 + span * i / (n - 1) : H / 2; }
        return { x: cols[l], ys };
      });
      r = sizes.map((n, l) => Math.max(1.2, Math.min(6, (l === 0 ? (H - TOP - BOT) / n : pos[l].ys[1] - pos[l].ys[0] || 12) * 0.4)));
    }

    const V = {
      set(n) {
        net = n; pos = null; W = H = 0; links = [];
        // each layer's share of the lines, by the square root of how many connections it has
        const sq = net.layers.map(L => Math.sqrt(L.W.length)), tot = sq.reduce((a, b) => a + b, 0);
        net.layers.forEach((L, l) => {
          const k = Math.min(L.W.length, Math.round(LINES * sq[l] / tot)), idx = Uint32Array.from({ length: L.W.length }, (_, i) => i);
          idx.sort((a, b) => Math.abs(L.W[b]) - Math.abs(L.W[a]));
          const top = Math.abs(L.W[idx[0]]) || 1;
          for (let q = 0; q < k; q++) { const i = idx[q]; links.push({ l, from: i % L.nin, to: Math.floor(i / L.nin), w: L.W[i] / top }); }
        });
      },
      hit(x, y) {
        if (!pos) return null;
        let best = null, bd = 12;
        pos.forEach((p, l) => { if (Math.abs(x - p.x) > 12) return; p.ys.forEach((py, i) => { const d = Math.hypot(x - p.x, y - py); if (d < bd) { bd = d; best = { layer: l, i }; } }); });
        return best;
      },
      draw(keep, o = {}) {
        if (!net) return;
        layout();
        g.clearRect(0, 0, W, H);
        const act = (l, i) => keep && keep[l] ? Math.max(-1, Math.min(1, keep[l][i])) : 0, pick = o.pick;
        // the lines, in buckets of colour and brightness (one stroke each)
        const paths = Array.from({ length: 2 * BUCKETS }, () => new Path2D());
        for (const k of links) {
          const a = Math.abs(k.w) * (keep ? 0.12 + 0.88 * Math.abs(act(k.l, k.from)) : 0.7);
          const b = Math.min(BUCKETS - 1, Math.floor(a * BUCKETS)); if (b < 1 && keep) continue;
          const p = paths[(k.w > 0 ? 0 : BUCKETS) + b], A = pos[k.l], B = pos[k.l + 1];
          p.moveTo(A.x, A.ys[k.from]); p.lineTo(B.x, B.ys[k.to]);
        }
        paths.forEach((p, j) => { const b = j % BUCKETS; g.strokeStyle = `rgba(${j < BUCKETS ? WARM : COOL},${0.05 + 0.16 * b})`; g.lineWidth = 0.5 + 0.35 * b; g.stroke(p); });
        // the picked neuron's own connections, all of them, brighter
        if (pick) {
          for (const [l, into] of [[pick.layer - 1, true], [pick.layer, false]]) {
            const L = net.layers[l]; if (!L) continue;
            const m = into ? L.nin : L.n, ws = Array.from({ length: m }, (_, j) => into ? L.W[pick.i * L.nin + j] : L.W[j * L.nin + pick.i]);
            const top = Math.max(...ws.map(Math.abs)) || 1;
            ws.forEach((w, j) => {
              const s = Math.abs(w) / top; if (s < 0.25) return;
              g.strokeStyle = `rgba(${w > 0 ? WARM : COOL},${0.25 + 0.7 * s})`; g.lineWidth = 0.6 + 2 * s; g.beginPath();
              if (into) { g.moveTo(pos[l].x, pos[l].ys[j]); g.lineTo(pos[l + 1].x, pos[l + 1].ys[pick.i]); } else { g.moveTo(pos[l].x, pos[l].ys[pick.i]); g.lineTo(pos[l + 1].x, pos[l + 1].ys[j]); }
              g.stroke();
            });
          }
        }
        // the neurons
        pos.forEach((p, l) => p.ys.forEach((y, i) => {
          const a = act(l, i), m = Math.abs(a);
          g.fillStyle = m < 0.03 ? 'rgba(120,135,150,.35)' : `rgba(${a > 0 ? '255,170,90' : '110,200,255'},${0.3 + 0.7 * m})`;
          g.beginPath(); g.arc(p.x, y, r[l] * (0.8 + 0.5 * m), 0, 2 * Math.PI); g.fill();
        }));
        if (net.born) { // new neurons: a green ring, fading in
          g.lineWidth = 1.5; g.strokeStyle = `rgba(125,255,107,${0.25 + 0.75 * (net.bornF ?? 1)})`;
          pos.forEach((p, l) => { for (let i = net.born[l]; i < p.ys.length; i++) { g.beginPath(); g.arc(p.x, p.ys[i], r[l] + 2.5, 0, 2 * Math.PI); g.stroke(); } });
        }
        if (pick && pos[pick.layer]) { const p = pos[pick.layer]; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(p.x, p.ys[pick.i], r[pick.layer] + 4, 0, 2 * Math.PI); g.stroke(); }
        // labels: the input groups on the left, each output on the right
        g.font = '11px system-ui'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(163,179,197,.9)'; g.textAlign = 'right';
        let lastY = -99;
        for (const gr of groups) { const y = (gr.from + gr.to) / 2; if (y - lastY < 11) continue; lastY = y; g.fillText(gr.name, LEFT - 8, y); }
        g.textAlign = 'left';
        const last = pos.length - 1;
        outputs.forEach((name, i) => {
          const v = keep && keep[last] ? keep[last][i] : null, t = o.out && v != null ? o.out(i, v) : '';
          g.fillStyle = t && t.on ? '#ffd84a' : 'rgba(238,242,246,.9)';
          g.fillText(name + (t && t.text ? ' ' + t.text : ''), pos[last].x + 10, pos[last].ys[i]);
        });
        g.textAlign = 'center'; g.fillStyle = 'rgba(163,179,197,.7)'; g.font = '10px system-ui';
        pos.forEach((p, l) => g.fillText(l === 0 ? 'sees' : l === last ? 'does' : 'thinks', p.x, 6));
      },
    };
    return V;
  };

  // the hunter brain's labels: each input's group (the senses' groups, merged so they read; then its memory) and
  // each output, in plain words
  YS.BrainView.hunterLabels = () => {
    const eye = { 'ALE-L': 'side eye L', 'ALE-R': 'side eye R', 'PLE-L': 'back eye L', 'PLE-R': 'back eye R' };
    const inputs = YS.SENSES.layout.map(({ group }) => group.startsWith('front') ? 'front eyes ' + group.slice(5) : eye[group.split(' ')[0]] || group);
    for (const m of YS.HUNTER.MEMORY) inputs.push(m.startsWith('last') ? 'memory: did' : 'memory: saw');
    const outputs = ['walk sideways', 'walk ahead', 'turn', 'look up/down', 'sneak', 'leap', 'web', 'snip', 'light', 'fan'];
    const names = inputs.map((gr, i) => `${gr} \u00b7 ${i < YS.SENSES.size ? YS.SENSES.layout[i].name : YS.HUNTER.MEMORY[i - YS.SENSES.size].replace(/^(last|saw) /, '')}`);
    return { inputs, outputs, names };
  };
  // what an output says, for its label: the numbers as they are, the yes/no ones as yes when it would
  YS.BrainView.hunterOut = (i, v) => i < YS.HUNTER.CONT ? { text: (v >= 0 ? '+' : '') + Math.max(-1, Math.min(1, v)).toFixed(1), on: Math.abs(v) > 0.3 } : { text: v > 0 ? 'yes' : '', on: v > 0 };
})(globalThis.YS = globalThis.YS || {});
