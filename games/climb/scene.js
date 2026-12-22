// climb · scene: drawing the kitchen and the spiders in it, shared by the Fly hunt (game.js) and the brains page's
// clips (games/brains). Only drawing: nothing here moves anything.
//   const S = YS.ClimbScene(g, sdf)      g: YS.Gfx, sdf: the match's (sdf.js)
//   S.shape(solid) -> draw items         S.scenery: the still kitchen, made once
//   S.silk(a, b, r, glow, web)  S.lineOf(climber, web)  S.disc(p, n, r, colour, alpha, e)
//   S.sun(focus, movers, opt)   the shadows: call before g.begin each frame (focus: where the sharp ones go);
//                              false: the player picked simple shadows (picture.js), so draw S.shadows too
//   S.shadows(climber)          simple shadows under a spider, see-through, for when S.sun says false (no shadow maps)
//   S.lit(parts, climber)       S.drawSpider(parts, alpha)   S.spiderOf(climber, {look, squint, eat})
//   S.strands(), S.fan(fan)     the match's web strands and the fan's moving parts
//   S.cooker(cooker, t), S.hobGlow(cooker)   the hob's rings (glowing while on), its switch, and crisped flies' smoke
//   S.steam(match.t)            a poof of steam off the coffee now and then (see-through: draw in g.blended)
//   S.splash(match.splashes)    coffee drops flying up out of the mug where a spider fell in
(function (YS) {
  YS.ClimbScene = function (g, sdf) {
    const { add, sub, mul, dot, cross, len, norm, lerp, clamp, seg, ball, boxM, model } = YS.math, P = YS.palette;
    const T = YS.CLIMB, KIT = YS.KITCHEN, L = T.L;
    const S = {};
    const cups = {}, cupMesh = s => { const k = (s.r - s.t) / s.r, f = s.f / s.h, key = k.toFixed(3) + ' ' + f.toFixed(3); return cups[key] || (cups[key] = g.mesh(YS.meshData.cupTris(k, f))); };
    S.shape = s => s.type === 'cup' ? [[cupMesh(s), model([s.r, 0, 0], [0, s.h, 0], [0, 0, s.r], add(s.c, [0, s.h / 2, 0])), s.col, { spec: 0.4, ...s.o }]]
      : s.type === 'box' ? [[g.M.box, boxM(s), s.col, { spec: 0.2, ...s.o }]]
      : s.type === 'rbox' ? [[g.M.box, model(mul([Math.cos(s.a), 0, -Math.sin(s.a)], 2 * s.h[0]), [0, 2 * s.h[1], 0], mul([Math.sin(s.a), 0, Math.cos(s.a)], 2 * s.h[2]), s.c), s.col, { spec: 0.2, ...s.o }]]
      : s.type === 'cyl' ? [[g.M.ring, model([s.r, 0, 0], [0, s.h, 0], [0, 0, s.r], add(s.c, [0, s.h / 2, 0])), s.col, { spec: 0.4, ...s.o }]]
        : s.type === 'cap' ? [[g.M.ring, seg(s.a, s.b, s.r), s.col, { spec: 0.4, ...s.o }], ...[s.a, s.b].map(p => [g.M.ico1, ball(p, s.r), s.col, { spec: 0.4, ...s.o }])]
          : [[g.M.ico1, ball(s.c, s.r), s.col, { spec: 0.4, ...s.o }]];
    // the kitchen as drawn once at the start: everything but the lamp and the hob's rings (they light up) and what
    // fan.js and cooker.js add (they move)
    S.scenery = [...KIT.solids.filter(s => !(s.o && (s.o.lamp || s.o.burner))), ...KIT.decor].flatMap(S.shape);
    // what of the kitchen casts shadows: everything still, the walls and ceiling too, but with a hole where the window's
    // glass is, so the sun only comes in through it (and its glazing bars throw a cross on the patch of sunlight)
    const W = KIT.window, holed = s => {
      const a = s.min, b = s.max;
      if (b[2] < W.min[2] || a[2] > W.max[2] || b[0] < W.min[0] || a[0] > W.max[0] || b[1] < W.min[1] || a[1] > W.max[1]) return [s];
      const part = (x0, y0, x1, y1) => ({ ...s, min: [x0, y0, a[2]], max: [x1, y1, b[2]] });
      return [part(a[0], a[1], W.min[0], b[1]), part(W.max[0], a[1], b[0], b[1]), part(W.min[0], a[1], W.max[0], W.min[1]), part(W.min[0], W.max[1], W.max[0], b[1])];
    };
    const still = [...KIT.solids.filter(s => !(s.o && (s.o.lamp || s.o.burner))).flatMap(s => s.o && s.o.e >= 0.25 && s.type === 'box' ? holed(s) : [s]), ...KIT.decor].flatMap(S.shape);
    S.fanItems = fan => fan.shapes().flatMap(S.shape);
    S.fan = fan => g.drawAll(S.fanItems(fan));
    // the hob, and each fly it has burnt to a crisp: black all over, tumbling down and shrinking away (its smoke is
    // in hobGlow, which is drawn see-through)
    const CRISP = { body: [0.07, 0.06, 0.05], bodyO: { spec: 0.3 }, wing: [0.2, 0.2, 0.2], eye: [0.12, 0.1, 0.1], eyeGlow: 0 };
    S.cooker = (ck, t) => g.drawAll(S.cookerItems(ck, t));
    S.cookerItems = (ck, t) => {
      const out = ck.shapes(t).flatMap(S.shape);
      for (const f of ck.puffs) {
        const k = f.t / 0.9; if (k >= 1) continue;
        const a = f.t * 9 + f.seed, c = Math.cos(a), sn = Math.sin(a), up = norm(add(mul(f.up, c), mul(f.fwd, sn))), z = norm(sub(f.fwd, mul(up, dot(f.fwd, up))));
        const o = sub(f.p, [0, 12 * f.t * f.t, 0]);
        out.push(...YS.flyParts(g, { o, x: cross(up, z), y: up, z }, YS.FLIES.SCALE * (1 - k), { ...CRISP, flap: 0.05 }));
      }
      return out;
    };
    // a spider in the coffee: a crown of brown drops jumps up out of the mug and falls back in
    const COFFEE = [0.3, 0.17, 0.09];
    S.splash = list => {
      for (const f of list || []) for (let i = 0; i < 9; i++) {
        const a = f.seed + i * 0.7, out = 1.2 + (i % 3) * 0.9, up = 26 + (i % 4) * 7, tt = f.t;
        const y = up * tt - 160 * tt * tt; if (y < -0.5) continue;
        g.draw(g.M.ico1, ball(add(f.p, [Math.cos(a) * out * tt * 3, y, Math.sin(a) * out * tt * 3]), 0.35 + 0.12 * (i % 3)), COFFEE, { spec: 0.9 });
      }
    };
    // see-through: a soft glow over each lit ring, and grey smoke balls puffing up where a fly was crisped
    S.hobGlow = ck => {
      for (const r of ck.glows()) S.disc(r.p, [0, 1, 0], r.r, [1, 0.45, 0.12], 0.22);
      for (const f of ck.puffs) {
        const k = f.t / YS.COOKER.PUFF; if (k >= 1) continue;
        for (let i = 0; i < 6; i++) {
          const a = f.seed + i * 1.05, spread = (i ? 1 : 0) * (0.8 + 3.5 * Math.sqrt(k));
          const p = add(f.p, [Math.cos(a) * spread, 1 + 12 * k + (i % 2) * 1.2, Math.sin(a) * spread]);
          g.draw(g.M.ico1, ball(p, 1 + 3 * Math.sqrt(k)), i ? [0.72, 0.72, 0.75] : [0.4, 0.4, 0.42], { alpha: 0.7 * (1 - k) * (1 - k) });
        }
      }
    };

    // see-through: now and then the coffee lets out a poof of steam (the kiddo's idea). One every STEAM.every s or so
    // (each at its own moment), white balls leaving the coffee one after another, swelling, swaying and thinning out
    // as they rise. Only for show: it goes by the match's clock alone, so nothing in the hunt can feel it
    const STEAM = { every: 9, vary: 3.5, balls: 8, gap: 0.22, life: 3, rise: 13 };
    S.steam = t => {
      const n = Math.floor(t / STEAM.every), wild = k => { const v = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
      const t0 = t - n * STEAM.every - wild(0) * STEAM.vary, M = KIT.mug;
      for (let i = 0; i < STEAM.balls; i++) {
        const k = (t0 - i * STEAM.gap) / STEAM.life; if (k <= 0 || k >= 1) continue;
        const a = wild(1) * 6.28 + i * 2.4, out = 0.5 + 1.1 * wild(i + 2), sway = 1.4 * k * Math.sin(t * 1.6 + i * 0.5);
        const p = [M.c[0] + Math.cos(a) * out + sway, M.coffee + 0.3 + STEAM.rise * k, M.c[2] + Math.sin(a) * out + sway * 0.5];
        g.draw(g.M.ico1, ball(p, 0.7 + 1.7 * Math.sqrt(k)), [0.92, 0.94, 0.96], { alpha: 0.32 * Math.min(1, k * 6) * (1 - k), e: 0.35 });
      }
    };

    S.disc = (p, n, r, c, alpha, e = 1) => {
      const x = norm(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)), z = cross(x, n);
      g.draw(g.M.ring, model(mul(x, r), mul(n, 0.01 * L), mul(z, r), add(p, mul(n, 0.03 * L))), c, { alpha, e });
    };
    // the light (gfx.js shadow maps). The sun (g.light, from KIT.sun: make the Gfx with it) through the window: a wide
    // map over the whole room, and a fine one 30 cm across round the focus (the spider the camera follows) for crisp
    // legs that shade the spider's own body. Where it doesn't reach, a little of it still does: light from the sky.
    // The lamp, while it's on: a warm spotlight down from the bulb, with shadows of its own.
    // movers: the draw items that move this frame (spiders, flies, the fan, the cooker's bits). fan: fan.js's (the
    // lamp's switch). opt.fine/opt.wide/opt.lamp: map sizes (texels)
    const boxes = KIT.solids.filter(s => s.type === 'box'); // the room's box, walls and all (the window's wall must cast)
    const ROOM = g.lightBox([0, 1, 2].map(k => Math.min(...boxes.map(s => s.min[k]))), [0, 1, 2].map(k => Math.max(...boxes.map(s => s.max[k]))), 2);
    const LAMP = { p: KIT.bulb, c: [1.15, 0.86, 0.55], reach: 95, cone: [0.95, 1.12], map: null };
    g.fill = 0.55;
    // spiders sit on what they stand on: their bodies (each capsule's two ends, as balls) shut out the sky's light
    // near them. climbers: every spider in the room
    S.occlude = climbers => { g.occluders = YS.picture.shadows === 'simple' ? [] : climbers.flatMap(c => c.shapes().flatMap(s => [[...s.a, s.r], [...s.b, s.r]])); };
    // ...and every nook of the room shades itself too (gfx.js g.ssao): what the camera sees, as distances, each frame
    g.ssao.k = 0.75; g.ssao.r = [0, 5, 5]; // a nook 5 cm deep, near or far
    S.view = (cam, movers) => g.viewDepth(S.scenery.concat(movers), cam);
    S.sun = (focus, movers, fan, opt = {}) => {
      const sun = g.sun;
      g.lamp = fan.light ? LAMP : null;
      if (g.noMaps()) { LAMP.map = null; return false; }
      if (!sun.tried) { sun.tried = true; sun.wide = g.shadowMap(opt.wide || 2048); sun.fine = g.shadowMap(opt.fine || 2048); sun.lamp = g.shadowMap(opt.lamp || 2048); }
      LAMP.map = sun.lamp;
      const all = still.concat(movers);
      if (sun.wide) sun.wide.render(all, ROOM);
      if (sun.fine) { const Ld = g.light, c = sub(focus, mul(Ld, dot(Ld, sub(focus, ROOM.c)))); sun.fine.render(all, { c, r: 15, d: ROOM.d }); }
      if (fan.light && LAMP.map) LAMP.map.renderSpot(all, { p: LAMP.p, half: 1.15, far: 300 });
      return true;
    };
    // simple shadows (the engine's only know the floor; these sit on whatever the spider is on): a dark disc under its
    // body, fading as it leaves the surface and where that isn't flat, and a small one under each planted foot
    S.shadows = sp => {
      const dark = [0.02, 0.03, 0.05], s = sdf.onSurface(sp.p), h = len(sub(sp.p, s.p)), Z = T.SIZE;
      const x = norm(cross(Math.abs(s.n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], s.n)), z = cross(x, s.n), r = 0.8 * Z;
      const bump = Math.max(...[[r, 0], [-r, 0], [0, r], [0, -r]].map(([a, b]) => Math.abs(sdf.exact(add(s.p, add(mul(x, a), mul(z, b)))).d)));
      if (h < 5 * L) { const a = 0.34 * (1 - h / (5 * L)) * clamp(1 - bump / (0.3 * Z), 0, 1); if (a > 0.02) S.disc(s.p, s.n, 0.95 * Z, dark, a, 0); }
      if (sp.state === 'stick') for (const ft of sp.feet) if (ft.t >= 1) S.disc(sub(ft.p, mul(ft.n, 0.08 * Z)), ft.n, 0.2 * Z, dark, 0.3, 0);
    };
    // silk in the outfit's web colour (the wardrobe's web, the feeder's glow jelly); the factory web is glow-jelly cyan.
    // Rainbow and cotton candy are cut into short pieces so their colour bands drift along each thread.
    // web: the colour of whoever spun it (a strand's .web, another player's outfit); this player's by default
    S.silk = (a, b, r, glow, web = YS.look.current.web) => {
      const d = len(sub(b, a)), wc = YS.look.webColour(0, undefined, web), n = wc && wc.fancy ? Math.max(1, Math.min(24, Math.ceil(d / 4))) : 1;
      for (let i = 0; i < n; i++) {
        const c = n > 1 ? YS.look.webColour((i + 0.5) * 4 / 40, undefined, web) : wc;
        g.draw(g.M.hex, seg(lerp(a, b, i / n), lerp(a, b, (i + 1) / n), r), c ? c.c : P.eye, { e: c && c.e != null ? c.e : glow });
      }
    };
    S.strands = () => { for (const s of sdf.strands) S.silk(s.a, s.b, s.r, 0.5, s.web); };
    // the light comes from above: keep an upside-down spider readable
    S.lit = (parts, c) => {
      const under = clamp(-c.up[1], 0, 1) * 0.35;
      if (under > 0.02) for (const it of parts) it[3] = { ...it[3], e: Math.max((it[3] && it[3].e) || 0, under) };
      return parts;
    };
    // a spider's safety line, from the glue blob to its spinnerets
    S.lineOf = (c, web = YS.look.current.web) => {
      if (!c.line) return;
      const q = [...c.line.pts, ...c.lineEnd()];
      for (let i = 1; i < q.length; i++) S.silk(q[i - 1], q[i], 0.03 * L, 0.6, web);
      const a = YS.look.webColour(0, undefined, web); g.draw(g.M.ico0, ball(q[0], 0.14 * L), a ? a.c : P.eye, { e: 0.6 }); // the glue blob
    };
    // a spider's draw items, dressed (o.look: an outfit, else this player's), squinting while it aims or sneaks,
    // and working its fangs while it eats
    S.spiderOf = (c, o = {}) => S.lit(YS.spiderParts(g, c.rig, c.pose(), { look: o.look, squint: o.squint ? 0.4 : 0, fang: o.eat > 0 ? 0.5 + 0.5 * Math.sin(o.eat * 30) : 0 }), c);
    // see-through spider: a first pass writes only its depth, then its front surface is blended over the room,
    // so it fades as one shape instead of showing its legs and insides through itself
    S.drawSpider = (parts, a) => {
      if (a > 0.98) { g.drawAll(parts); return; }
      const gl = g.gl;
      gl.colorMask(false, false, false, false); g.drawAll(parts); gl.colorMask(true, true, true, true);
      gl.depthFunc(gl.LEQUAL);
      g.blended(() => { for (const it of parts) g.draw(it[0], it[1], it[2], { ...it[3], alpha: a }); });
      gl.depthFunc(gl.LESS);
    };
    return S;
  };
})(globalThis.YS = globalThis.YS || {});
