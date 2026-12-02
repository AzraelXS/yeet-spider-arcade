// YS engine · look: the spider's outfit, shared by every minigame.
// The outfit is one small plain object (YS.look.current). It is saved in localStorage and carried between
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
  };
  const FACE = ['googly', 'shades', 'stache', 'bowtie'];
  const SWATCHES = ['#ff4f4f', '#ff8a1f', '#ffd23f', '#5ee36a', '#3fe0c8', '#4aa8ff', '#7b5cff', '#ff4fa3', '#ffffff', '#8a94a3', '#2a2d33', '#8b5a2b', 'rainbow', 'candy'];
  const FINISHES = ['', 'metal', 'chrome', 'pearl'];
  const NAMES = { '#ff4f4f': 'Red', '#ff8a1f': 'Orange', '#ffd23f': 'Yellow', '#5ee36a': 'Green', '#3fe0c8': 'Aqua', '#4aa8ff': 'Blue', '#7b5cff': 'Purple', '#ff4fa3': 'Pink', '#ffffff': 'White', '#8a94a3': 'Silver', '#2a2d33': 'Black', '#8b5a2b': 'Brown', rainbow: 'Rainbow', candy: 'Cotton candy' };
  const fresh = () => ({
    v: 1, t: 0, name: '', body: null, plate: null, chels: null, palps: { col: null, col2: null }, legs: [null, null, null, null, null, null, null, null], eyes: null,
    socks: { style: 'none', col: '#ffffff', col2: '#ff4fa3' }, shoes: { style: 'none', col: '#ff4f4f' },
    hat: { style: 'none', col: '#7b5cff' }, face: { googly: false, shades: false, stache: false, bowtie: false, col: '#2a2d33' },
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
    for (const k of ['body', 'plate', 'chels', 'eyes']) L[k] = pickCol(x[k], null);
    L.web = plainCol(pickCol(x.web, null));
    if (x.palps && typeof x.palps === 'object') { L.palps.col = pickCol(x.palps.col, null); L.palps.col2 = pickCol(x.palps.col2, null); }
    if (Array.isArray(x.legs)) for (let i = 0; i < 8; i++) L.legs[i] = pickCol(x.legs[i], null);
    for (const k of ['socks', 'shoes', 'hat']) {
      const s = x[k]; if (!s || typeof s !== 'object') continue;
      if (STYLES[k].includes(s.style)) L[k].style = s.style;
      L[k].col = pickCol(s.col, L[k].col) || L[k].col;
      if (k === 'socks') L[k].col2 = pickCol(s.col2, L[k].col2) || L[k].col2;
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
    return L;
  }

  // ---- state: hash > storage > defaults ----
  const listeners = [];
  const look = { STYLES, FACE, SWATCHES, FINISHES, NAMES, KEY, fresh, clean, colour, hsv, parse, join, randomize, current: fresh() };
  function fromHash() {
    const m = /[#&]look=([^&]+)/.exec(location.hash || ''); if (!m) return null;
    try { return clean(JSON.parse(decodeURIComponent(m[1]))); } catch (e) { return null; }
  }
  function fromStore() { try { const s = localStorage.getItem(KEY); return s ? clean(JSON.parse(s)) : null; } catch (e) { return null; } }
  look.save = () => { try { localStorage.setItem(KEY, JSON.stringify(look.current)); } catch (e) { /* storage blocked: the hash still carries it */ } };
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

  const HZ = 0.8, HY = 0.25, HS = 1.55; // top of the head, where hats sit, and how oversized they are (bigger = sillier)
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
    // the four glowing eyes (googly eyes replace the top pair)
    [[-0.1, 0.12], [0.1, 0.12], [-0.17, 0.0], [0.17, 0.0]].forEach(([x, y], i) => {
      if (F.googly && i < 2) return;
      const r = i < 2 ? 0.065 : 0.045;
      out.push([M.ico0, inFrame(f, [r, r * (1 - 0.7 * squint), 0.04], [x, 0.06 + y, 1.06]), eyeC, { e: eyeE }]);
    });
    sideEyes(out, M, f, eyeC, eyeE, squint);
    if (F.googly) {
      // pupils fall toward the ground, so they roll around when the spider tumbles
      let dx = -f.x[1], dy = -f.y[1]; const l = Math.hypot(dx, dy);
      if (l > 0.08) { dx /= l; dy /= l; } else { dx = 0; dy = 0; }
      const wob = Math.sin(t * 11) * 0.006;
      for (const s of [-1, 1]) {
        const x = s * 0.1, y = 0.17; // tops level with the top of the head
        out.push([M.ico1, inFrame(f, [0.095, 0.095, 0.04], [x, y, 1.07]), W, { spec: 0.6 }]);
        out.push([M.ico1, inFrame(f, [0.05, 0.05, 0.03], [x + dx * 0.04 + wob, y + dy * 0.04, 1.1]), D, { spec: 1 }]);
      }
    }
    if (F.shades) {
      for (const s of [-1, 1]) out.push([M.box, inFrame(f, [0.15, 0.09, 0.025], [s * 0.1, 0.14, 1.13]), [0.04, 0.04, 0.06], { spec: 1.4 }]);
      out.push([M.box, inFrame(f, [0.36, 0.025, 0.025], [0, 0.18, 1.13]), c, { spec: 0.8 }]);
    }
    if (F.stache) for (const s of [-1, 1]) {
      out.push([M.ico1, inFrame(f, [0.1, 0.035, 0.035], [s * 0.075, -0.05, 1.07]), c, { spec: 0.2 }]);
      out.push([M.ico1, inFrame(f, [0.04, 0.03, 0.03], [s * 0.16, -0.025, 1.06]), c, { spec: 0.2 }]);
    }
    if (F.bowtie) {
      // tucked just behind the chelicerae, which hang in front of it
      for (const s of [-1, 1]) out.push([M.ico1, inFrame(f, [0.08, 0.06, 0.03], [s * 0.075, -0.13, 0.93]), c, { spec: 0.5 }]);
      out.push([M.ico1, inFrame(f, [0.035, 0.035, 0.035], [0, -0.13, 0.95]), shade(c, 0.7), { spec: 0.5 }]);
    }
  }

  // the rest of a jumping spider's eight: a small eye on each side of the head, and two on the back corners of the head
  // looking out and backwards. They glow and squint with the front four.
  const SIDE_EYE = { x: 0.185, y: 0.1, z: 0.93, r: 0.04 }, BACK_EYE = { x: 0.17, y: 0.2, z: 0.73, r: 0.05 };
  function sideEyes(out, M, f, eyeC, eyeE, squint) {
    const sq = 1 - 0.7 * squint, E = SIDE_EYE, B = BACK_EYE;
    for (const s of [-1, 1]) {
      out.push([M.ico0, inFrame(f, [0.03, E.r * sq, E.r], [s * E.x, E.y, E.z]), eyeC, { e: eyeE }]);
      // tipped out and back so they peek over the shoulders
      const X = norm(add(mul(f.x, 0.8), mul(f.y, s * 0.6))), Y = norm(add(mul(f.y, 0.8), mul(f.x, -s * 0.6)));
      const o = add(f.o, add(add(mul(f.x, s * B.x), mul(f.y, B.y)), mul(f.z, B.z)));
      out.push([M.ico0, model(mul(X, B.r), mul(Y, B.r * 0.55 * sq + 0.01), mul(f.z, B.r * 0.9), o), eyeC, { e: eyeE }]);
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

  // chelicerae ("chels"): two ice-cream cones hanging under the eyes, scoop on top, fang tip pointing down and
  // a little inward. They default to the stripe colour and swing apart while the spider is eating (opts.fang 0..1).
  function chels(out, M, f, L, t, accent, fang) {
    const c = colour(L.chels, 0.6, accent, t), hi = keep(c, c.map(v => Math.min(1, v * 1.2 + 0.08))), sp = { spec: 0.7 };
    const at = o => add(f.o, add(add(mul(f.x, o[0]), mul(f.y, o[1])), mul(f.z, o[2])));
    for (const s of [-1, 1]) {
      const B = at([s * CHEL.x, CHEL.y, CHEL.z]), T = at([s * (CHEL.tx + 0.07 * fang), CHEL.ty, CHEL.tz + 0.05 * fang]);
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
    const st = spider.st, c1 = colour(L.palps.col, 0.7, metal, t), c2 = colour(L.palps.col2, 0.9, accent, t), J = YS.palette.joint;
    const at = o => add(f.o, add(add(mul(f.x, o[0]), mul(f.y, o[1])), mul(f.z, o[2])));
    const walking = st.walk && st.tone > 0.7 && st.air === 0, flail = spider.held() || st.pose === 'flail' || st.air > 0.15;
    const droop = 1 - Math.min(1, st.tone / 0.7);
    for (const s of [-1, 1]) {
      const ph = s > 0 ? 0 : 1.9;
      let lift = 0.025 * Math.sin(t * 2.6 + ph) + 0.015 * Math.sin(t * 6.1 + ph * 2), reach = 0.02 * Math.sin(t * 1.7 + ph);
      if (walking) { const u = t * Math.PI * 2 * st.gaitFreq + (s > 0 ? 0 : Math.PI); reach += 0.07 * Math.sin(u); lift += 0.05 * Math.max(0, Math.cos(u)); }
      if (flail) { lift += 0.09 * Math.sin(t * 19 + ph * 1.7); reach += 0.05 * Math.sin(t * 13 + ph); }
      lift -= 0.12 * droop; reach -= 0.05 * droop;
      const B = at([s * 0.165, -0.07, 0.99]);
      const K = at([s * (0.27 - 0.03 * fang), 0.05 + lift * 0.6 + 0.07 * fang, 1.17 + reach * 0.5 + 0.06 * fang]);
      const T = at([s * (0.24 - 0.13 * fang), -0.18 + lift + 0.17 * fang, 1.3 + reach + 0.15 * fang]); // fang out: hug the snack
      out.push([M.hex, seg(B, K, 0.04), c1, { spec: 0.8 }]);
      out.push([M.ico0, ball(K, 0.05), J, { spec: 1 }]);
      out.push([M.hex, seg(K, T, 0.035), c1, { spec: 0.8 }]);
      out.push([M.ico1, ball(T, 0.07), c2, { spec: 0.7 }]); // the bulb
    }
  }
  const CHEL = { x: 0.085, y: -0.05, z: 1.0, tx: 0.065, ty: -0.24, tz: 1.05, r: 0.065 };

  // stocky legs: segment radii (upper, middle, lower), joint ball radii (knee, ankle, foot), and a thickness per leg
  // pair from front to back; the front pair is the beefiest, like a jumping spider's
  const LEG_R = [0.12, 0.1, 0.075], LEG_J = [0.13, 0.11, 0.1], LEG_TH = [1.2, 1, 0.95, 1];

  // ---- the dressed spider: drop-in replacement for the engine's YS.spiderParts ----
  // opts as before (metal, accent, eye, eyeGlow, squint, fang) plus look: an outfit to draw instead of the saved one.
  // A game's mood eye colours win over the outfit; passing the plain default eye colour means "no mood".
  YS.spiderParts = (g, spider, R, opts = {}) => {
    // a scaled spider (YS.Spider scale option) is drawn at full size around its own centre, then shrunk to fit
    const sc = spider.scale || 1, o = sc !== 1 ? spider.frameOf(R).o : null;
    if (o) { R = R.slice(); for (const i of spider.idx) R[i] = add(o, mul(sub(R[i], o), 1 / sc)); }
    const out = dressed(g, spider, R, opts);
    if (o) for (const it of out) {
      const m = it[1]; for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10]) m[k] *= sc;
      for (let a = 0; a < 3; a++) m[12 + a] = o[a] + (m[12 + a] - o[a]) * sc;
    }
    return out;
  };
  function dressed(g, spider, R, opts) {
    const P = YS.palette, L = opts.look || look.current, f = spider.frameOf(R), M = g.M, out = [], t = now();
    const metal = opts.metal || colour(L.body, 0, P.metal, t), accent = opts.accent || colour(L.plate, 0.5, P.orange, t);
    const eyeC = opts.eye && opts.eye !== P.eye ? opts.eye : colour(L.eyes, 0.25, P.eye, t);
    const eyeE = opts.eyeGlow ?? (0.25 + 0.75 * spider.st.tone), bodySp = L.body ? 0.7 : 1;
    out.push([M.ico1, inFrame(f, [0.62, 0.3, 0.74], [0, 0.02, 0.05]), metal, { spec: bodySp }]);   // thorax
    out.push([M.oct, inFrame(f, [0.5, 0.1, 0.62], [0, 0.29, 0.05]), accent, { spec: 0.6 }]);  // armour plate
    out.push([M.oct, inFrame(f, [0.34, 0.06, 0.44], [0, 0.36, 0.03]), accent, { spec: 0.6 }]); // its raised middle, so it reads as domed
    out.push([M.ico1, inFrame(f, [0.52, 0.42, 0.66], [0, 0.16, -1.02]), metal, { spec: bodySp }]); // abdomen
    out.push([M.box, inFrame(f, [0.62, 0.1, 0.22], [0, 0.5, -1.0]), accent, { spec: 0.5 }]);  // stripe
    out.push([M.box, inFrame(f, [0.4, 0.07, 0.22], [0, 0.57, -1.0]), accent, { spec: 0.5 }]);   // stripe's raised middle: covers the abdomen's crown and reads as a curve
    out.push([M.box, inFrame(f, [0.36, 0.32, 0.34], [0, 0.1, 0.88]), P.dark, { spec: 0.8 }]); // head: tall enough to hold its eyes
    face(out, M, f, L, t, eyeC, eyeE, opts.squint || 0);
    chels(out, M, f, L, t, accent, opts.fang || 0);
    palps(out, M, f, L, t, metal, accent, spider, opts.fang || 0);
    hat(out, M, f, L, t);
    spider.legs.forEach((Lg, l) => {
      const h = R[Lg.hip], k = R[Lg.knee], a = R[Lg.ankle], ft = R[Lg.foot], lc = L.legs[l], th = LEG_TH[Lg.k];
      const up = lc ? colour(lc, l / 8, metal, t) : metal, mid = lc ? shade(colour(lc, l / 8 + 0.04, accent, t), 0.8) : accent;
      out.push([M.ico0, ball(h, .16), P.joint, { spec: 1 }]);
      out.push([M.hex, seg(h, k, LEG_R[0] * th), up, { spec: lc ? 0.7 : 1 }]);
      out.push([M.ico0, ball(k, LEG_J[0] * th), P.joint, { spec: 1 }]);
      out.push([M.hex, seg(k, a, LEG_R[1] * th), mid, { spec: 0.6 }]);
      out.push([M.ico0, ball(a, LEG_J[1] * th), P.joint, { spec: 1 }]);
      if (!sock(out, M, L, a, ft, l, t, th)) out.push([M.hex, seg(a, ft, LEG_R[2] * th), P.dark, { spec: 0.8 }]);
      if (!shoe(out, M, L, h, a, ft, l, t, f.z, th)) out.push([M.ico0, ball(ft, LEG_J[2] * th), L.socks.style !== 'none' ? colour(L.socks.col, l / 8, P.white, t) : P.dark, { spec: 0.8 }]);
    });
    return out;
  }

  // ---- webs in the outfit's colour (rainbow = concentric bands drifting outward) ----
  const baseWeb = YS.Web;
  YS.Web = function (w, o) {
    const web = baseWeb(w, o), plain = web.parts, NS = web.NS, NR = web.NR, radial = NR * NS;
    web.parts = (g, Rp, col, glow = 0.35) => {
      const v = look.current.web; if (!v || col) return plain(g, Rp, col, glow);
      const t = now(), out = [];
      web.threads.forEach((th, i) => {
        const ring = i < radial ? Math.floor(i / NS) + 0.5 : Math.floor((i - radial) / NS) + 1;
        const c = v === 'rainbow' ? hsv(ring / NR * 0.85 - t * 0.12, 0.85, 1) : v === 'candy' ? candy(ring / NR - t * 0.12) : hex(v);
        out.push([g.M.hex, seg(Rp[th.a], Rp[th.b], 0.024), c, { e: v === 'rainbow' || v === 'candy' ? 0.5 : glow }]);
      });
      for (const i of web.idx) out.push([g.M.ico0, ball(Rp[i], 0.045), YS.palette.white, { e: 0.5 }]);
      return out;
    };
    return web;
  };
})(globalThis.YS = globalThis.YS || {});
