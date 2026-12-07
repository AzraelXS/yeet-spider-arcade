// climb · hunter: a robot spider with a learned brain (engine/brain.js). The brain sees the spider senses (senses.js)
// and gives an action ten times a second, in the env's terms (env.js): the same controls a person has.
//   const net = YS.Hunter.create(seed)               a new, untrained brain
//   YS.Hunter.decide(net, senses) -> action          { move, look, sneak, leap, glue, snip, light, fan }
//   YS.Hunter.target(action or recorded act) -> what the brain should have said (for learning by copying)
//   YS.Hunter.loss(weights)(out, target) -> dLoss/dOut (with .loss)
//   d.pilot = YS.BrainPilot(d, match, net)          plays a spider in the live game, as a person would
// The brain's outputs: walk x, y and look yaw, pitch (as numbers; look as a share of the most a tenth of a second
// can turn), then one "how sure" (a logit) for each of sneak, leap held, web, snip, light, fan.
(function (YS) {
  const ACT = ['x', 'y', 'yaw', 'pitch', 'sneak', 'leap', 'glue', 'snip', 'light', 'fan'], CONT = 4, LOOK = 0.6, HZ = 10;
  const H = YS.HUNTER = { ACT, CONT, LOOK, HZ, HIDDEN: [128, 128] };
  const clamp1 = x => Math.max(-1, Math.min(1, +x || 0));
  const sig = x => 1 / (1 + Math.exp(-x));

  YS.Hunter = {
    create(seed = 1, hidden = H.HIDDEN) {
      const net = YS.Brain.create({ sizes: [YS.SENSES.size, ...hidden, ACT.length], seed });
      net.meta = { kind: 'hunter', act: ACT.join(' '), senses: YS.SENSES.size };
      return net;
    },
    // an action (env.js's object) or a recorded act (recorder.js: [x, y, yaw, pitch, sneak, leap, glue, snip, light,
    // fan, ...]) as the outputs the brain should have given
    target(a) {
      const t = new Float32Array(ACT.length);
      if (Array.isArray(a)) { for (let i = 0; i < ACT.length; i++) t[i] = +a[i] || 0; t[2] /= LOOK; t[3] /= LOOK; }
      else {
        t[0] = a.move[0]; t[1] = a.move[1]; t[2] = a.look[0] / LOOK; t[3] = a.look[1] / LOOK;
        ACT.slice(CONT).forEach((k, i) => { t[CONT + i] = a[k] ? 1 : 0; });
      }
      for (let i = 0; i < CONT; i++) t[i] = clamp1(t[i]);
      return t;
    },
    // how wrong the brain was: squared error for the numbers, cross-entropy for the yes/no ones. w: {cont[], pos[]}:
    // cont[i] weighs each number (one that rarely changes, like the aim's pitch before a pounce, still matters);
    // pos[i] weighs the rare "yes" of each (a web, a snip) so the brain doesn't learn to just never do them
    loss(w = {}) {
      const pos = w.pos || [], cont = w.cont || [];
      return (out, t) => {
        const d = new Float32Array(ACT.length); let L = 0;
        for (let i = 0; i < CONT; i++) { const e = out[i] - t[i], c = cont[i] || 1; d[i] = c * e; L += 0.5 * c * e * e; }
        for (let i = CONT; i < ACT.length; i++) {
          const p = sig(out[i]), y = t[i], pw = pos[i - CONT] || 1;
          d[i] = -pw * y * (1 - p) + (1 - y) * p;
          L -= pw * y * Math.log(p + 1e-7) + (1 - y) * Math.log(1 - p + 1e-7);
        }
        d.loss = L;
        return d;
      };
    },
    // the brain's say, as an action. sample: roll for each yes/no instead of going with the likelier
    decide(net, senses, opt = {}) {
      const o = YS.Brain.forward(net, senses), r = opt.rnd || Math.random, yes = i => opt.sample ? r() < sig(o[i]) : o[i] > 0;
      const a = { move: [clamp1(o[0]), clamp1(o[1])], look: [clamp1(o[2]) * LOOK, clamp1(o[3]) * LOOK] };
      ACT.slice(CONT).forEach((k, i) => { a[k] = yes(CONT + i); });
      a.out = o;
      return a;
    },
  };

  // a learned brain playing a spider in the live game: every tenth of a second it looks (its senses) and decides;
  // between, it holds the walk, spreads the turn over the tenth, and presses buttons once, as the env does
  YS.BrainPilot = function (d, match, net, opt = {}) {
    const A = { x: 0, y: 0, slow: false, sneak: false }, P = { mode: 'learned', axes: () => A, net, action: null };
    let t = 0, next = ((opt.turn || 0) * 0.37 % 1) / HZ, look = [0, 0], flipT = -99;
    P.poll = dt => {
      t += dt;
      if (look[0] || look[1]) { const k = Math.min(1, dt * HZ); d.look(look[0] * k, look[1] * k); }
      if (t < next) return;
      next = t + 1 / HZ;
      const a = P.action = YS.Hunter.decide(net, YS.SpiderSenses(match, d, {}).vec, opt);
      A.x = a.move[0]; A.y = a.move[1]; A.sneak = a.sneak; look = a.look;
      if (a.glue) d.glue();
      if (a.snip) d.cutLine();
      for (const k of ['light', 'fan']) if (a[k] && t - flipT >= 5) { flipT = t; d.flip(k); }
      if (a.leap && d.charge < 0) d.aimDown(); else if (!a.leap && d.charge >= 0) d.aimUp();
    };
    return P;
  };
})(globalThis.YS = globalThis.YS || {});
