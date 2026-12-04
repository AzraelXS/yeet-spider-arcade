// Spider school · emotes: things a spider can do that the class copies. Each one bends the legs (pose: body-local
// leg targets via spider.poseHook, see YS.Spider), launches the body (hop, twirl, flip...) and makes its sound.
// An "actor" is a spider plus its voice: { sp, voice, kid }. Emotes.start(actor, name, arg) begins one;
// Emotes.tick(actor) runs it and returns true while it is still going.
const Emotes = (ctx => {
  const { add, mul, lerp } = YS.math;
  const smooth = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  // 0 -> 1 -> 0 over the emote: eases in at the start and out at the end
  const env = (u, dur, k = 0.3) => Math.min(smooth(u / k), smooth((dur - u) / k));
  const MELODY = [0, 2, 4, 7, 9, 12];

  // put leg l's knee, ankle and foot at these spots (body-local, full-size spider; x is mirrored for the left legs),
  // blended in by w
  function leg(a, tgt, rest, l, knee, ankle, foot, w) {
    const sp = a.sp, L = sp.legs[l], s = L.side, sc = sp.scale;
    const put = (i, p) => { tgt[i] = lerp(rest[i], [p[0] * s * sc, p[1] * sc, p[2] * sc], w); };
    put(L.knee, knee); put(L.ankle, ankle); put(L.foot, foot);
  }
  // shift each leg's foot (and, less, its ankle and knee) by off(leg) (full-size units)
  function feet(a, tgt, off) {
    const sp = a.sp, sc = sp.scale;
    sp.legs.forEach((L, l) => {
      const o = off(L, l); if (!o) return;
      tgt[L.foot] = add(tgt[L.foot], mul(o, sc)); tgt[L.ankle] = add(tgt[L.ankle], mul(o, sc * 0.75)); tgt[L.knee] = add(tgt[L.knee], mul(o, sc * 0.35));
    });
  }
  const grounded = a => a.sp.st.air < 0.1;
  const head = a => { const f = a.sp.frame(), s = a.sp.scale; return add(f.o, add(mul(f.y, 0.85 * s), mul(f.z, 0.55 * s))); };

  const E = {
    wave: { icon: '👋', label: 'Wave', dur: 1.9,
      start(a) { ctx.sound('hello', a); },
      pose(a, tgt, rest, u) {
        const s = Math.sin(u * Math.PI * 2 * 2.2), w = env(u, this.dur, 0.35);
        leg(a, tgt, rest, 0, [0.75, 0.68, 0.95], [0.95 + 0.12 * s, 1.25, 1.2], [1.05 + 0.38 * s, 1.85, 1.3], w);
      } },
    clap: { icon: '👏', label: 'Clap', dur: 2.2,
      start(a) { for (const t of [0.55, 1.05, 1.55]) a.at(t, () => { ctx.sound('clap', a); ctx.puff('star', head(a), 3, a.sp.scale); }); },
      pose(a, tgt, rest, u) {
        const c = 0.5 + 0.5 * Math.cos(Math.PI * 2 * 2 * (u - 0.3)), w = env(u, this.dur, 0.3);
        for (const l of [0, 4]) leg(a, tgt, rest, l, [0.7, 0.62, 0.95], [0.22 + 0.35 * c, 0.85, 1.45], [-0.06 + 0.5 * c, 0.95, 1.95], w);
      } },
    hop: { icon: '🐸', label: 'Hop', dur: 1.3,
      start(a) { if (grounded(a)) a.sp.launch([0, 8.5, 0]); ctx.sound('boing', a); } },
    twirl: { icon: '🌀', label: 'Twirl', dur: 1.7,
      start(a) { if (grounded(a)) a.sp.launch([0, 7.5, 0], [0, 14, 0]); ctx.sound('whoosh', a); } },
    flip: { icon: '🤸', label: 'Flip', dur: 2.3,
      start(a) { if (grounded(a)) a.sp.launch([0, 11, 0], mul(a.sp.frame().x, -12)); ctx.sound('wheee', a); } }, // spin backwards: nose up first
    dance: { icon: '💃', label: 'Dance', dur: 2.7,
      start(a) { [0, 7, 12, 7, 0, 7, 12, 16].forEach((n, i) => a.at(0.1 + i * 0.31, () => ctx.sound('beat', a, n))); },
      pose(a, tgt, rest, u) {
        const w = env(u, this.dur, 0.3), sway = Math.sin(u * Math.PI * 2 * 1.6);
        feet(a, tgt, L => { const grp = (L.k + (L.side > 0 ? 0 : 1)) % 2; return [-0.3 * sway * w, 0.42 * w * Math.max(0, Math.sin(u * Math.PI * 2 * 3.2 + grp * Math.PI)), 0]; });
      } },
    sing: { icon: '🎵', label: 'Sing', dur: 2.2,
      arg: () => Array.from({ length: 5 }, (_, i) => i === 4 ? 12 * (Math.random() < 0.5) : MELODY[Math.floor(Math.random() * MELODY.length)]),
      start(a, mel) {
        const v = Object.assign({}, a.voice, { pitch: a.kid ? 2 : 1 }); // in tune: students sing it back an octave up
        mel.forEach((n, i) => a.at(0.1 + i * 0.34, () => { ctx.sound('note', { voice: v }, n, i === 4 ? 0.5 : 0.28); ctx.puff('note', head(a), 1, a.sp.scale, n); }));
      },
      pose(a, tgt, rest, u) { const w = env(u, this.dur, 0.25), b = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 / 0.34); feet(a, tgt, () => [0, 0.18 * b * w, 0]); } },
    sneeze: { icon: '🤧', label: 'Sneeze', dur: 2.3,
      start(a) {
        a.at(0.1, () => ctx.sound('ah', a, 0)); a.at(0.6, () => ctx.sound('ah', a, 1));
        a.at(1.15, () => {
          ctx.sound('choo', a); ctx.puff('drop', head(a), 10, a.sp.scale, a.sp.frame().z);
          const f = a.sp.frame(); if (grounded(a)) a.sp.launch(add(mul(f.z, -5), [0, 4.5, 0]), mul(f.x, 5));
        });
      },
      pose(a, tgt, rest, u) { const w = u < 1.15 ? smooth(u / 1.0) : 0; feet(a, tgt, L => L.k < 2 ? [0, -0.4 * w, 0] : [0, 0.15 * w, 0]); } }, // head tips back: "ah... ah..."
    bow: { icon: '🙇', label: 'Bow', dur: 1.9,
      start(a) { a.at(0.55, () => { ctx.sound('tada', a); ctx.puff('star', head(a), 5, a.sp.scale); }); },
      pose(a, tgt, rest, u) { const w = env(u, this.dur, 0.45); feet(a, tgt, L => [0, L.k < 2 ? 0.7 * w : L.k === 3 ? -0.25 * w : 0, 0]); } },
    curl: { icon: '🔴', label: 'Curl up', dur: 2.1,
      // a gradual hug rather than the engine's instant 'ball' pose, which springs the spider into the air when it unrolls
      start(a) { ctx.sound('eep', a); a.at(1.75, () => { ctx.sound('pop', a); ctx.puff('star', head(a), 4, a.sp.scale); }); },
      pose(a, tgt, rest, u) {
        const w = env(u, this.dur, 0.45), sh = 0.04 * Math.sin(u * 60) * Math.min(1, w * 2);
        a.sp.legs.forEach((L, l) => { const z = rest[L.hip][2] / a.sp.scale * 0.8; leg(a, tgt, rest, l, [0.8, 0.55 + sh, z], [0.85, 0.05, z * 0.9], [0.45, -0.05 + sh, z * 0.8], w); });
      } },
    yeet: { icon: '🚀', label: 'Yeet!', dur: 2.8,
      start(a) { if (grounded(a)) a.sp.yeet(); ctx.sound('yeet', a); } },
  };

  function start(a, name, arg) {
    const em = E[name];
    stop(a);
    a.em = em; a.name = name; a.arg = arg; a.t0 = ctx.now(); a.events = [];
    a.at = (t, fn) => a.events.push({ t, fn });
    // stand still for it: whatever it was walking to or looking at waits until it's done
    const st = a.sp.st; a.saved = { target: st.target, look: st.look };
    st.target = null; st.look = null; st.walk = false; st.fwd = 1; st.turn = 0;
    a.sp.poseHook = em.pose ? (tgt, rest) => { if (a.em === em) em.pose(a, tgt, rest, ctx.now() - a.t0); } : null;
    em.start(a, arg);
  }
  function tick(a) {
    if (!a.em) return false;
    const u = ctx.now() - a.t0;
    a.events = a.events.filter(e => { if (u < e.t) return true; e.fn(); return false; });
    if (u < a.em.dur) return true;
    stop(a); return false;
  }
  function stop(a) {
    if (!a.em) return;
    if (a.em.end) a.em.end(a);
    a.em = null; a.sp.poseHook = null; a.events = [];
    const st = a.sp.st; st.target = a.saved.target; st.look = a.saved.look;
  }
  return { E, LIST: Object.keys(E), start, tick, stop };
});
