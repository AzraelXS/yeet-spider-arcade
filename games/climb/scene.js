// climb · scene: drawing the kitchen and the spiders in it, shared by the Fly hunt (game.js) and the brains page's
// clips (games/brains). Only drawing: nothing here moves anything.
//   const S = YS.ClimbScene(g, sdf)      g: YS.Gfx, sdf: the match's (sdf.js)
//   S.shape(solid) -> draw items         S.scenery: the still kitchen, made once
//   S.silk(a, b, r, glow, web)  S.lineOf(climber, web)  S.disc(p, n, r, colour, alpha, e)  S.shadows(climber)
//   S.lit(parts, climber)       S.drawSpider(parts, alpha)   S.spiderOf(climber, {look, squint, eat})
//   S.strands(), S.fan(fan)     the match's web strands and the fan's moving parts
//   S.cooker(cooker, t), S.hobGlow(cooker)   the hob's rings (glowing while on), its switch, and crisped flies' smoke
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
    S.fan = fan => g.drawAll(fan.shapes().flatMap(S.shape));
    // the hob, and each fly it has burnt to a crisp: black all over, tumbling down and shrinking away (its smoke is
    // in hobGlow, which is drawn see-through)
    const CRISP = { body: [0.07, 0.06, 0.05], bodyO: { spec: 0.3 }, wing: [0.2, 0.2, 0.2], eye: [0.12, 0.1, 0.1], eyeGlow: 0 };
    S.cooker = (ck, t) => {
      g.drawAll(ck.shapes(t).flatMap(S.shape));
      for (const f of ck.puffs) {
        const k = f.t / 0.9; if (k >= 1) continue;
        const a = f.t * 9 + f.seed, c = Math.cos(a), sn = Math.sin(a), up = norm(add(mul(f.up, c), mul(f.fwd, sn))), z = norm(sub(f.fwd, mul(up, dot(f.fwd, up))));
        const o = sub(f.p, [0, 12 * f.t * f.t, 0]);
        g.drawAll(YS.flyParts(g, { o, x: cross(up, z), y: up, z }, YS.FLIES.SCALE * (1 - k), { ...CRISP, flap: 0.05 }));
      }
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

    S.disc = (p, n, r, c, alpha, e = 1) => {
      const x = norm(cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)), z = cross(x, n);
      g.draw(g.M.ring, model(mul(x, r), mul(n, 0.01 * L), mul(z, r), add(p, mul(n, 0.03 * L))), c, { alpha, e });
    };
    S.shadows = sp => { // the engine's shadows only know the floor; these sit on whatever the spider is on
      const dark = [0.02, 0.03, 0.05], s = sdf.onSurface(sp.p), h = len(sub(sp.p, s.p)), Z = T.SIZE;
      const flatness = r => { const x = norm(cross(Math.abs(s.n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], s.n)), z = cross(x, s.n); let m = 0; for (const [a, b] of [[r, 0], [-r, 0], [0, r], [0, -r]]) m = Math.max(m, Math.abs(sdf.exact(add(s.p, add(mul(x, a), mul(z, b)))).d)); return m; };
      if (h < 5 * L) { const a = 0.34 * (1 - h / (5 * L)) * clamp(1 - flatness(0.8 * Z) / (0.3 * Z), 0, 1); if (a > 0.02) S.disc(s.p, s.n, 0.95 * Z, dark, a, 0); }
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
    // the lamp's pool of light on the table
    S.lampPool = fan => { if (fan.light) S.disc([KIT.fan.hub[0], 75, KIT.fan.hub[2]], [0, 1, 0], 32, [1, 0.86, 0.55], 0.13); };
    return S;
  };
})(globalThis.YS = globalThis.YS || {});
