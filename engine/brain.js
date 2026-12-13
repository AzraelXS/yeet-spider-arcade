// YS engine · brain: a small neural network (a multilayer perceptron) in plain JS, for robots that learn. No libraries:
// the same few loops train it (in the robot gym's workers) and run it (in the game, ten times a second).
//   const net = YS.Brain.create({ sizes: [117, 128, 128, 10], seed })   tanh between layers, plain sums at the end
//   const out = YS.Brain.forward(net, x)            x: numbers (Float32Array or array) -> Float32Array
//   const T = YS.Brain.trainer(net, { lr })         T.add(x, grad(out) -> dLoss/dOut)  ...  T.step()  (Adam)
//                                                   T.take() / T.absorb(sum, count): a batch's work shared between workers
//   const json = YS.Brain.save(net, meta)           { v, sizes, params (float32 as base64), meta }; YS.Brain.load(json)
//   YS.Brain.squeeze(net) / unsqueeze(c)            a snapshot, a byte a number (for looking at, as it learned)
//   YS.Brain.widen(net, l, k, seed)                 k more neurons in hidden layer l (1-based), doing what it did
// forward(net, x, keep) also fills keep[] with every layer's values (keep[0] = x): for learning, and for a brain view.
(function (YS) {
  const B = {};
  const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

  // weights start small and random (Glorot): the last layer smaller still, so a new brain starts out undecided
  B.create = ({ sizes, seed = 1 }) => {
    const r = rng(seed), layers = [];
    for (let i = 1; i < sizes.length; i++) {
      const nin = sizes[i - 1], n = sizes[i], W = new Float32Array(n * nin), b = new Float32Array(n);
      const a = Math.sqrt(6 / (nin + n)) * (i === sizes.length - 1 ? 0.1 : 1);
      for (let k = 0; k < W.length; k++) W[k] = (r() * 2 - 1) * a;
      layers.push({ nin, n, W, b });
    }
    return { sizes: sizes.slice(), layers, meta: {} };
  };
  B.count = net => net.layers.reduce((s, l) => s + l.W.length + l.b.length, 0);

  B.forward = (net, x, keep) => {
    let h = x; if (keep) keep[0] = x;
    const last = net.layers.length - 1;
    for (let i = 0; i <= last; i++) {
      const { nin, n, W, b } = net.layers[i], out = new Float32Array(n);
      for (let j = 0; j < n; j++) {
        let s = b[j]; const o = j * nin;
        for (let k = 0; k < nin; k++) s += W[o + k] * h[k];
        out[j] = i === last ? s : Math.tanh(s);
      }
      h = out; if (keep) keep[i + 1] = out;
    }
    return h;
  };

  // learning: add examples one by one (each with how the loss changes with the outputs), then step once per batch.
  // Adam: each weight moves by its own smoothed gradient over its own smoothed size, so one learning rate suits all
  B.trainer = (net, opt = {}) => {
    let lr = opt.lr || 1e-3; const b1 = 0.9, b2 = 0.999, eps = 1e-8, decay = opt.decay || 0, clip = opt.clip || 5;
    const z = () => net.layers.map(l => ({ W: new Float32Array(l.W.length), b: new Float32Array(l.b.length) }));
    let g = z(), m = z(), v = z(), t = 0, n = 0;
    const keep = [];
    const T = {
      // x: the input; grad(out): dLoss/dOut (Float32Array) for this example. Returns what grad returned as .loss
      add(x, grad) {
        const out = B.forward(net, x, keep), d0 = grad(out);
        let d = d0;
        for (let i = net.layers.length - 1; i >= 0; i--) {
          const l = net.layers[i], gi = g[i], hin = keep[i], { nin, W } = l;
          for (let j = 0; j < l.n; j++) {
            const dj = d[j]; if (dj === 0) continue;
            gi.b[j] += dj; const o = j * nin;
            for (let k = 0; k < nin; k++) gi.W[o + k] += dj * hin[k];
          }
          if (i > 0) { // back through the tanh of the layer below
            const dh = new Float32Array(nin);
            for (let j = 0; j < l.n; j++) { const dj = d[j]; if (dj === 0) continue; const o = j * nin; for (let k = 0; k < nin; k++) dh[k] += W[o + k] * dj; }
            for (let k = 0; k < nin; k++) dh[k] *= 1 - hin[k] * hin[k];
            d = dh;
          }
        }
        n++;
        return d0.loss;
      },
      step() {
        if (!n) return;
        t++;
        // the batch's mean gradient, its overall size capped (a strange batch can't throw the brain off)
        let sq = 0;
        for (const gi of g) { for (const x of gi.W) sq += x * x; for (const x of gi.b) sq += x * x; }
        const norm = Math.sqrt(sq) / n, k = (norm > clip ? clip / norm : 1) / n;
        const c1 = 1 - Math.pow(b1, t), c2 = 1 - Math.pow(b2, t);
        net.layers.forEach((l, i) => {
          for (const key of ['W', 'b']) {
            const P = l[key], G = g[i][key], M1 = m[i][key], V = v[i][key];
            for (let q = 0; q < P.length; q++) {
              const gq = G[q] * k + (key === 'W' ? decay * P[q] : 0);
              M1[q] = b1 * M1[q] + (1 - b1) * gq; V[q] = b2 * V[q] + (1 - b2) * gq * gq;
              P[q] -= lr * (M1[q] / c1) / (Math.sqrt(V[q] / c2) + eps);
              G[q] = 0;
            }
          }
        });
        n = 0;
      },
      get steps() { return t; },
      get lr() { return lr; }, set lr(x) { lr = x; }, // (turned down as practice goes on: practise, in the gym)
      // sharing the work of a batch between workers: take() hands over what was added (summed, in one array, layer by
      // layer: W then b) and starts again from nothing; absorb(sum, count) adds another worker's in, before step()
      take() {
        const f = new Float32Array(B.count(net)); let o = 0;
        for (const gi of g) for (const key of ['W', 'b']) { f.set(gi[key], o); o += gi[key].length; gi[key].fill(0); }
        const k = n; n = 0; return { sum: f, count: k };
      },
      absorb(f, count) {
        let o = 0;
        for (const gi of g) for (const key of ['W', 'b']) { const G = gi[key]; for (let q = 0; q < G.length; q++) G[q] += f[o + q]; o += G.length; }
        n += count;
      },
      get grads() { return g; }, // summed since the last step (for checking the sums, and a brain view)
    };
    return T;
  };

  // ---- keeping a brain: its numbers as float32, in base64 ----
  const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return btoa(s); };
  B.save = (net, meta = net.meta) => {
    const all = new Float32Array(B.count(net)); let o = 0;
    for (const l of net.layers) { all.set(l.W, o); o += l.W.length; all.set(l.b, o); o += l.b.length; }
    return { v: 1, sizes: net.sizes.slice(), params: b64(new Uint8Array(all.buffer)), meta: meta || {} };
  };
  B.load = json => {
    if (!json || json.v !== 1 || !Array.isArray(json.sizes) || json.sizes.length < 2) throw new Error('not a brain');
    const net = B.create({ sizes: json.sizes }), s = atob(json.params), bytes = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
    if (bytes.length !== 4 * B.count(net)) throw new Error('brain is the wrong size');
    const all = new Float32Array(bytes.buffer); let o = 0;
    for (const l of net.layers) { l.W.set(all.subarray(o, o + l.W.length)); o += l.W.length; l.b.set(all.subarray(o, o + l.b.length)); o += l.b.length; }
    net.meta = json.meta || {};
    return net;
  };
  B.copy = net => B.load(B.save(net));
  // a snapshot (the brain view's time-lapse): every number squeezed into one byte, each layer's weights and biases
  // scaled by their own largest, about a quarter of save's size. Close enough to look at, not to play with.
  //   const c = B.squeeze(net)  ->  { v, sizes, q (int8, base64), scales: [W, b of each layer] };  B.unsqueeze(c) -> net
  B.squeeze = net => {
    const q = new Int8Array(B.count(net)), scales = []; let o = 0;
    for (const l of net.layers) for (const P of [l.W, l.b]) {
      let m = 0; for (const x of P) m = Math.max(m, Math.abs(x));
      scales.push(+m.toPrecision(6));
      for (const x of P) q[o++] = m ? Math.round(x / m * 127) : 0;
    }
    return { v: 1, sizes: net.sizes.slice(), q: b64(new Uint8Array(q.buffer)), scales };
  };
  B.unsqueeze = c => {
    const net = B.create({ sizes: c.sizes }), s = atob(c.q);
    if (s.length !== B.count(net)) throw new Error('snapshot is the wrong size');
    let o = 0, k = 0;
    for (const l of net.layers) for (const P of [l.W, l.b]) { const m = c.scales[k++] / 127; for (let i = 0; i < P.length; i++) { const b = s.charCodeAt(o++); P[i] = (b > 127 ? b - 256 : b) * m; } }
    return net;
  };
  // growing (Net2Net's wider net): k new neurons in hidden layer l (net.sizes[l]), each a copy of one already there
  // (its incoming weights and bias, with a whisper of noise so they can tell themselves apart as they learn). A
  // neuron and its copies share what it said to the next layer, in random shares that add up to all of it, so the
  // brain still does just what it did. They're added at the end of the layer; returns which neuron each copies.
  B.widen = (net, l, k, seed = 1) => {
    if (!(l >= 1 && l < net.sizes.length - 1) || !(k > 0)) throw new Error('only a hidden layer can grow');
    const r = rng(seed), A = net.layers[l - 1], N = net.layers[l], n = A.n, nin = A.nin, m = n + k;
    const from = Array.from({ length: k }, (_, j) => j < n ? Math.floor(r() * n) : j % n);
    // into the layer: the copies' rows
    const W = new Float32Array(m * nin), b = new Float32Array(m);
    W.set(A.W); b.set(A.b);
    from.forEach((s, j) => {
      const o = (n + j) * nin; let rms = 0;
      for (let q = 0; q < nin; q++) rms += A.W[s * nin + q] ** 2;
      rms = Math.sqrt(rms / nin) * 1e-3;
      for (let q = 0; q < nin; q++) W[o + q] = A.W[s * nin + q] + (r() * 2 - 1) * rms;
      b[n + j] = A.b[s];
    });
    // out of it: each neuron's share of what it said
    const share = new Float32Array(m), group = new Map();
    for (let i = 0; i < m; i++) { const s = i < n ? i : from[i - n]; share[i] = 0.5 + r(); (group.get(s) || group.set(s, []).get(s)).push(i); }
    for (const ids of group.values()) { const t = ids.reduce((a, i) => a + share[i], 0); for (const i of ids) share[i] /= t; }
    const W2 = new Float32Array(N.n * m);
    for (let o = 0; o < N.n; o++) for (let i = 0; i < m; i++) W2[o * m + i] = N.W[o * n + (i < n ? i : from[i - n])] * share[i];
    net.layers[l - 1] = { nin, n: m, W, b };
    net.layers[l] = { nin: m, n: N.n, W: W2, b: N.b };
    net.sizes[l] = m;
    return from;
  };
  YS.Brain = B;
})(globalThis.YS = globalThis.YS || {});
