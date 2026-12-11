// climb · cooker: the oven on the back counter, its hob of four burners, and the switch for them (the cooker itself
// is in kitchen.js: KIT.cooker says where the burners and the switch are).
//   - the switch: a lever on the hob's back panel. Walk into it, or land a leap on it, to flip it (as the wall switch,
//     fan.js). O (for oven) flips it from the keyboard. The burners are off to start with
//   - lit, the rings glow orange, and the air over each is hot:
//     - a fly that touches a lit ring, or flies or lands in the hot air over it, is burnt to a crisp: a puff of smoke,
//       a blackened fly that tumbles and shrinks away, a sizzle (game.js). It comes back later, as an eaten one does
//     - a spider that steps on one yelps, hops off in a hurry, and is sent back to the start (match.js)
//   - a spider feels the heat on its leg hairs before it gets there: senses.js puts it in the feet's numbers
// Playing together, the switch is everyone's (as the fan's): a flip is sent to all.
(function (YS) {
  const { sub, len } = YS.math;
  const COOK = YS.COOKER = {
    AIR: 12,    // cm: how high over a lit ring the air burns a fly
    FEEL: 5,    // cm: how far from a lit ring's edge (and above it) a spider's feet feel its heat
    TOUCH: 0.3, // cm: a spider whose body comes this far in over a lit ring's edge (and is down on the hob) is burnt
    BACK: 0.7,  // s: a burnt spider hops off, and is back at the start this long after
    PUFF: 1.4,  // s: a crisped fly's smoke lasts this long
  };

  YS.Cooker = function (sdf, KIT) {
    const K = KIT.cooker, rings = KIT.solids.filter(s => s.o && s.o.burner), Z = K.face, H = K.hob;
    const C = { on: false, puffs: [] };
    let held = 0;
    // the lever: stands up (on) or down (off) from the middle of the panel, out of its face (toward the front, +z)
    const lever = { type: 'box', min: [0, 0, 0], max: [0, 0, 0], col: [0.95, 0.95, 0.92], o: { spec: 0.6 } };
    const lamp = { type: 'box', min: [K.lamp[0] - 0.6, K.lamp[1] - 0.6, Z], max: [K.lamp[0] + 0.6, K.lamp[1] + 0.6, Z + 0.25], col: [1, 0.2, 0.1], o: {} };
    function setLever() {
      const [x, y] = K.lever;
      lever.min = [x - 0.8, C.on ? y : y - 2.8, Z]; lever.max = [x + 0.8, C.on ? y + 2.8 : y, Z + 1.1];
    }
    setLever();
    sdf.solids.push(lever);

    // how far p is in from a ring's edge, flat (positive: over the ring), and how high over the hob
    const flat = (r, p) => r.r - Math.hypot(p[0] - r.c[0], p[2] - r.c[2]);
    // the lit ring p is over, and how hot it is there, 0..1 (within FEEL of its edge and over it: a foot's warmth)
    C.heat = p => {
      if (!C.on) return 0;
      let best = 0;
      for (const r of rings) {
        const up = p[1] - H, inn = flat(r, p);
        if (up < -1 || up > COOK.FEEL || inn < -COOK.FEEL) continue;
        best = Math.max(best, Math.min(1, 1 + inn / COOK.FEEL) * (1 - Math.max(0, up) / COOK.FEEL));
      }
      return best;
    };
    // is p in the burning air over a lit ring (a fly)?
    C.burns = p => C.on && rings.some(r => flat(r, p) > -0.3 && p[1] > H - 0.5 && p[1] < H + COOK.AIR);
    // is a spider standing (or lying) on a lit ring? c: a Climber
    C.scorches = c => C.on && rings.some(r => flat(r, c.p) > COOK.TOUCH && c.p[1] < H + 1.6);
    // a burnt fly: where, and its paint, for the smoke and the tumbling crisp (game.js draws them)
    C.crisp = fl => { C.puffs.push({ p: fl.p.slice(), fwd: (fl.fwd || [0, 0, 1]).slice(), up: (fl.up || [0, 1, 0]).slice(), seed: fl.seed || 0, t: 0 }); if (C.onCrisp) C.onCrisp(fl); };
    C.update = dt => {
      held = Math.max(0, held - dt);
      for (const f of C.puffs) f.t += dt;
      if (C.puffs.length && C.puffs[0].t > COOK.PUFF) C.puffs = C.puffs.filter(f => f.t <= COOK.PUFF);
    };

    // ---- the switch (as fan.js's: resting after a flip until that spider has kept clear of it a moment) ----
    const PUSH = 1, CLEAR = 1.3, REST = 1.2;
    const sw = c => c ? c._hob || (c._hob = { armed: true, calm: 0 }) : { armed: true, calm: 0 };
    const near = (p, b, m) => p.every((v, i) => v >= b.min[i] - m && v <= b.max[i] + m);
    // spider c landing at p: on the lever (or right by it), it flips. Returns 'hob' | null
    C.press = (p, c) => {
      if (!near(p, lever, 1.2)) return null;
      const S = sw(c); C.flip(); S.armed = false; S.calm = 0;
      return 'hob';
    };
    // every frame, a spider walking about: bumping the lever flips it. Returns 'hob' | null
    C.nudge = (c, dt) => {
      if (c.state !== 'stick') return null;
      const S = sw(c), d = sdf.eval(lever, c.p).d;
      if (d > CLEAR) { S.calm += dt; if (S.calm > REST) S.armed = true; } else S.calm = 0;
      if (!S.armed || d > PUSH) return null;
      C.flip(); S.armed = false; S.calm = 0;
      return 'hob';
    };
    C.flip = () => { C.on = !C.on; held = 1.5; setLever(); if (C.onFlip) C.onFlip(); };
    C.set = on => { if (!!on !== C.on) { C.on = !!on; setLever(); } };
    // playing together: what the host says, unless just flipped here
    C.follow = on => { if (!held) C.set(on); };

    // ---- drawing: the rings (dull, or glowing hot), the lever, the little red light that says it is on ----
    const HOT = [1, 0.36, 0.08];
    C.shapes = t => [
      ...rings.map((r, i) => C.on ? { ...r, col: HOT, o: { ...r.o, e: 0.85 + 0.1 * Math.sin(t * 2.3 + i * 1.7), spec: 0.2 } } : r),
      lever, ...(C.on ? [{ ...lamp, o: { e: 1 } }] : []),
    ];
    // where the rings glow (scene.js lays a soft disc of light on each)
    C.glows = () => C.on ? rings.map(r => ({ p: [r.c[0], H + r.h + 0.05, r.c[2]], r: r.r * 1.5 })) : [];
    C.rings = rings;
    return C;
  };
})(globalThis.YS = globalThis.YS || {});
