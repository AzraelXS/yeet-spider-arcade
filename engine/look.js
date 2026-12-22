// YS engine · look: the spider's outfit, shared by every minigame.
// The outfit is one small plain object (YS.look.current). It is saved in YS.store and carried between
// arcade pages in the URL hash (#look=...), so a page with blocked storage still gets the outfit.
// Loading this module after the engine replaces YS.spiderParts (same signature, so games need no changes)
// and wraps YS.Web so webs come out in the chosen colour. Colours: null = factory default, '#rrggbb', 'rainbow' or
// 'candy' (cotton candy: drifts pink, lavender, sky blue), optionally followed by a finish ('.metal', '.chrome',
// '.pearl' = iridescent) and '.glitter', e.g. 'candy.pearl.glitter'. Webs stay plain colours.
(function (YS) {
  const { add, sub, mul, dot, cross, norm, len, lerp, inFrame, seg, ball, model } = YS.math;
  const KEY = 'ys.look.v1';

  // ---- the catalogue: what the wardrobe offers ----
  const STYLES = {
    socks: ['none', 'plain', 'stripes', 'dots'],
    shoes: ['none', 'sneaker', 'boot', 'flipper', 'clown'],
    hat: ['none', 'top', 'party', 'beanie', 'crown', 'propeller', 'cowboy', 'bow'],
    hair: ['none', 'tufts', 'fuzzy', 'spiky'],
    shirt: ['none', 'tee', 'long', 'tank'],
    pants: ['none', 'shorts', 'long', 'bell'],
  };
  const FACE = ['googly', 'shades', 'stache', 'bowtie'];
  const SWATCHES = ['#ff4f4f', '#ff8a1f', '#ffd23f', '#5ee36a', '#3fe0c8', '#4aa8ff', '#7b5cff', '#ff4fa3', '#ffffff', '#8a94a3', '#2a2d33', '#8b5a2b', 'rainbow', 'candy'];
  const FINISHES = ['', 'metal', 'chrome', 'pearl'];
  const NAMES = { '#ff4f4f': 'Red', '#ff8a1f': 'Orange', '#ffd23f': 'Yellow', '#5ee36a': 'Green', '#3fe0c8': 'Aqua', '#4aa8ff': 'Blue', '#7b5cff': 'Purple', '#ff4fa3': 'Pink', '#ffffff': 'White', '#8a94a3': 'Silver', '#2a2d33': 'Black', '#8b5a2b': 'Brown', rainbow: 'Rainbow', candy: 'Cotton candy' };
  const fresh = () => ({
    v: 1, t: 0, name: '', body: null, plate: null, chels: null, palps: { col: null, col2: null }, legs: [null, null, null, null, null, null, null, null], eyes: null, spots: null, band: null, joints: null,
    socks: { style: 'none', col: '#ffffff', col2: '#ff4fa3' }, shoes: { style: 'none', col: '#ff4f4f' },
    hat: { style: 'none', col: '#7b5cff' }, hair: { style: 'none', col: '#2a2d33' }, face: { googly: false, shades: false, stache: false, bowtie: false, col: '#2a2d33' },
    shirt: { style: 'none', pat: 'plain', col: '#4aa8ff', col2: '#ffffff' }, pants: { style: 'none', pat: 'plain', col: '#7b5cff', col2: '#ffd23f' },
    web: null,
  });

  // outfits arrive from storage and URLs: keep only known fields with valid values
  const okCol = v => v === null || (typeof v === 'string' && /^(#[0-9a-f]{6}|rainbow|candy)(\.(metal|chrome|pearl))?(\.glitter)?$/i.test(v));
  const plainCol = v => (v === null || /^(#[0-9a-f]{6}|rainbow|candy)$/i.test(v) ? v : null);
  const pickCol = (v, d) => (v !== undefined && okCol(v) ? v : d);
  function clean(x) {
    const L = fresh(); if (!x || typeof x !== 'object') return L;
    if (typeof x.t === 'number' && isFinite(x.t)) L.t = x.t;
    if (typeof x.name === 'string') L.name = x.name.replace(/[\u0000-\u001f]/g, '').slice(0, 18);
    for (const k of ['body', 'plate', 'chels', 'eyes', 'spots', 'band', 'joints']) L[k] = pickCol(x[k], null);
    L.web = plainCol(pickCol(x.web, null));
    if (x.palps && typeof x.palps === 'object') { L.palps.col = pickCol(x.palps.col, null); L.palps.col2 = pickCol(x.palps.col2, null); }
    if (Array.isArray(x.legs)) for (let i = 0; i < 8; i++) L.legs[i] = pickCol(x.legs[i], null);
    for (const k of ['socks', 'shoes', 'hat', 'hair', 'shirt', 'pants']) {
      const s = x[k]; if (!s || typeof s !== 'object') continue;
      if (STYLES[k].includes(s.style)) L[k].style = s.style;
      L[k].col = pickCol(s.col, L[k].col) || L[k].col;
      if (YS.clothes.PATTERNS.includes(s.pat) && L[k].pat) L[k].pat = s.pat;
      if (L[k].col2) L[k].col2 = pickCol(s.col2, L[k].col2) || L[k].col2;
    }
    if (x.face && typeof x.face === 'object') { for (const k of FACE) L.face[k] = !!x.face[k]; L.face.col = pickCol(x.face.col, L.face.col) || L.face.col; }
    return L;
  }

  // ---- colours ----
  const cache = {};
  const hex = h => cache[h] || (cache[h] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255));
  function hsv(h, s, v) {
    h = ((h % 1) + 1) % 1; const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  }
  const now = () => performance.now() / 1000;
  // a colour value split into its base colour, finish and glitter (and joined back up)
  const parsed = {};
  const parse = v => !v ? { base: v, fin: '', glit: false } : parsed[v] || (parsed[v] = (() => {
    const p = v.split('.'); return { base: p[0], fin: FINISHES.includes(p[1]) ? p[1] : '', glit: p.includes('glitter') };
  })());
  const join = (base, fin, glit) => !base ? base : base + (fin ? '.' + fin : '') + (glit ? '.glitter' : '');
  // painted colours carry their finish to the renderer as tags on the colour array (see YS.Gfx draw)
  const keep = (from, c) => { if (from.fin || from.glit) { c.fin = from.fin; c.glit = from.glit; } return c; };
  const tagged = {};
  const tag = (p, c) => !p.fin && !p.glit ? c : keep({ fin: FINISHES.indexOf(p.fin), glit: p.glit ? 1 : 0 }, c);
  const CANDY = [[1, 0.62, 0.86], [0.8, 0.68, 1], [0.6, 0.82, 1], [0.8, 0.68, 1]];
  const candy = x => { x = ((x % 1) + 1) % 1 * CANDY.length; const i = Math.floor(x), f = x - i, a = CANDY[i], b = CANDY[(i + 1) % CANDY.length], s = f * f * (3 - 2 * f); return lerp(a, b, s); };
  // resolve a colour value; rainbow and cotton candy drift over time and `phase` offsets them per part
  const colour = (v, phase = 0, def = YS.palette.metal, t = now()) => {
    if (!v) return def;
    const p = parse(v);
    if (p.base === 'rainbow') return tag(p, hsv(t * 0.18 + phase, 0.78, 1));
    if (p.base === 'candy') return tag(p, candy(t * 0.12 + phase));
    return tagged[v] || (tagged[v] = tag(p, hex(p.base).slice()));
  };
  const shade = (c, k) => keep(c, [c[0] * k, c[1] * k, c[2] * k]);

  // ---- a random goofy outfit (the wardrobe's Surprise button, and the school's class): changes L in place ----
  function randomize(L, R = Math.random) {
    const cols = SWATCHES, pick0 = a => a[Math.floor(R() * a.length)];
    // most parts plain, some metal, mirror or iridescent, a few sparkly
    const fancy = c => join(c, R() < 0.3 ? pick0(FINISHES.slice(1)) : '', R() < 0.15);
    const pick = a => a === cols ? fancy(pick0(cols)) : pick0(a);
    L.body = R() < 0.25 ? null : pick(cols); L.plate = pick(cols); L.eyes = R() < 0.5 ? null : pick(cols);
    L.chels = R() < 0.3 ? null : pick(cols);
    L.palps = { col: R() < 0.3 ? null : pick(cols), col2: R() < 0.2 ? null : pick(cols) };
    const legMode = R(); const one = pick(cols), two = pick(cols);
    L.legs = L.legs.map((_, i) => legMode < 0.3 ? one : legMode < 0.6 ? (i % 2 ? one : two) : legMode < 0.85 ? cols[i % 8] : 'rainbow');
    L.socks = { style: pick(STYLES.socks), col: pick(cols), col2: pick(cols) };
    L.shoes = { style: pick(STYLES.shoes.slice(1)), col: pick(cols) };
    L.hat = { style: pick(STYLES.hat.slice(1)), col: pick(cols) };
    L.face = { googly: R() < 0.45, shades: R() < 0.25, stache: R() < 0.35, bowtie: R() < 0.35, col: pick(cols) };
    L.web = R() < 0.35 ? 'rainbow' : pick0(cols);
    L.spots = R() < 0.5 ? null : pick(cols); // last, so older random draws (the school's class) come out as before
    L.band = R() < 0.6 ? null : pick(cols);
    L.joints = R() < 0.6 ? null : pick(cols);
    L.hair = { style: pick(STYLES.hair), col: pick(cols) };
    for (const k of ['shirt', 'pants']) L[k] = { style: R() < 0.35 ? 'none' : pick(STYLES[k].slice(1)), pat: pick(YS.clothes.PATTERNS), col: pick(cols), col2: pick(cols) };
    return L;
  }

  // ---- state: hash > storage > defaults ----
  const listeners = [];
  const look = { STYLES, FACE, SWATCHES, FINISHES, NAMES, KEY, fresh, clean, colour, hsv, parse, join, randomize, current: fresh() };
  function fromHash() {
    const m = /[#&]look=([^&]+)/.exec(location.hash || ''); if (!m) return null;
    try { return clean(JSON.parse(decodeURIComponent(m[1]))); } catch (e) { return null; }
  }
  function fromStore() { try { const s = YS.store.get(KEY); return s ? clean(JSON.parse(s)) : null; } catch (e) { return null; } }
  look.save = () => { YS.store.set(KEY, JSON.stringify(look.current)); /* if storage is blocked, the hash still carries it */ };
  const apply = L => { look.current = L; look.save(); listeners.forEach(fn => fn(look.current)); };
  look.set = L => { L = clean(L); L.t = Date.now(); apply(L); pushSoon(); };
  look.reset = () => look.set(fresh());
  look.onChange = fn => listeners.push(fn);
  // a link to another arcade page that carries the outfit along
  look.href = page => page + '#look=' + encodeURIComponent(JSON.stringify(look.current));
  const h = fromHash(), s = fromStore();
  look.current = h && (!s || h.t >= s.t) ? h : s || h || fresh();
  if (h) look.save();
  YS.look = look;

  // ---- cloud copy: the viewer's own private db document, so the outfit survives a cleared browser and
  // follows them to other devices. Optional: without the db capability everything above still works.
  let ref = null, busy = false, again = false, timer = 0;
  function pushSoon() { clearTimeout(timer); timer = setTimeout(push, 700); }
  async function push() {
    if (!ref) return; if (busy) { again = true; return; }
    busy = true;
    try { await ref.set({ look: look.current }); } catch (e) { /* offline or read-only: the local copy still holds it */ }
    busy = false; if (again) { again = false; push(); }
  }
  async function connect() {
    try {
      const C = globalThis.claude; if (!C || !C.use) return false;
      const [db, user] = await Promise.all([C.use('db'), C.use('user')]);
      if (!db || !user) return true;
      const id = await user.id(); if (!id) return true;
      const r = db.doc('data/users/' + id + '/look'), snap = await r.get();
      ref = r; look.cloud = true;
      const remote = snap.exists && snap.data() ? clean(snap.data().look) : null;
      if (remote && remote.t > look.current.t) apply(remote);
      else if (look.current.t > (remote ? remote.t : 0)) push();
    } catch (e) { /* no cloud copy this visit */ }
    return true;
  }
  // the page runtime may attach window.claude a moment after this script runs
  let tries = 0; (function tryConnect() { connect().then(ok => { if (!ok && ++tries < 8) setTimeout(tryConnect, 500); }); })();

  // ---- drawing helpers ----
  // shape in a local frame given by unit axes X, Y, Z around point o
  const piece = (o, X, Y, Z, s, off) => model(mul(X, s[0]), mul(Y, s[1]), mul(Z, s[2]), add(o, add(add(mul(X, off[0]), mul(Y, off[1])), mul(Z, off[2]))));
  const spun = (f, ang) => { const c = Math.cos(ang), s = Math.sin(ang); return { o: f.o, x: add(mul(f.x, c), mul(f.z, s)), y: f.y, z: add(mul(f.x, -s), mul(f.z, c)) }; };

  // where hats sit: on the flat top of the carapace, just behind the eyes, and how oversized they are (bigger = sillier)
  // (positions on the head below are given from the face, FZ, so they follow it if the carapace is reshaped)
  const FZ = YS.spiderShape.FACE_Z, HZ = FZ - 0.37, HY = YS.spiderShape.TOP(HZ) - 0.01, HS = 1.7;
  function hat(out, M, F, L, t) {
    const st = L.hat.style; if (st === 'none') return;
    const c = colour(L.hat.col, 0.1, YS.palette.orange, t), W = YS.palette.white, D = YS.palette.dark, sp = { spec: 0.5 };
    // a scaled frame with its origin on top of the head: hat shapes are modelled at unit scale around (0, 0, 0)
    const f = { o: add(F.o, add(mul(F.y, HY), mul(F.z, HZ))), x: mul(F.x, HS), y: mul(F.y, HS), z: mul(F.z, HS) };
    const at = (y, z = 0) => [0, y, z];
    if (st === 'top') {
      out.push([M.ring, inFrame(f, [0.27, 0.03, 0.27], at(0.02)), c, sp]);
      out.push([M.ring, inFrame(f, [0.17, 0.32, 0.17], at(0.19)), c, sp]);
      out.push([M.ring, inFrame(f, [0.175, 0.06, 0.175], at(0.08)), shade(c, 0.45), sp]);
    } else if (st === 'party') {
      out.push([M.cone, inFrame(f, [0.15, 0.4, 0.15], at(0.2)), c, sp]);
      out.push([M.ring, inFrame(f, [0.155, 0.04, 0.155], at(0.02)), W, sp]);
      out.push([M.ico1, inFrame(f, [0.06, 0.06, 0.06], at(0.42)), colour('rainbow', 0, W, t), { spec: 0.4 }]);
    } else if (st === 'beanie') {
      out.push([M.ico1, inFrame(f, [0.21, 0.17, 0.21], at(0.0)), c, { spec: 0.15 }]);
      out.push([M.ring, inFrame(f, [0.215, 0.07, 0.215], at(0.02)), shade(c, 0.75), { spec: 0.15 }]);
      out.push([M.ico1, inFrame(f, [0.075, 0.075, 0.075], at(0.2)), W, { spec: 0.1 }]);
    } else if (st === 'crown') {
      out.push([M.ring, inFrame(f, [0.19, 0.09, 0.19], at(0.05)), c, { spec: 1 }]);
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2, x = Math.cos(a) * 0.15, z = Math.sin(a) * 0.15;
        out.push([M.cone, inFrame(f, [0.05, 0.13, 0.05], [x, 0.15, z]), c, { spec: 1 }]);
        out.push([M.ico0, inFrame(f, [0.03, 0.03, 0.03], [x * 1.12, 0.05, z * 1.12]), colour('rainbow', i / 6, W, t), { e: 0.6 }]);
      }
    } else if (st === 'propeller') {
      // the dome sits down on the head (PY) but is a bit shallower front-to-back and nudged back (PZ), so its
      // front stops short of the eyes and glasses; the visor (VY) rests on the head's top edge, just above googly eyes
      const PY = 0.03, PZ = -0.05, VY = 0.023;
      out.push([M.ico1, inFrame(f, [0.2, 0.13, 0.17], at(PY, PZ)), c, sp]);
      out.push([M.box, inFrame(f, [0.26, 0.025, 0.16], at(VY, 0.2 + PZ)), shade(c, 0.7), sp]);
      out.push([M.hex, inFrame(f, [0.015, 0.14, 0.015], at(0.18 + PY, PZ)), D, sp]);
      const r = spun(F, t * 14), hub = add(f.o, add(mul(f.y, 0.25 + PY), mul(f.z, PZ))), B = 0.46 * HS;
      out.push([M.box, piece(hub, r.x, r.y, r.z, [B, 0.025, 0.1], [0, 0, 0]), [1, 0.3, 0.3], sp]);
      out.push([M.box, piece(hub, r.z, r.y, r.x, [B, 0.025, 0.1], [0, 0.004, 0]), [0.3, 0.6, 1], sp]);
    } else if (st === 'cowboy') {
      out.push([M.ring, inFrame(f, [0.34, 0.025, 0.31], at(0.03)), c, sp]);
      out.push([M.oct, inFrame(f, [0.16, 0.18, 0.18], at(0.13)), c, sp]);
      out.push([M.oct, inFrame(f, [0.165, 0.04, 0.185], at(0.07)), shade(c, 0.4), sp]);
    } else if (st === 'bow') {
      out.push([M.ico1, inFrame(f, [0.13, 0.09, 0.05], [-0.12, 0.07, -0.02]), c, sp]);
      out.push([M.ico1, inFrame(f, [0.13, 0.09, 0.05], [0.12, 0.07, -0.02]), c, sp]);
      out.push([M.ico1, inFrame(f, [0.055, 0.055, 0.055], [0, 0.07, -0.02]), shade(c, 0.75), sp]);
    }
  }

  function face(out, M, f, L, t, eyeC, eyeE, squint) {
    const F = L.face, c = colour(F.col, 0.3, YS.palette.dark, t), D = YS.palette.dark, W = YS.palette.white;
    const { EYES, FACE_Z: Z } = YS.spiderShape, sq = 1 - 0.7 * squint;
    // the front four: two big glowing headlights (googly eyes replace them) and a smaller pair beside them,
    // each a dome on the flat face with a little shine
    for (const [k, [x, y, r]] of [['AME', EYES.AME], ['ALE', EYES.ALE]]) for (const s of [-1, 1]) {
      if (F.googly && k === 'AME') continue;
      out.push([M.ico1, inFrame(f, [r, r * sq, r * 0.5], [s * x, y, Z]), eyeC, { e: eyeE }]);
      if (squint < 0.5) out.push([M.ico0, inFrame(f, [r * 0.22, r * 0.22, 0.02], [s * x - r * 0.38, y + r * 0.38 * sq, Z + r * 0.46]), W, { e: 1 }]);
    }
    sideEyes(out, M, f, eyeC, eyeE, squint);
    if (F.googly) {
      // pupils fall toward the ground, so they roll around when the spider tumbles
      let dx = -f.x[1], dy = -f.y[1]; const l = Math.hypot(dx, dy);
      if (l > 0.08) { dx /= l; dy /= l; } else { dx = 0; dy = 0; }
      const wob = Math.sin(t * 11) * 0.006, [x, y] = EYES.AME;
      for (const s of [-1, 1]) {
        out.push([M.ico1, inFrame(f, [0.145, 0.145, 0.05], [s * x, y, Z + 0.01]), W, { spec: 0.6 }]);
        out.push([M.ico1, inFrame(f, [0.075, 0.075, 0.035], [s * x + dx * 0.06 + wob, y + dy * 0.06, Z + 0.05]), D, { spec: 1 }]);
      }
    }
    if (F.shades) {
      const [x, y] = EYES.AME;
      for (const s of [-1, 1]) out.push([M.box, inFrame(f, [0.26, 0.2, 0.03], [s * x, y, Z + 0.08]), [0.04, 0.04, 0.06], { spec: 1.4 }]);
      out.push([M.box, inFrame(f, [0.68, 0.035, 0.03], [0, y + 0.085, Z + 0.08]), c, { spec: 0.8 }]);
      for (const s of [-1, 1]) out.push([M.box, inFrame(f, [0.03, 0.035, 0.2], [s * 0.34, y + 0.085, Z - 0.02]), c, { spec: 0.8 }]); // hinges into the face
    }
    if (F.stache) for (const s of [-1, 1]) {
      out.push([M.ico1, inFrame(f, [0.12, 0.045, 0.045], [s * 0.09, -0.01, Z + 0.04]), c, { spec: 0.2 }]);
      out.push([M.ico1, inFrame(f, [0.05, 0.04, 0.04], [s * 0.2, 0.02, Z + 0.03]), c, { spec: 0.2 }]);
    }
    if (F.bowtie) {
      // a chin bow under the face, its wings poking out either side of the chelicerae
      for (const s of [-1, 1]) out.push([M.ico1, inFrame(f, [0.11, 0.08, 0.035], [s * 0.2, -0.32, FZ - 0.08]), c, { spec: 0.5 }]);
      out.push([M.ico1, inFrame(f, [0.045, 0.045, 0.045], [0, -0.32, FZ - 0.07]), shade(c, 0.7), { spec: 0.5 }]);
    }
  }

  // the rest of a jumping spider's eight: a tiny eye on each side of the head (PME), and the two big rear ones (PLE)
  // on the top corners behind them, looking out and backwards. They glow and squint with the front four.
  const SIDE_EYE = { x: 0.548, y: 0.3, z: FZ - 0.23, r: 0.04 }, BACK_EYE = { x: 0.5, y: 0.46, z: FZ - 0.57, r: 0.065 };
  function sideEyes(out, M, f, eyeC, eyeE, squint) {
    const sq = 1 - 0.7 * squint, E = SIDE_EYE, B = BACK_EYE;
    for (const s of [-1, 1]) {
      out.push([M.ico0, inFrame(f, [0.03, E.r * sq, E.r], [s * E.x, E.y, E.z]), eyeC, { e: eyeE }]);
      // tipped out so they peek over the shoulders
      const X = norm(add(mul(f.x, 0.7), mul(f.y, s * 0.7))), Y = norm(add(mul(f.y, 0.7), mul(f.x, -s * 0.7)));
      const o = add(f.o, add(add(mul(f.x, s * B.x), mul(f.y, B.y)), mul(f.z, B.z)));
      out.push([M.ico1, model(mul(X, B.r * 0.5), mul(Y, B.r * sq), mul(f.z, B.r), o), eyeC, { e: eyeE }]);
    }
  }

  function sock(out, M, L, a, ft, l, t, th) {
    const st = L.socks.style; if (st === 'none') return false;
    const c1 = colour(L.socks.col, l / 8, YS.palette.white, t), c2 = colour(L.socks.col2, l / 8 + 0.5, YS.palette.orange, t), sp = { spec: 0.15 };
    const top = lerp(a, ft, 0.08), r = LEG_R[2] * th; // snug over the lower leg
    if (st === 'stripes') {
      const n = 5; for (let i = 0; i < n; i++) out.push([M.hex, seg(lerp(top, ft, i / n), lerp(top, ft, (i + 1) / n), r + 0.018), i % 2 ? c2 : c1, sp]);
    } else out.push([M.hex, seg(top, ft, r + 0.016), c1, sp]);
    if (st === 'dots') for (let i = 1; i < 4; i++) out.push([M.ico0, ball(lerp(top, ft, i / 4), r + 0.025 - i * 0.002), c2, sp]); // polka bumps
    out.push([M.ring, seg(lerp(a, ft, 0.02), lerp(a, ft, 0.12), r + 0.03), st === 'plain' ? c2 : c1, sp]); // cuff
    return true;
  }

  function shoe(out, M, L, h, a, ft, l, t, fz, th) {
    const st = L.shoes.style; if (st === 'none') return false;
    const c = colour(L.shoes.col, l / 8, YS.palette.orange, t), W = YS.palette.white, D = YS.palette.dark, sp = { spec: 0.6 };
    // shoe frame: U up the leg, Z toes pointing out along the leg's reach, X across
    let U = sub(a, ft); U = len(U) > 1e-4 ? norm(U) : [0, 1, 0];
    let out3 = sub(ft, h); out3 = sub(out3, mul(U, dot(out3, U)));
    if (len(out3) < 1e-3) out3 = sub(fz, mul(U, dot(fz, U)));
    const Z = norm(out3), X = cross(U, Z), K = 1.3 * th, P = (s, o) => piece(ft, X, U, Z, s.map(v => v * K), o.map(v => v * K));
    if (st === 'sneaker') {
      out.push([M.box, P([0.15, 0.11, 0.27], [0, -0.005, 0.05]), c, sp]);
      out.push([M.ico1, P([0.075, 0.055, 0.07], [0, -0.02, 0.18]), c, sp]);
      out.push([M.box, P([0.165, 0.035, 0.31], [0, -0.07, 0.06]), W, { spec: 0.2 }]);
      out.push([M.box, P([0.06, 0.02, 0.12], [0, 0.055, 0.07]), W, { spec: 0.2 }]); // laces
    } else if (st === 'boot') {
      out.push([M.box, P([0.16, 0.12, 0.26], [0, -0.01, 0.05]), c, sp]);
      out.push([M.hex, seg(ft, lerp(ft, a, 0.5), LEG_R[2] * th + 0.03), c, sp]);
      out.push([M.box, P([0.17, 0.035, 0.28], [0, -0.075, 0.05]), D, { spec: 0.3 }]);
    } else if (st === 'flipper') {
      out.push([M.box, P([0.13, 0.1, 0.15], [0, 0, 0.01]), c, sp]);
      out.push([M.box, P([0.3, 0.025, 0.42], [0, -0.06, 0.22]), c, sp]);
      out.push([M.box, P([0.2, 0.02, 0.06], [0, -0.05, 0.42]), shade(c, 0.7), sp]);
    } else if (st === 'clown') {
      out.push([M.box, P([0.2, 0.13, 0.4], [0, -0.005, 0.12]), c, sp]);
      out.push([M.ico1, P([0.13, 0.1, 0.12], [0, 0.0, 0.32]), c, sp]);
      out.push([M.box, P([0.21, 0.03, 0.46], [0, -0.075, 0.14]), W, { spec: 0.2 }]);
      out.push([M.ico0, P([0.035, 0.035, 0.035], [0, 0.07, 0.05]), W, { spec: 0.2 }]); // pompom button
    }
    return true;
  }

  // chelicerae ("chels"): two fat ice-cream cones hanging under the face, scoop on top, fang tip pointing down and a
  // little inward. Like a real Phidippus they come in shiny green by default; they swing apart and forward while the
  // spider is eating (opts.fang 0..1).
  const CHEL_DEF = '#2fd08a.pearl';
  function chels(out, M, f, L, t, accent, fang) {
    const c = colour(L.chels || CHEL_DEF, 0.6, accent, t), hi = keep(c, c.map(v => Math.min(1, v * 1.2 + 0.08))), sp = { spec: 0.7 };
    const at = o => add(f.o, add(add(mul(f.x, o[0]), mul(f.y, o[1])), mul(f.z, o[2])));
    for (const s of [-1, 1]) {
      const B = at([s * CHEL.x, CHEL.y, CHEL.z]), T = at([s * (CHEL.tx + 0.08 * fang), CHEL.ty + 0.12 * fang, CHEL.tz + 0.14 * fang]);
      const Y = norm(sub(T, B)), X = norm(cross(Y, f.z)), Z = cross(X, Y), Lc = len(sub(T, B));
      out.push([M.cone, piece(lerp(B, T, 0.5), X, Y, Z, [CHEL.r, Lc, CHEL.r], [0, 0, 0]), shade(c, 0.82), sp]); // the cone, apex = fang tip
      out.push([M.ico1, piece(B, X, Y, Z, [CHEL.r * 1.25, CHEL.r * 1.05, CHEL.r * 1.25], [0, -CHEL.r * 0.35, 0]), hi, sp]); // the scoop
    }
  }
  // pedipalps ("palps"): two little feeler arms either side of the chels, each a jointed arm ending in a round
  // bulb. Colour 1 paints the arm, colour 2 the bulb. They are drawn, not simulated: they waggle when idle, pump
  // along while walking, flap when the spider is held or flipping, droop when it is dizzy and reach in to hold
  // the snack while the spider is eating.
  function palps(out, M, f, L, t, metal, accent, spider, fang) {
    const st = spider.st, c1 = colour(L.palps.col, 0.7, metal, t), c2 = colour(L.palps.col2, 0.9, accent, t), J = colour(L.joints, 0.8, YS.palette.joint, t);
    const at = o => add(f.o, add(add(mul(f.x, o[0]), mul(f.y, o[1])), mul(f.z, o[2])));
    const walking = st.walk && st.tone > 0.7 && st.air === 0, flail = spider.held() || st.pose === 'flail' || st.air > 0.15;
    const droop = 1 - Math.min(1, st.tone / 0.7);
    for (const s of [-1, 1]) {
      const ph = s > 0 ? 0 : 1.9;
      let lift = 0.025 * Math.sin(t * 2.6 + ph) + 0.015 * Math.sin(t * 6.1 + ph * 2), reach = 0.02 * Math.sin(t * 1.7 + ph);
      if (walking) { const u = t * Math.PI * 2 * st.gaitFreq + (s > 0 ? 0 : Math.PI); reach += 0.07 * Math.sin(u); lift += 0.05 * Math.max(0, Math.cos(u)); }
      if (flail) { lift += 0.09 * Math.sin(t * 19 + ph * 1.7); reach += 0.05 * Math.sin(t * 13 + ph); }
      lift -= 0.12 * droop; reach -= 0.05 * droop;
      const B = at([s * 0.29, -0.2, FZ - 0.09]);
      const K = at([s * (0.38 - 0.04 * fang), -0.02 + lift * 0.6 + 0.06 * fang, FZ + 0.12 + reach * 0.5 + 0.08 * fang]);
      const T = at([s * (0.33 - 0.15 * fang), -0.34 + lift + 0.18 * fang, FZ + 0.28 + reach + 0.2 * fang]); // fang out: hug the snack
      out.push([M.hex, seg(B, K, 0.055), c1, { spec: 0.8 }]);
      out.push([M.ico0, ball(K, 0.065), J, { spec: L.joints ? 0.8 : 1 }]);
      out.push([M.hex, seg(K, T, 0.05), c1, { spec: 0.8 }]);
      out.push([M.ico1, ball(T, 0.09), c2, { spec: 0.7 }]); // the bulb
    }
  }
  const CHEL = { x: 0.12, y: -0.17, z: FZ - 0.05, tx: 0.085, ty: -0.5, tz: FZ + 0.03, r: 0.1 };

  // stocky legs: segment radii (upper, middle, lower), joint ball radii (knee, ankle, foot), and a thickness per leg
  // pair from front to back; the front pair is the beefiest, like a jumping spider's
  const LEG_R = [0.12, 0.1, 0.075], LEG_J = [0.13, 0.11, 0.1], LEG_TH = [1.2, 1, 0.95, 1];

  // hair: little robot bristles on the legs (the outfit's hair style and colour). Each tuft is one small mesh of
  // cones, so a hairy spider costs a few draws per leg. Mesh space: x across the leg, y out of its top (away from the
  // spider's back), z along it toward the foot; bristles lean a little toward the foot, like a real spider's.
  //   tufts: a little tuft on every knee and ankle
  //   fuzzy: tufts plus fuzz along the upper and middle leg; the big front legs get a fringe hanging underneath,
  //          like a jumping spider's
  //   spiky: one long pair of punk spikes on every knee and a shorter pair on every ankle
  const hairMeshes = g => g.M.tuft ? g.M : Object.assign(g.M, (() => {
    const cone = YS.meshData.coneTris(6), gl = g.gl;
    // bristles: [base, direction, length, radius]; cones carry their own normals (g.mesh's "away from the centre"
    // guess only works for a shape around the origin)
    const mk = bristles => {
      const d = [];
      for (const [b, dir, Lb, rb] of bristles) {
        const Y = norm(dir), X = norm(cross(Math.abs(Y[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1], Y)), Z = cross(X, Y);
        const P = v => add(b, add(add(mul(X, v[0] * rb), mul(Y, (v[1] + 0.5) * Lb)), mul(Z, v[2] * rb)));
        for (const tri of cone) {
          const [a, bb, c] = tri; let n = norm(cross(sub(bb, a), sub(c, a)));
          if (dot(n, add(add(a, bb), c)) < 0) n = mul(n, -1);
          const N = norm(add(add(mul(X, n[0] / rb), mul(Y, n[1] / Lb)), mul(Z, n[2] / rb)));
          for (const v of tri) d.push(...P(v), ...N);
        }
      }
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW);
      return { buf, n: d.length / 6 };
    };
    const fan = (zs, phis, Lb, rb, lean) => zs.flatMap(z => phis.map(f => [[0, 0, z], [Math.sin(f), Math.cos(f), lean], Lb, rb]));
    return {
      tuft: mk(fan([0], [-0.75, 0, 0.75], 1, 0.12, 0.4)),
      fuzz: mk(fan([-0.45, 0, 0.45], [-0.5, 0.5], 0.75, 0.11, 0.55).map((b, i) => (b[0][2] += (i % 2) * 0.2, b))),
      spike: mk(fan([0], [-0.35, 0.35], 1, 0.2, 0.15)),
    };
  })());
  function hair(out, g, L, Lg, R, f, l, t, th, clad) { // clad: how much of the leg is under clothes (YS.clothes.wearLeg)
    const st = L.hair.style; if (st === 'none') return;
    const M = hairMeshes(g), c = colour(L.hair.col, l / 8 + 0.2, YS.palette.dark, t), sp = { spec: 0.35 };
    const h = R[Lg.hip], k = R[Lg.knee], a = R[Lg.ankle], ft = R[Lg.foot];
    // a tuft at point p on a leg running along A, rooted `r` out from the leg's middle, `s` big, upside down if `down`
    const put = (mesh, p, A, r, s, down) => {
      A = len(A) > 1e-5 ? norm(A) : f.z;
      let U = sub(f.y, mul(A, dot(f.y, A))); U = len(U) > 0.05 ? norm(U) : norm(sub(f.z, mul(A, dot(f.z, A))));
      if (down) U = mul(U, -1);
      const X = cross(U, A);
      out.push([mesh, model(mul(X, s), mul(U, s), mul(A, s), add(p, mul(U, r))), c, sp]);
    };
    const A1 = sub(k, h), A2 = sub(a, k), A3 = sub(ft, a), Ak = add(norm(A1), norm(A2)), Aa = add(norm(A2), norm(A3));
    if (st === 'spiky') {
      if (clad < 2) put(M.spike, k, Ak, LEG_J[0] * th * 0.6, 0.3 * th);
      put(M.spike, a, Aa, LEG_J[1] * th * 0.6, 0.2 * th);
      return;
    }
    if (clad < 2) put(M.tuft, k, Ak, LEG_J[0] * th * 0.6, 0.17 * th);
    put(M.tuft, a, Aa, LEG_J[1] * th * 0.6, 0.15 * th);
    if (st === 'fuzzy') {
      if (clad < 1) put(M.fuzz, lerp(h, k, 0.5), A1, LEG_R[0] * th * 0.8, 0.16 * th);
      if (clad < 2) put(M.fuzz, lerp(k, a, 0.5), A2, LEG_R[1] * th * 0.8, 0.14 * th);
      if (clad < 2 && Lg.k === 0) put(M.fuzz, lerp(k, a, 0.5), A2, LEG_R[1] * th * 0.8, 0.17 * th, true);
    }
  }

  // what the shirt or pants (k) are made of, for YS.clothes: a phase of its own for each leg's rainbow
  const cloth = (L, k, t, phase = 0) => { const c = L[k]; return c && c.style !== 'none' ? { style: c.style, pat: c.pat, c1: colour(c.col, phase, YS.palette.white, t), c2: colour(c.col2, phase + 0.5, YS.palette.white, t) } : null; };

  // the two body parts: the boxy carapace (body colour, dark face, a plate-coloured band round its lower edge) and the
  // oval abdomen (body colour, with a plate-coloured saddle on top, a band across its front (the outfit's band colour,
  // white by default) and spots: in the
  // outfit's spots colour, or by default standing out from the saddle, dark on a light saddle and white on a dark one)
  function body(out, g, f, L, t, metal, accent, bodySp, fa = f) { // fa: the abdomen's own frame (the golf wad curls it under)
    const P = YS.palette, M = YS.spiderMeshes(g), S = YS.spiderShape;
    // each item gets its own matrix: a scaled spider's items are shrunk in place afterwards
    const id = () => inFrame(f, [1, 1, 1], [0, 0, 0]), ab = () => inFrame(fa, S.ABDO.s, S.ABDO.c);
    out.push([M.cara, id(), metal, { spec: bodySp }]);
    out.push([M.caraFace, id(), P.dark, { spec: 0.8 }]);
    out.push([M.caraBand, id(), accent, { spec: 0.6 }]);
    const lum = 0.3 * accent[0] + 0.59 * accent[1] + 0.11 * accent[2];
    out.push([M.abBase, ab(), metal, { spec: bodySp }], [M.abSaddle, ab(), accent, { spec: 0.5 }]);
    out.push([M.abSpots, ab(), L.spots ? colour(L.spots, 0.35, P.dark, t) : lum > 0.42 ? P.dark : P.white, { spec: 0.3 }], [M.abBand, ab(), L.band ? colour(L.band, 0.45, P.white, t) : P.white, { spec: L.band ? 0.5 : 0.2 }]);
    YS.clothes.wearBody(out, g, f, fa, cloth(L, 'shirt', t), cloth(L, 'pants', t));
  }

  // the golf ball spider (opts.ball, for a YS.Spider built as 'ball'): the whole spider, outfit and all, wadded up small
  // (YS.spiderShape.wad: carapace tipped forward, abdomen curled under it); its legs, from the curled pose, hug the wad
  function wadBody(out, g, spider, f, L, t, metal, accent, bodySp, eyeC, eyeE, squint) {
    const M = g.M, { cara, ab } = YS.spiderShape.wad(f), from = out.length;
    body(out, g, cara, L, t, metal, accent, bodySp, ab);
    face(out, M, cara, L, t, eyeC, eyeE, squint);
    chels(out, M, cara, L, t, accent, 0);
    palps(out, M, cara, L, t, metal, accent, spider, 0);
    hat(out, M, cara, L, t);
    for (let i = from; i < out.length; i++) shrink(out[i][1], f.o, YS.spiderShape.BALL.k);
  }
  // shrink a draw matrix in place by sc about the point o
  function shrink(m, o, sc) {
    for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10]) m[k] *= sc;
    for (let a = 0; a < 3; a++) m[12 + a] = o[a] + (m[12 + a] - o[a]) * sc;
  }

  // ---- the dressed spider: drop-in replacement for the engine's YS.spiderParts ----
  // opts as before (metal, accent, eye, eyeGlow, squint, fang) plus look: an outfit to draw instead of the saved one,
  // and ball: draw it curled into the golf ball (for a YS.Spider built as 'ball').
  // A game's mood eye colours win over the outfit; passing the plain default eye colour means "no mood".
  YS.spiderParts = (g, spider, R, opts = {}) => {
    // a scaled spider (YS.Spider scale option) is drawn at full size around its own centre, then shrunk to fit
    const sc = spider.scale || 1, o = sc !== 1 ? spider.frameOf(R).o : null;
    if (o) { R = R.slice(); for (const i of spider.idx) R[i] = add(o, mul(sub(R[i], o), 1 / sc)); }
    const out = dressed(g, spider, R, opts);
    if (o) for (const it of out) shrink(it[1], o, sc);
    return out;
  };
  function dressed(g, spider, R, opts) {
    const P = YS.palette, L = opts.look || look.current, f = spider.frameOf(R), M = g.M, out = [], t = now();
    const metal = opts.metal || colour(L.body, 0, P.metal, t), accent = opts.accent || colour(L.plate, 0.5, P.orange, t);
    const eyeC = opts.eye && opts.eye !== P.eye ? opts.eye : colour(L.eyes, 0.25, P.eye, t);
    const eyeE = opts.eyeGlow ?? (0.25 + 0.75 * spider.st.tone), bodySp = L.body ? 0.7 : 1;
    if (opts.ball) wadBody(out, g, spider, f, L, t, metal, accent, bodySp, eyeC, eyeE, opts.squint || 0);
    else {
      body(out, g, f, L, t, metal, accent, bodySp);
      face(out, M, f, L, t, eyeC, eyeE, opts.squint || 0);
      chels(out, M, f, L, t, accent, opts.fang || 0);
      palps(out, M, f, L, t, metal, accent, spider, opts.fang || 0);
      hat(out, M, f, L, t);
    }
    spider.legs.forEach((Lg, l) => {
      const h = R[Lg.hip], k = R[Lg.knee], a = R[Lg.ankle], ft = R[Lg.foot], lc = L.legs[l], th = LEG_TH[Lg.k];
      const up = lc ? colour(lc, l / 8, metal, t) : metal, mid = lc ? shade(colour(lc, l / 8 + 0.04, accent, t), 0.8) : accent;
      const J = colour(L.joints, l / 8 + 0.6, P.joint, t), Jsp = { spec: L.joints ? 0.8 : 1 };
      out.push([M.ico0, ball(h, .16), J, Jsp]);
      out.push([M.hex, seg(h, k, LEG_R[0] * th), up, { spec: lc ? 0.7 : 1 }]);
      out.push([M.ico0, ball(k, LEG_J[0] * th), J, Jsp]);
      out.push([M.hex, seg(k, a, LEG_R[1] * th), mid, { spec: 0.6 }]);
      out.push([M.ico0, ball(a, LEG_J[1] * th), J, Jsp]);
      const clad = YS.clothes.wearLeg(out, g, cloth(L, Lg.k < 2 ? 'shirt' : 'pants', t, l / 8), h, k, a, [LEG_R[0] * th, LEG_R[1] * th], mul(f.x, Lg.side));
      hair(out, g, L, Lg, R, f, l, t, th, clad);
      if (!sock(out, M, L, a, ft, l, t, th)) out.push([M.hex, seg(a, ft, LEG_R[2] * th), P.dark, { spec: 0.8 }]);
      if (!shoe(out, M, L, h, a, ft, l, t, f.z, th)) out.push([M.ico0, ball(ft, LEG_J[2] * th), L.socks.style !== 'none' ? colour(L.socks.col, l / 8, P.white, t) : P.dark, { spec: 0.8 }]);
    });
    return out;
  }

  // ---- webs in the outfit's colour (rainbow = concentric bands drifting outward) ----
  // the outfit's web colour at `phase` (0..1 across a web, or along a thread): null for the factory web.
  // Rainbow and cotton candy drift with time and glow a little brighter. Used by YS.Web below and by any game that
  // spins its own silk (the fly hunt's strands and safety line). `v` is another web colour to use (another player's).
  look.webColour = (phase = 0, t = now(), v = look.current.web) => {
    if (!v) return null;
    const fancy = v === 'rainbow' || v === 'candy';
    return { c: v === 'rainbow' ? hsv(phase * 0.85 - t * 0.12, 0.85, 1) : v === 'candy' ? candy(phase - t * 0.12) : hex(v), e: fancy ? 0.5 : null, fancy };
  };
  const baseWeb = YS.Web;
  YS.Web = function (w, o) {
    const web = baseWeb(w, o), plain = web.parts, NS = web.NS, NR = web.NR, radial = NR * NS;
    web.parts = (g, Rp, col, glow = 0.35) => {
      const v = look.current.web; if (!v || col) return plain(g, Rp, col, glow);
      const t = now(), out = [];
      web.threads.forEach((th, i) => {
        const ring = i < radial ? Math.floor(i / NS) + 0.5 : Math.floor((i - radial) / NS) + 1;
        const wc = look.webColour(ring / NR, t);
        out.push([g.M.hex, seg(Rp[th.a], Rp[th.b], 0.024), wc.c, { e: wc.e ?? glow }]);
      });
      for (const i of web.idx) out.push([g.M.ico0, ball(Rp[i], 0.045), YS.palette.white, { e: 0.5 }]);
      return out;
    };
    return web;
  };
})(globalThis.YS = globalThis.YS || {});
