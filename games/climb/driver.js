// climb · driver: the controls of one spider, the same for a person and a robot. Whoever plays (a pilot: the keyboard,
// mouse, touch and game controller in pilot.js, or a robot's brain in bots.js) only ever does what these verbs do:
//   axes {x, y, slow, sneak}   x/y -1..1: walk right/ahead (on a line: y reels, x swings); slow: Shift's crawl
//   look(dx, dy)               turn the aim (radians): where "ahead" is, and where a leap goes
//   aimDown() / aimUp()        hold to aim a leap (power builds for T.CHARGE seconds), let go to leap; hanging: let go of the line
//   glue() · cutLine() · flip('light' | 'fan')
//   ups.down() / ups.up() / ups.move(dx, dy) / ups.play(i)   uppies: tap for a gesture, hold and move to wave
// A pilot: {poll(dt): called each frame before the spider moves, axes(): what it holds}. The aim is the driver's
// own: a person's camera follows it, a robot just turns it. Things worth telling the player come out through
// say(text, ms) and feel(kind, detail) (no-ops unless the game sets them: toasts, sounds, rumble).
(function (YS) {
  const { add, mul, cross, len, norm, clamp, damp } = YS.math;
  const { rot, turn, flat } = YS.climbMath, T = YS.CLIMB;

  // ---- uppies: jumping spiders raise their front legs and hold them out before they jump. The spider does it while
  // aiming a leap (higher as the power builds) and reaches ahead in the first moments of the leap. Held (Q, the Uppies
  // button, the pad's Y) the player works them: up and down raises them, side to side tips one up and the other down;
  // a quick tap does a random gesture ----
  const smooth01 = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const GESTURES = [ // u = seconds in; returns [left, right] lift
    { name: 'Uppies!', dur: 1.5, f: u => { const a = 0.2 + 0.8 * smooth01(u / 0.5); return [a, a]; } },
    { name: 'Hi there!', dur: 2, f: u => { const s = Math.sin(u * 8); return [0.25 + 0.65 * s, 0.25 - 0.65 * s]; } },
    { name: 'Woo!', dur: 1.7, f: u => { const a = 0.4 + 0.55 * Math.sin(u * 11); return [a, a]; } },
    { name: 'Wiggle wiggle', dur: 1.4, f: u => [0.3 + 0.18 * Math.sin(u * 34), 0.3 + 0.18 * Math.sin(u * 34 + 2)] },
    { name: 'That way!', dur: 1.7, side: true, f: u => [-0.85, 0.85 + 0.1 * Math.sin(u * 20)] },
    { name: 'Ta-da!', dur: 1.6, f: u => { const a = u < 0.35 ? -0.3 : 1; return [a, a]; } },
  ];

  // sp: a YS.Climber. match: the ClimbMatch it plays in (for the fan). opt: {rnd, pilot}
  YS.ClimbDriver = function (sp, match, opt = {}) {
    const rnd = opt.rnd || Math.random, fan = match.fan;
    const D = {
      sp, pilot: opt.pilot || null, charge: -1, eatT: 0, caught: 0, sneaking: false, riding: false, inp: null,
      aim: { up: sp.up.slice(), h: [0, 0, 1], pitch: -0.3 },
      say() {}, feel() {},
    };
    const aim = D.aim;
    D.fwd = () => add(mul(aim.h, Math.cos(aim.pitch)), mul(aim.up, Math.sin(aim.pitch)));
    D.power = () => Math.min(1, D.charge / T.CHARGE);
    D.look = (dx, dy) => { aim.h = norm(rot(aim.h, aim.up, -dx)); aim.pitch = clamp(aim.pitch - dy, -1.35, 1.3); };
    D.aimDown = () => { if (sp.hanging()) { sp.cut(); sp.leap(sp.v); D.say('Let go!', 700); return; } if (sp.state === 'stick') D.charge = 0; };
    D.aimUp = () => { if (D.charge >= 0 && sp.state === 'stick') { sp.leap(sp.leapV(D.fwd(), D.power())); D.feel('leap'); ups.reach = true; } D.charge = -1; };
    D.cancel = () => { D.charge = -1; };
    D.glue = () => {
      const r = sp.glue();
      if (r) D.say({ anchor: 'Safety line on', strand: 'Web strand placed', clamp: 'Line caught' }[r], 800);
      return r;
    };
    D.cutLine = () => { const r = sp.snip(); if (r) D.say(r === 'line' ? 'Line snipped' : 'Web strand snipped', 700); return r; };
    D.flipped = kind => { D.feel('flip', kind); D.say(kind === 'light' ? (fan.light ? 'Light on' : 'Light off') : (fan.spin ? 'Fan on!' : 'Fan off'), 900); };
    D.flip = kind => { fan.flip(kind); D.flipped(kind); };

    const ups = D.ups = {
      held: false, heldT: 0, moved: 0, l: 0.2, r: 0.2, reach: false, gest: null, t: 0,
      down() { if (this.held) return; this.held = true; this.heldT = 0; this.moved = 0; this.gest = null; this.l = this.r = 0.2; },
      up() {
        if (!this.held) return; this.held = false;
        if (this.heldT < 0.25 && this.moved < 0.08) this.play();
      },
      move(dx, dy) { // screen pixels-ish: up raises both, sideways tips them
        this.moved += Math.abs(dx) + Math.abs(dy);
        const lean = dx * 0.6;
        this.l = clamp(this.l - dy - lean, -1, 1); this.r = clamp(this.r - dy + lean, -1, 1);
      },
      play(i = Math.floor(rnd() * GESTURES.length)) {
        const G = GESTURES[i];
        this.gest = { G, u: 0, flip: G.side && rnd() < 0.5 };
        D.say(G.name, 900);
      },
      // what the front legs should do this frame
      tick(dt) {
        this.t += dt;
        if (this.held) this.heldT += dt;
        if (sp.state === 'stick' || sp.hanging() || sp.airT > 0.45) this.reach = false;
        let w = 0, l = sp.uppies.l, r = sp.uppies.r;
        if (this.held) { w = 1; l = this.l; r = this.r; this.gest = null; }
        else if (D.charge >= 0) { // getting ready to jump: up they go, higher with power, trembling at full
          const p = D.power(), a = 0.05 + 0.75 * p + (p >= 1 ? 0.06 * Math.sin(this.t * 40) : 0);
          w = smooth01(D.charge / 0.2); l = r = a; this.gest = null;
        } else if (this.reach) { w = 1; l = r = -0.9; } // reaching ahead to grab the landing
        else if (this.gest) {
          const g2 = this.gest, Du = g2.G.dur; g2.u += dt;
          [l, r] = g2.G.f(g2.u); if (g2.flip) [l, r] = [r, l];
          w = Math.min(smooth01(g2.u / 0.2), smooth01((Du - g2.u) / 0.3));
          if (g2.u >= Du) this.gest = null;
        }
        sp.uppiesWant = { w, l, r };
      },
    };
    D.release = () => { D.charge = -1; ups.held = false; }; // the window lost focus: let go of everything

    // ---- each frame, before the spider moves: the aim held, the pilot's turn, the legs, and what it walks ----
    D.before = dt => {
      if (D.charge >= 0) { D.charge += dt; if (sp.state !== 'stick') D.charge = -1; }
      if (D.charge >= 0) sp.face(D.fwd(), 8, dt);
      if (D.pilot) D.pilot.poll(dt);
      ups.tick(dt);
      D.inp = D.input(D.pilot ? D.pilot.axes() : null);
      D.sneaking = D.inp.sneak && sp.state === 'stick';
    };
    // what the climber is told: the axes along the aim's "ahead", carried onto the surface underfoot. a.crab (a
    // person's hands, pilot.js): it keeps facing ahead as it walks, so sideways is a crab walk and back is backwards
    D.input = a => {
      const ax = a ? a.x : 0, ay = a ? a.y : 0;
      const h = turn(aim.up, sp.n, aim.h)(aim.h), right = cross(h, sp.n);
      let move = add(mul(h, ay), mul(right, ax)); const l = len(move); if (l > 1) move = mul(move, 1 / l);
      return { move: D.charge >= 0 || (a && a.slow) ? mul(move, 0.3) : move, sneak: !!(a && a.sneak), reel: ay, swing: mul(cross(aim.h, aim.up), ax), face: a && a.crab ? h : null };
    };
    // after it has moved: the aim rolls with the spider over edges, "ahead" kept along the surface
    D.after = dt => {
      const q = turn(aim.up, sp.up, aim.h, damp(7, dt));
      aim.h = q(aim.h); aim.up = norm(q(aim.up)); aim.h = norm(flat(aim.h, aim.up));
    };
    D.resetAim = () => { aim.up = sp.up.slice(); aim.h = [0, 0, 1]; aim.pitch = -0.3; D.charge = -1; };
    return D;
  };
  YS.ClimbDriver.GESTURES = GESTURES;
  // robots crab-walk too (their pilots' axes say crab): facing where they look, as a jumping spider keeps its big
  // front eyes on its prey, and as a person's spider now walks (so a brain copying her hunts moves as she did).
  // Off: robots face where they walk, as before phase 9 (to compare)
  YS.ClimbDriver.ROBOT_CRAB = true;
})(globalThis.YS = globalThis.YS || {});
