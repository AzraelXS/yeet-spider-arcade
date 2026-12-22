// Spider school · sounds: every noise is synthesized with WebAudio (no sound files), so each spider can have its
// own voice: a pitch (the teacher is lowest, students squeak higher), a waveform and a spot in the stereo field.
// Sfx.play(name, voice, delay) schedules one sound; voice = { pitch, type, pan, vol }.
const Sfx = (() => {
  let ac = null, out = null, muted = false;
  function ctx() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
      ac = new AC();
      const comp = ac.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 6; comp.connect(ac.destination);
      out = ac.createGain(); out.gain.value = 0.7; out.connect(comp);
    }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }
  // browsers only allow sound after a tap: wake it on the first one
  const wake = () => ctx();
  addEventListener('touchend', wake); // (Safari's cue that sound is allowed)
  addEventListener('pointerdown', wake, { once: true }); addEventListener('keydown', wake, { once: true });

  function chain(v, t0) {
    const g = ac.createGain(); g.gain.value = 0;
    let node = g;
    if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = v.pan || 0; g.connect(p); node = p; }
    node.connect(out);
    return g;
  }
  // a pitched blip gliding from f0 to f1 (Hz, before the voice's pitch); env: attack and release seconds
  function tone(v, t0, f0, f1, dur, o = {}) {
    const osc = ac.createOscillator(), g = chain(v, t0), k = v.pitch || 1, vol = (o.vol ?? 1) * (v.vol ?? 0.25);
    osc.type = o.type || v.type || 'triangle';
    osc.frequency.setValueAtTime(f0 * k, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * k), t0 + dur);
    if (o.vib) { const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = o.vibRate || 9; lg.gain.value = o.vib * f0 * k; lfo.connect(lg); lg.connect(osc.frequency); lfo.start(t0); lfo.stop(t0 + dur + 0.05); }
    const a = o.a ?? 0.012, r = o.r ?? Math.min(0.12, dur * 0.5);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + a);
    g.gain.setValueAtTime(vol, t0 + Math.max(a, dur - r)); g.gain.linearRampToValueAtTime(0, t0 + dur);
    osc.connect(g); osc.start(t0); osc.stop(t0 + dur + 0.02);
  }
  let noiseBuf = null;
  // a burst of filtered noise (claps, whooshes, the choo of a sneeze); f0 -> f1 sweeps the filter
  function noise(v, t0, dur, f0, f1 = f0, o = {}) {
    if (!noiseBuf) { noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = chain(v, t0), vol = (o.vol ?? 1) * (v.vol ?? 0.25);
    src.buffer = noiseBuf; f.type = o.filter || 'bandpass'; f.Q.value = o.q ?? 1.2;
    f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + (o.a ?? 0.004)); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(f); f.connect(g); src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.02);
  }
  const NOTE = n => 261.63 * Math.pow(2, n / 12); // semitones above middle C

  // ---- the sound book ----
  const S = {
    hello(v, t) { tone(v, t, 420, 560, 0.13, { vol: 0.9 }); tone(v, t + 0.16, 640, 470, 0.22, { vib: 0.03 }); },   // "hel-lo!"
    clap(v, t) { noise(v, t, 0.09, 1900, 1200, { q: 0.9, vol: 1.6 }); noise(v, t + 0.008, 0.05, 3200, 2600, { q: 2, vol: 0.6 }); },
    boing(v, t) { tone(v, t, 150, 520, 0.09, { type: 'sine', vol: 1.2 }); tone(v, t + 0.09, 520, 240, 0.35, { type: 'sine', vol: 1.1, vib: 0.08, vibRate: 14 }); },
    whoosh(v, t) { noise(v, t, 0.55, 350, 3200, { q: 1.6, vol: 1.2, a: 0.15 }); tone(v, t, 300, 900, 0.5, { type: 'sine', vol: 0.4, a: 0.1 }); },
    wheee(v, t) { tone(v, t, 480, 1150, 0.45, { vib: 0.02 }); tone(v, t + 0.45, 1150, 650, 0.35, { vib: 0.04 }); },
    tada(v, t) { tone(v, t, NOTE(0), NOTE(0), 0.12, { type: 'square', vol: 0.5 }); tone(v, t + 0.14, NOTE(7), NOTE(7), 0.45, { type: 'square', vol: 0.5, vib: 0.015, vibRate: 6 }); },
    ah(v, t, n = 0) { tone(v, t, 380 + n * 70, 520 + n * 110, 0.32 + n * 0.08, { vib: 0.03, a: 0.06 }); },
    choo(v, t) { noise(v, t, 0.4, 5000, 1800, { filter: 'highpass', q: 0.5, vol: 1.5 }); tone(v, t, 900, 260, 0.16, { type: 'sawtooth', vol: 0.5 }); },
    eep(v, t) { tone(v, t, 1500, 950, 0.13, { type: 'sine', vol: 1 }); },
    pop(v, t) { tone(v, t, 260, 1000, 0.07, { type: 'sine', vol: 1.1 }); },
    yeet(v, t) { tone(v, t, 220, 740, 0.32, { type: 'sawtooth', vol: 0.45, vib: 0.02 }); tone(v, t + 0.3, 740, 740, 0.18, { type: 'sawtooth', vol: 0.4 }); },
    giggle(v, t) { for (let i = 0; i < 5; i++) tone(v, t + i * 0.075, i % 2 ? 1050 : 880, i % 2 ? 900 : 1000, 0.06, { vol: 1 - i * 0.15 }); },
    note(v, t, n, dur = 0.26) { tone(v, t, NOTE(n), NOTE(n), dur, { vib: 0.012, vibRate: 6, vol: 0.9, a: 0.03 }); },
    beat(v, t, n) { tone(v, t, NOTE(n - 12) * 1.04, NOTE(n - 12), 0.12, { type: 'square', vol: 0.45 }); },
    bell(v, t) { for (const [d, n] of [[0, 16], [0.22, 12]]) { tone(v, t + d, NOTE(n), NOTE(n), 0.5, { type: 'sine', vol: 0.9, r: 0.4 }); tone(v, t + d, NOTE(n) * 2.76, NOTE(n) * 2.76, 0.3, { type: 'sine', vol: 0.2 }); } },
    snore(v, t) { noise(v, t, 0.7, 300, 500, { q: 3, vol: 0.8, a: 0.3 }); },
  };
  return {
    play(name, v, delay = 0, ...args) { if (muted || !ctx()) return; S[name](v, ac.currentTime + 0.02 + delay, ...args); },
    get muted() { return muted; }, set muted(m) { muted = m; },
    NOTE,
  };
})();
