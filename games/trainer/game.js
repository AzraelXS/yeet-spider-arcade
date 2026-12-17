// Robot gym (trainer.html): runs the fly hunt's training envs (games/climb/env.js) in Web Workers and shows how it
// goes. The workers start from the page's own text (the /*WORKER*/ block build.py fills), so the page stays one file.
// Here a brain (engine/brain.js, games/climb/hunter.js) learns to hunt by copying: the scripted robot, or the
// player's own recorded hunts (recorder.js). It is then tried on the same seeded hunts as the scripted robot, kept
// on the home server (server.py /api/brains), and can be given to the Fly hunt's robots. Then it practises (RL:
// PPO, below): it hunts in every worker, rolling its actions, and a learner worker nudges it toward what caught flies,
// moving up the practice levels as it gets good at each. And it learns from the player's lessons in the Fly hunt
// (recorder.js ClimbLessons): when they took the wheel of its robot (copy that) and the moments before a treat (more
// of that). And from their picks on the brains page (which of two of its hunts was better): a small model of what
// they like, which practice can follow (a little). Each brain keeps a curve of its level as it learns (meta.curve,
// YS.Hunter.curve), for the brains page.
{
const $ = id => document.getElementById(id), ENV = YS.ENV, H = YS.HUNTER, N_IN = H.INPUTS, N_SENSES = YS.SENSES.size, N_OUT = H.ACT.length;
let brain = null; // the brain being taught or tried (YS.Brain.save form), and its name once kept
const withBrain = m => m.policy === 'brain' ? { ...m, brain } : m;
const blob = URL.createObjectURL(new Blob([$('worker').textContent], { type: 'text/javascript' }));
ENV.LEVELS.forEach((l, i) => $('level').append(new Option(`${i + 1}: ${l.name}`, i))); // (levels are counted from 1 on screen, 0 in code)
$('level').value = String(ENV.LEVELS.length - 1);
$('workers').value = String(Math.max(1, (navigator.hardwareConcurrency || 4) - 1));

const SHOW = [
  ['decisions/s', s => fmt(s.rate)], ['× real time', s => fmt(s.simX)], ['sim time', s => hours(s.simSecs)],
  ['hunts', s => fmt(s.episodes)], ['flies a minute', s => s.epSecs ? (s.caught / s.epSecs * 60).toFixed(2) : '–'], ['minutes a hunt', s => s.episodes ? (s.epSecs / s.episodes / 60).toFixed(1) : '–'],
  ['golden flies', s => fmt(s.gold)], ['leaps', s => fmt(s.leaps)], ['long falls', s => fmt(s.falls)],
  ['ran out of energy', s => s.episodes ? Math.round(100 * s.starved / s.episodes) + '%' : '–'],
  ['flung by the fan', s => fmt(s.flings)], ['switch flips', s => fmt(s.flips)],
];
const fmt = x => x >= 1e6 ? (x / 1e6).toFixed(2) + 'M' : x >= 1e4 ? (x / 1e3).toFixed(1) + 'k' : String(Math.round(x));
const hours = s => s >= 3600 ? (s / 3600).toFixed(2) + ' h' : (s / 60).toFixed(1) + ' min';
$('stats').innerHTML = SHOW.map(([k]) => `<div class="stat"><span>${k}</span><strong>–</strong></div>`).join('');
const cells = [...$('stats').querySelectorAll('strong')];

let pool = [], tot = null, t0 = 0, recent = [];
function show() {
  const now = performance.now(); recent = recent.filter(r => now - r.at < 2000);
  const span = recent.length ? (now - Math.min(...recent.map(r => r.at))) / 1000 || 1 : 1;
  const rate = recent.reduce((a, r) => a + r.decisions, 0) / Math.max(span, 0.5);
  const s = { ...tot, rate, simX: rate * ENV.DT * ENV.REPEAT };
  SHOW.forEach(([, f], i) => { cells[i].textContent = f(s); });
}
function start() {
  stop();
  const n = Math.max(1, Math.min(32, +$('workers').value || 1)), envs = Math.max(1, Math.min(64, +$('envs').value || 8));
  tot = { decisions: 0, simSecs: 0, episodes: 0, epSecs: 0, caught: 0, gold: 0, falls: 0, flings: 0, flips: 0, starved: 0, leaps: 0 };
  t0 = performance.now(); recent = [];
  for (let i = 0; i < n; i++) {
    const w = new Worker(blob);
    w.onmessage = ({ data: m }) => { if (m.t !== 'stats') return; for (const k in tot) tot[k] += m[k]; recent.push({ at: performance.now(), decisions: m.decisions }); };
    w.onerror = e => { console.error(e.message); stop(); $('go').textContent = 'Start'; };
    w.postMessage(withBrain({ t: 'run', envs, level: +$('level').value, policy: $('policy').value, seed: 1000 * i + 1 }));
    pool.push(w);
  }
  timer = setInterval(show, 500);
}
let timer = 0;
function stop() { for (const w of pool) w.terminate(); pool = []; clearInterval(timer); if (tot) show(); }
$('go').onclick = () => { if (pool.length) { stop(); $('go').textContent = 'Start'; } else { start(); $('go').textContent = 'Stop'; } };

// the same seed, in two workers of their own: every observation and reward must come out the same
function checkOnce(m) {
  return new Promise((ok, no) => { const w = new Worker(blob); w.onmessage = ({ data }) => { w.terminate(); ok(data); }; w.onerror = e => { w.terminate(); no(e.message); }; w.postMessage(withBrain({ t: 'check', ...m })); });
}
async function check(m) {
  const [a, b] = await Promise.all([checkOnce(m), checkOnce(m)]);
  return { same: a.hash === b.hash, a, b };
}
$('check').onclick = async () => {
  const m = { seed: +$('seed').value | 0, steps: Math.max(1, +$('steps').value | 0), level: +$('level').value, policy: $('policy').value };
  $('checked').textContent = 'Running…';
  try {
    const r = await check(m), out = $('checked');
    out.innerHTML = '';
    const v = document.createElement('div'); v.className = r.same ? 'ok' : 'bad'; v.textContent = r.same ? 'The same, every step.' : 'They came out different!';
    out.append(v, `Hash ${r.a.hash} and ${r.b.hash} · ${r.a.steps} decisions · ${r.a.caught} flies · reward ${r.a.reward}`);
  } catch (e) { $('checked').textContent = 'A worker failed: ' + e; }
};
// a seeded evaluation: whole hunts from seeds 1..n at a level, shared out between workers. Same seeds, same hunts:
// the way to compare one brain with another. -> {level, policy, hunts: [...], flies a minute, ...}
// sample: the brain rolls its actions (as in practice) instead of always taking the likeliest
function bench({ level = ENV.LEVELS.length - 1, policy = 'scripted', hunts = 28, workers = +$('workers').value || 4, sample = false } = {}) {
  const seeds = Array.from({ length: hunts }, (_, i) => i + 1), out = [];
  return new Promise((ok, no) => {
    const ws = [];
    for (let i = 0; i < Math.min(workers, hunts); i++) {
      const w = new Worker(blob); ws.push(w);
      w.onmessage = ({ data: m }) => {
        if (m.t !== 'hunt') return;
        out.push(m);
        if (out.length < hunts) return;
        ws.forEach(x => x.terminate());
        const sum = k => out.reduce((a, h) => a + h[k], 0), secs = sum('secs');
        out.sort((a, b) => a.seed - b.seed);
        ok({ level, policy, hunts: out.length, perMin: +(sum('caught') / secs * 60).toFixed(2), minutes: +(secs / out.length / 60).toFixed(2),
          starved: +(out.filter(h => h.starved).length / out.length).toFixed(2), reward: +(sum('reward') / out.length).toFixed(2),
          gold: sum('gold'), falls: sum('falls'), flings: sum('flings'), flips: sum('flips'), leaps: sum('leaps'), pounces: sum('pounces'),
          // fidgeting, a minute: leaps at nothing (no instinct took them), webs and lines glued, radians turned with no fly in front
          wild: +(sum('wild') / secs * 60).toFixed(2), webs: +(sum('webs') / secs * 60).toFixed(2), turn: +(sum('turn') / secs * 60).toFixed(1), each: out });
      };
      w.onerror = e => { ws.forEach(x => x.terminate()); no(e.message); };
      w.postMessage(withBrain({ t: 'bench', seeds: seeds.filter((_, k) => k % Math.min(workers, hunts) === i), level, policy, sample }));
    }
  });
}

// ---- teaching a brain by copying ----
const workerCount = () => Math.max(1, Math.min(32, +$('workers').value || 1));
const LEVELS = [0, 1, 2, 3, 0, 2, 3, 4, 5, 6, 7, 8, 9, 9, 10, 11, 12, 13]; // the scripted robot is at its best on the easy ones: more of those (and the walls twice: a swing is a few moments in a long wait; and the web bridges, since it walks them, 2026-12-16)
// the scripted robot hunting, in every worker at once: -> [{obs, tgt, n}], one per worker (each covers every level)
function gatherScripted(total, how = { t: 'gather' }, salt = 0) {
  const W = workerCount(), each = Math.ceil(total / W);
  return Promise.all(Array.from({ length: W }, (_, i) => new Promise((ok, no) => {
    const w = new Worker(blob);
    w.onmessage = ({ data: m }) => { if (m.t === 'gathered') { w.terminate(); ok(m); } };
    w.onerror = e => { w.terminate(); no(e.message); };
    w.postMessage({ ...how, decisions: each, levels: how.levels || LEVELS, seeds: Array.from({ length: 8 }, (_, k) => 100000 + salt * 10000 + i * 100 + k) });
  })));
}
const HOW_TO_RECORD = 'To record your hunts: in the Wardrobe, log in, open your player box and switch on \u201cTeach the robot spiders\u201d. Then hunt in the Fly hunt on your own (a scripted robot along is fine; a brain\u2019s robot or friends stop it). A red dot by the status says it\u2019s recording. A minute or two is a start; ten or more is better.';
// the player's own recorded hunts (recorder.js): what the spider sensed, then what the player did over the next tenth
const readTakes = async () => {
  const list = await fetch('/api/recordings/takes').then(r => r.ok ? r.json() : Promise.reject(new Error('no recordings here')));
  const out = [];
  for (const { take } of list.takes) {
    const text = await fetch('/api/recordings/take?id=' + take).then(r => r.text());
    out.push(text.trim().split('\n').map(l => JSON.parse(l)).filter(p => p.samples && p.layout <= N_SENSES).sort((a, b) => a.part - b.part));
  }
  return out;
};
async function gatherMine() {
  const out = [];
  for (const parts of (await readTakes()).filter(ps => ps.length && !ps[0].bot)) { // the player's own spider (not lessons)
    const senses = parts.flatMap(p => YS.ClimbReplay.senses(p)), acts = parts.flatMap(p => p.samples.acts);
    const n = Math.max(0, senses.length - 1), obs = new Float32Array(n * N_IN), tgt = new Float32Array(n * N_OUT);
    const mind = YS.Hunter.mind(); // the memory as the brain would have had it: what the player did, a tenth ago
    for (let i = 0; i < n; i++) { obs.set(mind.see(senses[i]), i * N_IN); tgt.set(YS.Hunter.target(acts[i + 1]), i * N_OUT); mind.did(acts[i + 1]); }
    if (n) out.push({ obs, tgt, n });
  }
  return out;
}
// lessons from the Fly hunt: a robot friend's tenths, each marked with who steered it and whether a treat landed.
// The examples: what the player did at the wheel (copied 3 times over), what the robot did in the 2 s before a treat
// (twice), and the rest of the time (once: so learning the rest doesn't wipe out how it already hunts). Treats come at
// most one every 10 s, so the moments they credit stay a small share. With `self` (the brain about to learn), the rest
// of the time is what that brain would do there, not what the robot did: a take doesn't say which brain was hunting,
// and copying another (an older, weaker one) is what wrecked a top brain (level 7.99 to 2.93 on 2 min of lessons:
// docs/ai-player-plan.md). -> {chunks, her, treats, treated, secs, takes}
const WHO = YS.ClimbLessons.WHO, TREAT = YS.ClimbLessons.TREAT, TREAT_BACK = 20;
async function gatherLessons(only, self) { // only(take id): which lesson takes to use (all, without it)
  const chunks = [], takes = []; let her = 0, treats = 0, treated = 0, secs = 0;
  for (const parts of (await readTakes()).filter(ps => ps.length && ps[0].bot && !ps[0].pick && (!only || only(ps[0].take)))) { // (not picks)
    takes.push(parts[0].take);
    const senses = parts.flatMap(p => YS.ClimbReplay.senses(p)), acts = parts.flatMap(p => p.samples.acts), n = Math.max(0, senses.length - 1);
    secs += senses.length / 10;
    const good = new Uint8Array(acts.length);
    for (let k = 0; k < acts.length; k++) if (acts[k][TREAT]) { treats++; for (let j = Math.max(0, k - TREAT_BACK); j <= k; j++) good[j] = 1; }
    const reps = []; let m = 0;
    for (let i = 0; i < n; i++) { const a = acts[i + 1], r = a[WHO] === 2 ? 3 : good[i + 1] ? 2 : 1; reps.push(r); m += r; if (a[WHO] === 2) her++; else if (good[i + 1]) treated++; }
    const obs = new Float32Array(m * N_IN), tgt = new Float32Array(m * N_OUT), mind = YS.Hunter.mind();
    let o = 0;
    for (let i = 0; i < n; i++) {
      const x = mind.see(senses[i]), t = self && reps[i] === 1 ? itself(self, x) : YS.Hunter.target(acts[i + 1]);
      for (let r = 0; r < reps[i]; r++, o++) { obs.set(x, o * N_IN); tgt.set(t, o * N_OUT); }
      mind.did(acts[i + 1]);
    }
    if (m) chunks.push(...split({ obs, tgt, n: m }, 8));
  }
  return { chunks, her, treats, treated, secs, takes };
}
// what a brain would say for these inputs, as a target to copy (the numbers, and the odds of each yes/no)
function itself(net, x) {
  const o = YS.Brain.forward(net, x), t = new Float32Array(N_OUT);
  for (let i = 0; i < N_OUT; i++) t[i] = i < H.CONT ? Math.max(-1, Math.min(1, o[i])) : 1 / (1 + Math.exp(-o[i]));
  return t;
}
// Learning from lessons can make a brain worse (a few minutes of driving against millions of practised decisions), so
// it is measured before and after, and if it got worse the brain stays as it was (kept: false)
async function learnLessons(opt = {}) {
  if (!(brain && brain.meta && brain.meta.memory)) throw new Error('Open the brain that went to the Fly hunt first (below, under Brains).');
  $('lgo').disabled = true;
  try {
    say('lessonsout', 'Reading the lessons…');
    const L = await gatherLessons(opt.only, YS.Brain.load(brain)), set = joinSets([L.chunks]);
    if (!L.her && !L.treats) throw new Error(L.secs ? `${Math.round(L.secs / 60)} min of lessons, but no driving or treats in them yet.` : 'No lessons yet: in the Fly hunt (recordings on), bring the brain’s robot, drive it or give it treats.');
    const head = `${(L.secs / 60).toFixed(1)} min of lessons: ${(L.her / 10).toFixed(0)} s at the wheel, ${L.treats} treats (${(L.treated / 10).toFixed(0)} s of good moments before them).`;
    say('lessonsout', head + ' Measuring how it hunts first…');
    const before = await measure(), was = brain, wasName = brainName;
    say('lessonsout', head + ` Learning from ${set.n} examples…`);
    // gently: a few minutes of lessons against millions of practised decisions. 3 rounds at 3e-4 took a top brain from level
    // 7.99 to 1.93 (even copying itself between her moments); 1 round at 1e-4 left it at 7.99
    const meta = brain.meta, r = await trainIn(set, { epochs: opt.epochs || Math.max(1, +$('lepochs').value || 1), init: brain, seed: 3, lr: opt.lr || 1e-4, from: 'lessons', batch: 64 });
    brain = r.brain; brain.meta = { ...brain.meta, std: meta.std, level: meta.level, steps: meta.steps, lessons: (meta.lessons || 0) + L.her + L.treated };
    brainName = null; brainReady();
    say('lessonsout', head + '\nIt learned from them. Measuring its level…');
    const after = await grow('lessons');
    if (after.skill < before.skill - 0.05) { // worse: back to how it was
      brain = was; brainName = wasName; brainReady();
      say('lessonsout', head + `\nThey made it hunt worse (level ${before.skill.toFixed(2)} to ${after.skill.toFixed(2)}), so it stays as it was.`);
      return { ...L, n: set.n, heads: r.heads, kept: false, before: before.skill, after: after.skill };
    }
    snapshot(brain, 'lessons', lastSkill(), brain.meta.steps);
    say('lessonsout', head + `\nIt learned from them: it now measures level ${YS.Hunter.curve.points(brain.meta).pop().skill.toFixed(2)}. Try it below, keep it under a name, and pick it for the Fly hunt again.`);
    return { ...L, n: set.n, heads: r.heads, kept: true, before: before.skill, after: after.skill };
  } catch (e) { say('lessonsout', e.message || String(e)); throw e; } finally { $('lgo').disabled = !brain; }
}
$('lgo').onclick = () => learnLessons().catch(() => {});
// chunks -> one set, the last chunks of each source kept for testing (what the brain never learns from)
function joinSets(sources) {
  const learn = [], test = [];
  for (const chunks of sources) { if (!chunks.length) continue; const k = Math.max(1, Math.round(chunks.length / 8)); learn.push(...chunks.slice(0, chunks.length - k)); test.push(...chunks.slice(chunks.length - k)); }
  const all = [...learn, ...test], n = all.reduce((a, c) => a + c.n, 0);
  const obs = new Float32Array(n * N_IN), tgt = new Float32Array(n * N_OUT);
  let o = 0; for (const c of all) { obs.set(c.obs.subarray(0, c.n * N_IN), o * N_IN); tgt.set(c.tgt.subarray(0, c.n * N_OUT), o * N_OUT); o += c.n; }
  return { obs, tgt, n, test: test.reduce((a, c) => a + c.n, 0) };
}
// a recorded take splits into chunks too, so its later minutes can be the test
const split = (c, k) => { const out = [], step = Math.ceil(c.n / k); for (let i = 0; i < c.n; i += step) { const m = Math.min(step, c.n - i); out.push({ obs: c.obs.subarray(i * N_IN, (i + m) * N_IN), tgt: c.tgt.subarray(i * N_OUT, (i + m) * N_OUT), n: m }); } return out; };

const say = (id, text) => { $(id).textContent = text; };
function drawCurve(eps) {
  const c = $('curve'), g = c.getContext('2d'), W = c.width, Hh = c.height; c.hidden = false;
  g.clearRect(0, 0, W, Hh);
  const max = Math.max(...eps.flatMap(e => [e.train, e.test])) * 1.1, min = 0, n = Math.max(2, eps.length);
  const x = i => 40 + (W - 60) * i / (n - 1), y = v => Hh - 20 - (Hh - 35) * (v - min) / (max - min);
  g.font = '12px system-ui'; g.fillStyle = '#a3b3c5'; g.fillText('loss', 4, 14); g.fillText('round ' + eps.length, W - 70, Hh - 4);
  for (const [k, col] of [['train', '#ff761a'], ['test', '#59ffeb']]) {
    g.strokeStyle = col; g.lineWidth = 2; g.beginPath();
    eps.forEach((e, i) => { i ? g.lineTo(x(i), y(e[k])) : g.moveTo(x(i), y(e[k])); }); g.stroke();
    g.fillStyle = col; g.fillText(k === 'train' ? 'learning from' : 'never seen', W - 160 + (k === 'test' ? 80 : 0) - 80, 14);
  }
}
const NAMES = { x: 'walk sideways', y: 'walk ahead', yaw: 'turn', pitch: 'look up/down', sneak: 'sneak', leap: 'leap (held)', glue: 'web', snip: 'snip', light: 'light switch', fan: 'fan switch' };
const pc = v => v == null ? '–' : Math.round(100 * v) + '%';
function showHeads(heads) {
  const t = $('heads'); t.hidden = false;
  t.innerHTML = '<tr><th>control</th><th>copies it</th><th>brain does it</th><th>it was done</th><th></th></tr>' + heads.map(h => h.r2 !== undefined
    ? `<tr><td>${NAMES[h.k]}</td><td>R² ${h.r2.toFixed(2)}</td><td>${h.brain.toFixed(2)} on average</td><td>${h.real.toFixed(2)}</td><td>off by ${h.err.toFixed(2)}</td></tr>`
    : `<tr><td>${NAMES[h.k]}</td><td>${pc(h.acc)} right</td><td>${pc(h.brain)} of the time</td><td>${pc(h.real)}</td><td>${h.caught == null ? '' : 'does it ' + pc(h.caught) + ' of the times it should'}</td></tr>`).join('');
}
function trainIn(set, opt) {
  return new Promise((ok, no) => {
    const w = new Worker(blob), eps = [];
    w.onmessage = ({ data: m }) => {
      if (m.t === 'epoch') { eps.push(m); drawCurve(eps); showHeads(m.heads); say('teachout', `Round ${m.epoch} of ${opt.epochs}: loss ${m.train.toFixed(3)} on what it learns from, ${m.test.toFixed(3)} on what it has never seen.`); }
      else if (m.t === 'brain') { w.terminate(); ok(m); }
    };
    w.onerror = e => { w.terminate(); no(e.message); };
    w.postMessage({ t: 'train', obs: set.obs, tgt: set.tgt, n: set.n, test: set.test / set.n, ...opt }, [set.obs.buffer, set.tgt.buffer]);
  });
}
async function teach(opt = {}) {
  const from = opt.from || $('from').value, examples = opt.examples || Math.max(1000, +$('examples').value || 60000);
  const epochs = opt.epochs || Math.max(1, +$('epochs').value || 6), size = +(opt.hidden || $('hidden').value);
  $('teachgo').disabled = true;
  try {
    const t0 = performance.now(), sources = [];
    if (from !== 'mine') { say('teachout', `Watching the scripted robot hunt (${examples} decisions)…`); sources.push(await gatherScripted(examples)); }
    if (from !== 'scripted') {
      say('teachout', 'Reading your recorded hunts…'); const mine = await gatherMine();
      if (from === 'mine' && !mine.length) throw new Error(HOW_TO_RECORD);
      sources.push(mine.flatMap(c => split(c, 8)));
    }
    const set = joinSets(sources);
    if (set.n < 200) throw new Error('Not enough to learn from yet. ' + HOW_TO_RECORD);
    say('teachout', `${set.n} examples (${set.test} kept back to test). Teaching…`);
    ckpts = []; snapshot(YS.Hunter.create(opt.seed || 1, [size, size]), 'copied', 0, 0); // where it starts: random
    let r = await trainIn(set, { epochs, hidden: [size, size], seed: opt.seed || 1, lr: 1e-3, from, batch: 64 });
    brain = r.brain; brainName = null; snapshot(brain, 'copied', 0, 0);
    // DAgger: the brain hunts and the scripted robot says what it would have done in each place it gets to; those go
    // with the rest, and the brain carries on learning. It learns to get back on track from its own mistakes
    // Each coached hunt (on the same seeds every time) also shows how well that brain hunts: the best one is kept
    const coached = opt.coached ?? Math.max(0, +$('coached').value || 0), rounds = [];
    let best = null;
    if (from !== 'mine') for (let k = 1; k <= coached + 1; k++) {
      const last = k > coached;
      say('teachout', last ? 'Seeing how the last one hunts…' : `Coached hunt ${k} of ${coached}: the brain hunts, the robot says what it would have done…`);
      const got = await gatherScripted(Math.round(examples / 2), { t: 'coach', brain }, 1);
      const caught = got.reduce((a, c) => a + c.caught, 0), secs = got.reduce((a, c) => a + c.secs, 0), perMin = +(caught / secs * 60).toFixed(2);
      rounds.push(perMin);
      if (!best || perMin > best.perMin) best = { perMin, r, k };
      if (last) break;
      sources.push(got);
      const all = joinSets(sources);
      say('teachout', `Coached hunt ${k} of ${coached}: it caught ${perMin} flies a minute. Learning from ${all.n} examples…`);
      r = await trainIn(all, { epochs: Math.max(2, Math.round(epochs / 2)), init: brain, seed: k + 1, lr: 5e-4, from, batch: 64 });
      brain = r.brain; snapshot(brain, 'copied', 0, 0);
    }
    if (best) { r = best.r; brain = r.brain; r.best = best.k - 1; }
    r.coached = rounds;
    showHeads(r.heads);
    say('teachout', 'Measuring its level…');
    if (best) ckpts = ckpts.slice(0, best.k + 1); // (the snapshots after the one kept are of brains it didn't keep)
    await grow('copied');
    ckpts[ckpts.length - 1].skill = Math.round(lastSkill() * 100);
    say('teachout', $('teachout').textContent + (rounds.length ? `\nHunting on its own (all the levels) it caught ${rounds.join(', ')} flies a minute after 0${rounds.slice(1).map((_, i) => ', ' + (i + 1)).join('')} coached hunts: kept the one after ${r.best}.` : '') + `\nDone in ${((performance.now() - t0) / 1000).toFixed(0)} s: a brain of ${YS.Brain.count(YS.Brain.load(brain))} numbers. Try it below.`);
    brainReady();
    return r;
  } catch (e) { say('teachout', 'It didn’t work: ' + (e.message || e)); throw e; } finally { $('teachgo').disabled = false; }
}
$('teachgo').onclick = () => teach().catch(() => {});
function brainReady() {
  const o = $('policy').querySelector('option[value=brain]'); o.disabled = !brain; o.textContent = brain ? 'The brain' + (brainName ? ` (${brainName})` : '') : 'The brain (teach one first)';
  $('trygo').disabled = $('suitego').disabled = $('bsave').disabled = $('bdown').disabled = !brain;
  $('lgo').disabled = !(brain && brain.meta && brain.meta.memory);
  $('growgo').disabled = !brain || !!practising || !YS.Hunter.canGrow(brain);
  $('growgo').title = brain && !YS.Hunter.canGrow(brain) ? `It has grown as big as a kept brain can be (${YS.HUNTER.WIDEST} neurons a layer)` : '32 more neurons in each thinking layer, now (up to 192). It hunts just as before until it practises';
  $('pgo').disabled = !(brain && brain.meta && brain.meta.memory) && !practising;
  $('pgo').title = brain && !(brain.meta && brain.meta.memory) ? 'This brain has no memory (it was taught before practice came in): teach a new one' : '';
}

// ---- a brain's level, measured: hunts at each level from the first, until it isn't good enough there to move on
// (what practice needs to move up, ENV.CURRICULUM). Then its curve gets a point (YS.Hunter.curve) ----
async function measure(hunts = 12) {
  for (let L = 0; L < ENV.LEVELS.length; L++) {
    const r = await bench({ level: L, policy: 'brain', hunts }), need = ENV.CURRICULUM[L];
    if (need === undefined || r.perMin < need) return { level: L, perMin: r.perMin, skill: YS.ClimbEnv.skill(L, r.perMin) };
  }
}
// before a Train: has it slipped on a level below where it is? (a change to the game can do that: new eyes, say)
// A few hunts each, its own way, from the first; one it falls short on gets more hunts before it counts, so a bad
// run of luck doesn't send it back, and it counts only when clearly short (under SLIP of the bar): a brain that
// passed level 12 caught 5.8 flies a minute on level 1, whose bar is 6, and was sent back to the start for it.
// -> the lowest level it fails, or `upTo` if none
const RECHECK = { hunts: 8, more: 16 }, SLIP = 0.75;
async function slipped(upTo, onLevel) {
  for (let L = 0; L < upTo; L++) {
    const need = ENV.CURRICULUM[L]; if (need === undefined) return L;
    if (onLevel) onLevel(L);
    const a = await bench({ level: L, policy: 'brain', hunts: RECHECK.hunts });
    if (a.perMin >= need) continue;
    const b = await bench({ level: L, policy: 'brain', hunts: RECHECK.more });
    if ((a.perMin * a.hunts * a.minutes + b.perMin * b.hunts * b.minutes) / (a.hunts * a.minutes + b.hunts * b.minutes) < need * SLIP) return L;
  }
  return upTo;
}
async function grow(how) {
  const m = await measure();
  brain.meta = YS.Hunter.curve.add({ ...brain.meta, level: m.level, rounds: (brain.meta.rounds || 0) + 1 }, brain.meta.steps || 0, m.skill, how);
  brainReady();
  return m;
}

// ---- snapshots of the brain as it learns (the brain view's time-lapse, on the brains page): its numbers squeezed to
// a byte each (YS.Brain.squeeze), with how far it had got. At most CKPTS: past that, every other older one goes (the
// first, its random start, and the newest stay). Sent with the brain when it's kept; read back when it's opened ----
const CKPTS = 24;
let ckpts = []; // {v, sizes, q, scales, steps, skill (x 100), how (YS.Hunter.curve.HOW index)}
function snapshot(net, how, skill, steps) {
  const c = YS.Brain.squeeze(net.layers ? net : YS.Brain.load(net));
  ckpts.push({ ...c, steps: Math.round(steps || 0), skill: Math.max(0, Math.round((skill || 0) * 100)), how: Math.max(0, YS.Hunter.curve.HOW.indexOf(how)) });
  if (ckpts.length > CKPTS) ckpts = ckpts.filter((c, i) => i === 0 || i === ckpts.length - 1 || i % 2 === 1 || c.how === 4); // (and the growings)
}
const lastSkill = () => { const p = YS.Hunter.curve.points(brain.meta || {}); return p.length ? p[p.length - 1].skill : 0; };

// ---- growing (YS.Hunter.grow, Net2Net): more neurons in each thinking layer, each starting as a copy of one already
// there, so it hunts just as before; practice then teaches the new ones something of their own. Practice grows it by
// itself when it's stuck: GROW_AFTER lessons at a level with no real gain there (and as long since it last grew) ----
const GROW_AFTER = 40, OWN_EVERY = 10, OWN_HUNTS = 14;
const LR_END = 1 / 3, BEST_HUNTS = 28, JUDGE_MS = 60000, JUDGE_EVERY = 8 * 60000; // (practise: the step size turned down to a third, and its best kept)
const SHOW_AFTER = 10; // hunts finished at a level before practice shows its flies a minute there (see practise)
function growBrain(json, steps, seed) {
  const net = YS.Brain.load(json), before = net.sizes.slice(1, -1).join(' × ');
  if (!YS.Hunter.grow(net, YS.HUNTER.GROW, seed)) return null;
  const skill = lastSkill();
  net.meta = YS.Hunter.curve.add({ ...net.meta }, steps, skill, 'grew');
  const out = YS.Brain.save(net, net.meta);
  snapshot(out, 'grew', skill, steps);
  return { brain: out, text: `It grew: ${before} \u2192 ${net.sizes.slice(1, -1).join(' \u00d7 ')} neurons.` };
}
$('growgo').onclick = () => {
  if (!brain || practising) return;
  const g = growBrain(brain, brain.meta.steps || 0, (brain.meta.grew || 0) + 1);
  if (!g) return;
  brain = g.brain; brainName = null; brainReady(); say('practiceout', g.text + ' It hunts just as before; practise it to put the new neurons to use.');
};

// ---- what the player likes: their picks on the brains page (two clips of a brain hunting; which was better). A
// small model learns to score a spider's decisions so the clips they picked score higher (worker.js prefs); practice
// can then add a little for what it scores well (at most PREF_K a decision, either way: 1.8 a minute, a fly or two) ----
const PREF_K = 0.003;
let likes = null; // {model, n, acc, testAcc, tested}
async function gatherPicks() {
  const F = N_SENSES + N_OUT, pairs = [];
  for (const parts of (await readTakes()).filter(ps => ps.length && ps[0].pick)) {
    const p = parts[0], senses = YS.ClimbReplay.senses(p), acts = p.samples.acts, [which, na] = p.pick, nb = senses.length - na;
    if (na < 5 || nb < 5) continue;
    const rows = (from, n) => { const out = new Float32Array(n * F); for (let i = 0; i < n; i++) { out.set(senses[from + i], i * F); out.set(YS.Hunter.target(acts[from + i]), i * F + N_SENSES); } return out; };
    pairs.push({ a: rows(0, na), na, b: rows(na, nb), nb, y: which === 1 ? 1 : which === 2 ? 0 : 0.5 });
  }
  return pairs;
}
async function learnPicks(opt = {}) {
  $('kgo').disabled = true;
  try {
    say('picksout', 'Reading your picks…');
    const pairs = await gatherPicks(), decided = pairs.filter(p => p.y !== 0.5).length;
    if (decided < 3) throw new Error(pairs.length ? `${pairs.length} picks so far, ${decided} of them not “the same”: pick a few more on the brains page.` : 'No picks yet: on the brains page (recordings on), press “Which hunt was better?”.');
    say('picksout', `Learning from ${pairs.length} picks…`);
    const w = new Worker(blob);
    const r = await ask(w, { t: 'prefs', pairs, epochs: opt.epochs || 20, seed: opt.seed || 1 }, pairs.flatMap(p => [p.a.buffer, p.b.buffer])); w.terminate();
    likes = { model: r.model, n: r.n, acc: r.acc, testAcc: r.testAcc, tested: r.tested };
    say('picksout', `${r.n} picks (${decided} with a winner). It agrees with ${pc(r.acc)} of the picks it learned from` + (r.tested ? `, and ${pc(r.testAcc)} of ${r.tested} it never saw` : ' (with 10 or more, it keeps some back to test)') + '. Practice can follow it now (tick “Follow my picks”).');
    return likes;
  } catch (e) { say('picksout', e.message || String(e)); throw e; } finally { $('kgo').disabled = false; }
}
$('kgo').onclick = () => learnPicks().catch(() => {});

// ---- practice (RL): PPO with a curriculum ----
// Each lesson: every worker plays its hunts on (rolling each action from the brain's odds) for `steps` decisions,
// mostly at the curriculum's level and now and then a lower one (most often those it is weakest on: review); then
// the learner nudges the brain toward the actions that did better than expected (and away from the others), but never far in one go (PPO's clip), and a second
// brain learns what each moment is worth (to tell better from worse). For the first lessons it also keeps copying
// the scripted robot a little. When it catches enough flies a minute at a level, it moves up.
const VALUE = [64, 64], CKPT_EVERY = 10; // a snapshot every 10 lessons
let practising = null;
const ask = (w, m, tr) => new Promise((ok, no) => { w.onmessage = ({ data }) => ok(data); w.onerror = e => no(e.message); w.postMessage(m, tr || []); });
// the practice chart: a line for each level it has hunted, flies a minute there (its last 40 hunts). The level it is
// practising is drawn thick and bright, the easier ones (review) thin and faint behind it; each line ends with its
// level's number, nudged apart where they would overlap. A colour of its own for each level (a hue round the wheel,
// a golden angle on from the last, so neighbouring levels look nothing alike)
const levelColour = (L, a = 1) => `hsla(${Math.round(L * 137.5 + 175) % 360}, 90%, ${L % 2 ? 68 : 60}%, ${a})`;
function drawPractice(hist) {
  const c = $('pcurve'), g = c.getContext('2d'), W = c.width, Hh = c.height; c.hidden = false;
  g.clearRect(0, 0, W, Hh);
  const max = Math.max(2, ...hist.flatMap(h => Object.values(h.perMin))) * 1.1, n = Math.max(2, hist.length);
  const left = 34, right = W - 104, top = 24, bottom = Hh - 18;
  const x = i => left + (right - left) * i / (n - 1), y = v => bottom - (bottom - top) * v / max;
  const now = hist.length ? hist[hist.length - 1].level : 0;
  g.font = '12px system-ui'; g.textBaseline = 'alphabetic';
  // a few flies-a-minute marks, faint
  const stepV = max > 12 ? 4 : max > 6 ? 2 : max > 3 ? 1 : 0.5;
  g.strokeStyle = '#ffffff14'; g.fillStyle = '#7c8a9a'; g.lineWidth = 1; g.textAlign = 'right';
  for (let v = 0; v < max; v += stepV) { g.beginPath(); g.moveTo(left, y(v)); g.lineTo(right, y(v)); g.stroke(); g.fillText(String(v), left - 5, y(v) + 4); }
  g.textAlign = 'left'; g.fillStyle = '#a3b3c5';
  g.fillText(`flies a minute on each level: practising level ${now + 1} (thick), easier ones it reviews (faint)`, 4, 14);
  g.textAlign = 'right'; g.fillText('lesson ' + hist.length, right, Hh - 3); g.textAlign = 'left';
  for (const [i, h] of hist.entries()) if (h.up) { g.strokeStyle = '#ffffff40'; g.lineWidth = 1; g.beginPath(); g.moveTo(x(i), top); g.lineTo(x(i), bottom); g.stroke(); }
  const ends = [];
  const order = [...Array(ENV.LEVELS.length).keys()].filter(L => L !== now).concat(now); // the one it's practising on top
  for (const L of order) {
    const pts = hist.map((h, i) => [i, h.perMin[L]]).filter(p => p[1] !== undefined); if (!pts.length) continue;
    const mine = L === now;
    g.strokeStyle = levelColour(L, mine ? 1 : 0.55); g.lineWidth = mine ? 3.5 : 1.5; g.lineJoin = 'round'; g.beginPath();
    pts.forEach(([i, v], k) => { k ? g.lineTo(x(i), y(v)) : g.moveTo(x(i), y(v)); }); g.stroke();
    const v = pts[pts.length - 1][1];
    ends.push({ L, mine, y: y(v), text: mine ? `level ${L + 1}: ${v}` : `${L + 1}` });
  }
  // the labels at the right, in line order, pushed apart so none overlap (then the lot back up if they ran off the bottom)
  ends.sort((a, b) => a.y - b.y);
  const gap = 13;
  for (let k = 1; k < ends.length; k++) ends[k].y = Math.max(ends[k].y, ends[k - 1].y + gap);
  const over = ends.length ? ends[ends.length - 1].y - (Hh - 4) : 0;
  if (over > 0) for (const e of ends) e.y -= over;
  for (let k = ends.length - 2; k >= 0; k--) ends[k].y = Math.min(ends[k].y, ends[k + 1].y - gap);
  // a row of small numbers in one place is hard to tell apart: the faint ones side by side where they bunch up
  let col = 0;
  for (const [k, e] of ends.entries()) {
    col = !e.mine && k && !ends[k - 1].mine && ends[k].y - ends[k - 1].y <= gap + 0.5 ? col + 1 : 0;
    g.font = e.mine ? 'bold 13px system-ui' : '11px system-ui';
    g.fillStyle = levelColour(e.L, e.mine ? 1 : 0.85);
    g.fillText(e.text, right + 8 + (e.mine ? 0 : (col % 3) * 22), e.y + 4);
  }
}
// the easier levels' share of practice (a quarter of the hunts): mostly to the ones it is furthest below the goal on,
// by its last practice hunts there (a level not tried yet counts as far below); each keeps a little, so none is
// forgotten -> a weight for each level below `level`
const review = (lastHunts, level) => Array.from({ length: level }, (_, L) => {
  const hs = lastHunts[L] || [], need = ENV.CURRICULUM[L], secs = hs.reduce((a, h) => a + h.secs, 0);
  if (hs.length < 5 || !secs || !need) return 1.2;
  return 0.2 + Math.max(0, 1 - hs.reduce((a, h) => a + h.caught, 0) / secs * 60 / need);
});
async function practise(opt = {}) {
  if (practising) { practising.stop = true; return; }
  if (!(brain && brain.meta && brain.meta.memory)) throw new Error('Teach a brain first (one with a memory).');
  const W = workerCount(), envs = opt.envs || Math.max(1, +$('penvs').value || 8), steps = opt.steps || Math.max(16, +$('psteps').value || 128);
  // opt.minutes: practise for that long (from now; the lesson count is then no limit), not a set number of lessons:
  // how fast lessons go depends on the computer and the level (from some 15 a minute to under 4)
  const begun = performance.now(), until = opt.minutes ? begun + opt.minutes * 60000 : Infinity;
  const iters = opt.minutes ? Infinity : opt.iters || Math.max(1, +$('piters').value || 200), shape = opt.shape ?? +$('pshape').value;
  const P = practising = { stop: false, level: Math.min(ENV.LEVELS.length - 1, opt.level ?? +$('plevel').value), hist: [], steps: brain.meta.steps || 0, policy: brain, meta: { ...brain.meta, rounds: (brain.meta.rounds || 0) + 1 } };
  $('pgo').textContent = 'Stop practising'; $('pgo').disabled = false;
  const rollers = Array.from({ length: W }, () => new Worker(blob)), learner = new Worker(blob);
  if (opt.helpers ?? true) { // the rollers help the learner with each batch while it learns (worker.js, learn)
    const ch = rollers.map(() => new MessageChannel());
    rollers.forEach((w, i) => w.postMessage({ t: 'helper', port: ch[i].port1 }, [ch[i].port1]));
    learner.postMessage({ t: 'helpers', ports: ch.map(c => c.port2) }, ch.map(c => c.port2));
  }
  const out = t => say('practiceout', t);
  try {
    out('Watching the scripted robot hunt, to keep copying it a little at first…');
    const lessons = opt.lessons ?? $('plessons').checked, picks = opt.picks ?? $('ppicks').checked;
    if (picks && !likes) { out('Learning what you like from your picks…'); await learnPicks(); }
    if (picks && likes) P.meta.picks = Math.max(P.meta.picks || 0, likes.n);
    const prefK = picks && likes ? opt.prefK ?? PREF_K : 0;
    let bcSet = joinSets([await gatherScripted(opt.bc || 20000), ...(lessons ? [(await gatherLessons()).chunks] : [])]), bcFrom = 0, levelFrom = 0, coachedAt = -1, reload = false;
    const growing = opt.grow ?? $('pgrow').checked, growAfter = opt.growAfter || GROW_AFTER;
    let best = 0, bestAt = 0, grewAt = 0, ownAt = -OWN_EVERY; // its best at this level (its last 40 hunts) and when, for growing when stuck
    let policy = brain, value = YS.Brain.save(YS.Brain.create({ sizes: [N_IN, ...VALUE, 1], seed: 7 }));
    const lastHunts = {}; // the last hunts at each level, to see when to move up
    const t$ = $('its'); t$.hidden = false;
    t$.innerHTML = '<tr><th>lesson</th><th>level</th><th>flies a minute</th><th>ran out</th><th>hints a minute</th><th>falls · flings · flips a minute</th><th title="leaps at nothing (no instinct took them on) · webs and lines glued · radians turned with no fly in front">fidgets a minute: wild leaps · webs · turning</th><th>moved (KL)</th><th>clipped</th><th>widths</th><th>sure-ness</th></tr>';
    // the step size: each lesson's nudge, from LR down to a third of it by the last lesson. At one size for good, a
    // long Train peaked and then slid (1.45 flies a minute at level 13 down to 1.14 overnight): late lessons, as big
    // as the first, kept knocking it off what it had found
    const LR = opt.lr || 3e-4, stepSize = it => LR * (LR_END + (1 - LR_END) * Math.max(0, 1 - Math.max(it / iters, opt.minutes ? (performance.now() - begun) / (until - begun) : 0)));
    // its best: it hunts its own way at its level (BEST_HUNTS hunts, about a minute at level 13) before it practises,
    // every JUDGE_EVERY of practice (opt.bestEvery: every so many lessons instead) and at the end, and the best (highest
    // level, then most flies a minute there) is what practice hands back, not the last lesson's (opt.keepBest: false,
    // the last). Judging first means even a short Train never hands back worse than it began with. (Every 25 lessons,
    // at first: a 10-minute Train at level 13 is 19 lessons, so it judged nothing)
    const keepBest = opt.keepBest ?? true; let top = null, judged = null, judgedT = 0; // top: { brain, level, perMin, it }; judged: [lesson, flies a minute] of the last judging
    const judge = async it => {
      if (P.level < (top ? top.level : -1)) return;
      const r = await bench({ level: P.level, policy: 'brain', hunts: BEST_HUNTS });
      if (!top || P.level > top.level || r.perMin > top.perMin) top = { brain: JSON.parse(JSON.stringify(policy)), level: P.level, perMin: r.perMin, it };
      judged = [it, r.perMin]; judgedT = performance.now(); return r.perMin;
    };
    if (keepBest) { out('Seeing how it hunts before it practises…'); await judge(0); }
    const t0 = performance.now();
    for (let it = 1; it <= iters && !P.stop && performance.now() < until - (keepBest ? JUDGE_MS : 0); it++) { // (leaving time to judge its last self)
      const warm = it <= (opt.warm ?? 2); // the first lessons only teach the worth of things, so the nudges make sense
      const rolls = await Promise.all(rollers.map((w, i) => ask(w, { t: 'rollout', policy, value, envs, steps, level: P.level, mix: 0.25, mixW: review(lastHunts, P.level), seed: it * 1000 + i + (opt.seed || 0) * 1e6, gamma: 0.99, lam: 0.95, shape, pounce: opt.pounce, fidget: opt.fidget, still: opt.still, pref: prefK ? likes.model : undefined, prefK })));
      const hunts = rolls.flatMap(r => r.hunts), n = rolls.reduce((a, r) => a + r.n, 0);
      P.steps += warm ? 0 : n;
      for (const h of hunts) (lastHunts[h.level] = lastHunts[h.level] || []).push(h);
      for (const k in lastHunts) lastHunts[k] = lastHunts[k].slice(-40);
      const rate = hs => { const s = hs.reduce((a, h) => a + h.secs, 0); return s ? hs.reduce((a, h) => a + h.caught, 0) / s * 60 : 0; };
      const perMin = {}; for (const k in lastHunts) perMin[k] = +rate(lastHunts[k]).toFixed(2);
      // what it shows: its last 40 hunts there and the ones still going, so far. Finished hunts alone read low just
      // after it moves up: the first to end are the short ones where it starved (it read 0 on level 12 for 10 lessons
      // while catching 11 a minute). Nor the ones going alone: they all start together, and the start of a hunt, with a
      // fly sitting near, is its best part (12.6 a minute, falling to 6.4 as they went on). So nothing to show until
      // SHOW_AFTER have finished there. (Moving up, and the rest, go by finished hunts, as before)
      const going = rolls.flatMap(r => r.going || []), there = [...(lastHunts[P.level] || []), ...going.filter(h => h.level === P.level)];
      const here = (lastHunts[P.level] || []).length >= SHOW_AFTER ? +rate(there).toFixed(2) : null;
      if ((lastHunts[P.level] || []).length >= 20 && (perMin[P.level] || 0) > best * 1.1 + 0.05) { best = perMin[P.level]; bestAt = it; }
      // (kept even for a brain that hunts better than the robot: measured, it helps that brain too; see docs/ai-player-plan.md, after phase 10)
      const bcWeight = Math.max(0, 1 - (it - bcFrom) / (opt.bcLessons || 30)) * 0.5;
      const fresh = it === 1 || reload; reload = false;
      const L = await ask(learner, { t: 'learn', policy: fresh ? policy : undefined, value: fresh ? value : undefined, data: rolls, bc: bcSet || undefined, bcWeight, warm, clip: 0.2, epochs: 4, batch: 512, lr: stepSize(it), lrV: 1e-3, ent: 0.003, maxKl: 0.03, seed: it },
        rolls.flatMap(r => [r.X.buffer, r.raw.buffer, r.logp.buffer, r.adv.buffer, r.ret.buffer]));
      bcSet = null; // the learner keeps it
      policy = L.policy; value = L.value;
      // its curve: the level it's practising and how far on it is there (its last 40 hunts, once there are 20)
      if (!warm && (lastHunts[P.level] || []).length >= 20) YS.Hunter.curve.add(P.meta, P.steps, YS.ClimbEnv.skill(P.level, perMin[P.level]), prefK ? 'picks' : 'practised');
      policy.meta = { ...policy.meta, from: 'practice', level: P.level, steps: P.steps, curve: P.meta.curve, rounds: P.meta.rounds, ...(P.meta.picks ? { picks: P.meta.picks } : {}), ...(P.meta.lessons ? { lessons: P.meta.lessons } : {}) };
      P.policy = brain = policy; brainName = null; brainReady();
      if (!warm && it % CKPT_EVERY === 0) snapshot(policy, prefK ? 'picks' : 'practised', lastSkill(), P.steps);
      // the hack watch: what it is getting for things that aren't catching flies
      const mins = hunts.reduce((a, h) => a + h.secs, 0) / 60 || 1, sum = k => hunts.reduce((a, h) => a + h[k], 0);
      const idle = hunts.filter(h => !h.caught), idleShaped = idle.length ? idle.reduce((a, h) => a + h.shaped, 0) / idle.length : 0;
      const row = { it, level: P.level, perMin, here, done: (lastHunts[P.level] || []).length, starved: hunts.length ? sum('starved') / hunts.length : 0, shaped: sum('shaped') / mins, liked: sum('liked') / mins, falls: sum('falls') / mins, leaps: sum('leaps') / mins, pounces: sum('pounces') / mins, flings: sum('flings') / mins, flips: sum('flips') / mins, wild: sum('wild') / mins, webs: sum('webs') / mins, turn: sum('turn') / mins, idleShaped, ...L, hunts: hunts.length };
      // up a level, when it is good enough at this one (and has played enough hunts there to tell)
      // Its practice hunts roll their actions (a wobble on every walk and look, and coin tosses for the buttons), and
      // hunt worse than it does for real (the Fly hunt plays its likelier choices): at level 2 it caught 0.3 flies a
      // minute rolling and 0.65 for real. So once it is halfway there, every OWN_EVERY lessons it also hunts its own
      // way, on OWN_HUNTS set hunts, and that counts too. Climbing back through levels it passed before (opt.back: the
      // level it had reached), it hunts its own way straight away and every OWN_EVERY lessons after, however it rolls: a leap-happy brain can
      // catch nothing rolling (every leap a coin toss) and plenty for real, and would never get to show it
      const need = ENV.CURRICULUM[P.level], enough = (lastHunts[P.level] || []).length >= 20;
      // (the top level has a goal too, for the curve, but there's nowhere above it to go: it once went "up to level 13",
      // a level that isn't there, which played as level 12 under the wrong number)
      const atTop = P.level >= Math.min(ENV.LEVELS.length - 1, opt.top ?? Infinity); // (opt.top: a lower top, to compare with)
      let up = need !== undefined && enough && perMin[P.level] >= need;
      const again = P.level < (opt.back || 0); // (and needn't wait for 20 rolled hunts first)
      if (need !== undefined && !up && !warm && (again || enough && perMin[P.level] >= need / 2) && it - ownAt >= OWN_EVERY) {
        ownAt = it; const own = await bench({ level: P.level, policy: 'brain', hunts: OWN_HUNTS });
        row.own = own.perMin; up = own.perMin >= need;
      }
      if (atTop) up = false; // (its own way is still measured there, and shown)
      if (up) { P.level++; row.up = true; lastHunts[P.level] = []; levelFrom = it; best = 0; bestAt = it; ownAt = -OWN_EVERY; }
      // stuck, and growing is on: more neurons (it hunts just as before), and the learner starts again from the grown brain
      else if (growing && !warm && (lastHunts[P.level] || []).length >= 20 && it - Math.max(levelFrom, bestAt, grewAt) >= growAfter && YS.Hunter.canGrow(policy)) {
        policy.meta = { ...policy.meta, curve: P.meta.curve };
        const g = growBrain(policy, P.steps, it + (opt.seed || 0));
        if (g) {
          policy = g.brain; P.meta.curve = policy.meta.curve; P.policy = brain = policy; brainReady();
          grewAt = it; reload = true; row.grew = policy.sizes.slice(1, -1).join('\u00d7');
          out(`Lesson ${it}: no better at level ${P.level + 1} for ${growAfter} lessons. ${g.text}`);
        }
      }
      // stuck (a level it has been at for a while, hardly catching anything there): trying alone, it can't find a
      // skill nothing it does now comes near. So the scripted robot coaches it, as when it was taught: it hunts (mostly
      // at this level, some at the ones before, so it keeps those), the robot says what it would have done, it
      // learns that for a couple of rounds, and practice carries on from there (copying the coaching a little at first)
      // (opt.coach: tried, and so far it hasn't helped: see docs/ai-player-plan.md, phase 4)
      else if (opt.coach && it - levelFrom >= (opt.stuck || 30) && it - coachedAt >= (opt.stuck || 30) && (perMin[P.level] || 0) < (need || 1) / 3) {
        coachedAt = it; row.coached = true;
        out(`Lesson ${it}: stuck at level ${P.level + 1}. The robot coaches it there…`);
        const levels = [P.level, P.level, P.level, ...Array.from({ length: P.level }, (_, k) => k)];
        const set = joinSets([await gatherScripted(opt.coachN || 30000, { t: 'coach', brain: policy, levels }, it)]);
        bcSet = joinSets([await gatherScripted(opt.coachN || 30000, { t: 'coach', brain: policy, levels }, it + 7)]);
        const std = policy.meta.std, r = await trainIn(set, { epochs: 2, init: policy, seed: it, lr: 5e-4, from: 'practice', batch: 64 });
        policy = r.brain; policy.meta = { ...policy.meta, std, from: 'practice' };
        bcFrom = it; reload = true;
      }
      if (keepBest && !warm && !row.up && (opt.bestEvery ? it % opt.bestEvery === 0 : performance.now() - judgedT >= JUDGE_EVERY)) { const m = await judge(it); if (m != null) { row.own = row.own ?? m; row.best = top.perMin; } }
      P.hist.push(row);
      drawPractice(P.hist);
      t$.insertAdjacentHTML('beforeend', `<tr><td>${it}${warm ? ' (warming up)' : ''}${row.coached ? ' (coached)' : ''}${row.grew ? ' (grew to ' + row.grew + ')' : ''}</td><td>${row.level + 1}${row.up ? ' → ' + (P.level + 1) : ''}</td><td>${row.here ?? '–'}${row.own !== undefined ? ` (its own way: ${row.own})` : ''}</td><td>${pc(row.starved)}</td><td>${row.shaped.toFixed(2)}</td><td>${row.falls.toFixed(2)} · ${row.flings.toFixed(2)} · ${row.flips.toFixed(2)}</td><td>${row.wild.toFixed(2)} · ${row.webs.toFixed(2)} · ${row.turn.toFixed(0)}</td><td>${L.kl}</td><td>${pc(L.clipped)}</td><td>${L.std.join(' ')}</td><td>${L.entropy}</td></tr>`);
      t$.scrollTop = t$.scrollHeight;
      const warnings = [];
      if (row.flips > 1) warnings.push('it is flipping the switches a lot');
      if (row.flings > 0.5) warnings.push('it is riding the fan a lot');
      if (idleShaped > 0.2) warnings.push('it is earning hints without catching anything');
      if (row.falls > 1) warnings.push('it is falling a lot');
      if (prefK && Math.abs(row.liked) > 2 * Math.max(0.5, row.here || 0)) warnings.push(`your picks give it ${row.liked.toFixed(2)} a minute, more than its flies`);
      $('hackwatch').className = 'wide' + (warnings.length ? ' bad' : ''); $('hackwatch').textContent = 'Hack watch: ' + (warnings.length ? warnings.join('; ') + '.' : 'nothing odd (falls, fan rides, switch flips and hints without catches all low).');
      const secs = (performance.now() - t0) / 1000;
      out(`Lesson ${it}: level ${row.level + 1}, ${row.here ?? '–'} flies a minute there (its last 40 hunts, and the ones still going).${row.up ? ` Up to level ${P.level + 1}!` : ''}${prefK ? ` Your picks: ${row.liked.toFixed(2)} a minute.` : ''} ${(P.steps / 1e6).toFixed(2)}M decisions practised (${(P.steps * ENV.DT * ENV.REPEAT / 3600).toFixed(1)} sim-hours) in ${Math.round(secs / 60)} min.`);
      if (opt.onLesson) opt.onLesson(row);
    }
    if (keepBest && P.hist.length) { // its last self, judged too, against its best
      const last = judged && judged[0] === P.hist.length ? judged[1] : await judge(P.hist.length);
      if (top && top.it !== P.hist.length && (top.level > P.level || top.perMin > last)) {
        const b = top.brain; b.meta = { ...b.meta, curve: P.meta.curve, steps: P.steps, rounds: P.meta.rounds };
        P.policy = brain = policy = b; brainReady(); P.kept = top;
        const end = last == null ? `it moved down a level` : `${last} at the end`;
        out(top.it ? `Done. It hunted best after lesson ${top.it} (${top.perMin} flies a minute its own way, at level ${top.level + 1}; ${end}), so that's the one it keeps.`
          : `Done. Practice didn't beat how it hunted before (${top.perMin} flies a minute its own way, at level ${top.level + 1}; ${end}), so it keeps the brain it began with.`);
      }
    }
    if (P.hist.length % CKPT_EVERY) snapshot(brain, prefK ? 'picks' : 'practised', lastSkill(), P.steps);
    return P;
  } finally {
    rollers.forEach(w => w.terminate()); learner.terminate();
    practising = null; $('pgo').textContent = 'Practise the brain'; brainReady();
  }
}
$('pgo').onclick = () => practise().catch(e => say('practiceout', 'It stopped: ' + (e.message || e)));
ENV.LEVELS.forEach((l, i) => $('plevel').append(new Option(`${i + 1}: ${l.name}`, i)));

// every level, the brain against the scripted robot, on the same seeds
async function suite(hunts = Math.max(1, +$('hunts').value || 28)) {
  const t = $('tried'); t.hidden = false; $('suitego').disabled = true;
  t.innerHTML = '<tr><th>level</th><th>brain: flies a minute</th><th>scripted robot</th><th>brain ran out</th><th>scripted ran out</th><th>brain falls</th></tr>';
  const rows = [];
  try {
    for (let L = 0; L < ENV.LEVELS.length; L++) {
      const b = await bench({ level: L, policy: 'brain', hunts }), s = await bench({ level: L, policy: 'scripted', hunts });
      rows.push({ level: L, brain: b, scripted: s });
      t.insertAdjacentHTML('beforeend', `<tr><td>${L + 1}: ${ENV.LEVELS[L].name}</td><td>${b.perMin}</td><td>${s.perMin}</td><td>${pc(b.starved)}</td><td>${pc(s.starved)}</td><td>${b.falls}</td></tr>`);
    }
  } finally { $('suitego').disabled = !brain; }
  return rows;
}
$('suitego').onclick = () => suite().catch(e => say('bnote', 'A worker failed: ' + e));

// ---- how it hunts, next to the others, on the same seeds ----
async function tryIt(level = +$('level').value, hunts = Math.max(1, +$('hunts').value || 28)) {
  $('trygo').disabled = true; const t = $('tried'); t.hidden = false;
  t.innerHTML = '<tr><th>who</th><th>flies a minute</th><th>minutes a hunt</th><th>ran out of energy</th><th>reward a hunt</th><th>leaps</th><th>long falls</th></tr>';
  const rows = [];
  try {
    for (const [policy, who] of [['brain', 'the brain' + (brainName ? ` (${brainName})` : '')], ['scripted', 'scripted robot'], ['random', 'random buttons']]) {
      const r = await bench({ level, policy, hunts }); rows.push({ who, ...r });
      t.insertAdjacentHTML('beforeend', `<tr><td>${who}</td><td>${r.perMin}</td><td>${r.minutes}</td><td>${pc(r.starved)}</td><td>${r.reward}</td><td>${r.leaps}</td><td>${r.falls}</td></tr>`);
    }
  } finally { $('trygo').disabled = !brain; }
  return rows;
}
$('trygo').onclick = () => tryIt().catch(e => say('bnote', 'A worker failed: ' + e));

// ---- keeping brains (on the home server, for the player logged in), and giving one to the Fly hunt's robots ----
let brainName = null;
const server = !!(YS.store.server && YS.store.player);
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'The arcade server didn’t answer.'); return j; });
let kept = []; // the player's kept brains, as /api/brains lists them
async function openBrain(b) {
  // (a brain that won't load leaves the open one as it was)
  const got = await fetch('/api/brains/get?name=' + encodeURIComponent(b.name)).then(r => r.ok ? r.json() : null).catch(() => null);
  if (!got || !Array.isArray(got.sizes)) throw new Error(`${b.name} wouldn’t open: the arcade server couldn’t find it. Try reloading the page.`);
  delete got.name; brain = YS.Hunter.upgrade(got); brainName = b.name; // (made for older senses: brought up to date)
  ckpts = []; for (let i = 0; i < (b.ckpts || 0); i++) { const c = await fetch(`/api/brains/ckpt?name=${encodeURIComponent(b.name)}&i=${i}`).then(r => r.ok ? r.json() : null).catch(() => null); if (c) ckpts.push(c); }
  $('bname').value = b.name; brainReady();
}
// keep the open brain under a name (same name: replaced), with its snapshots unless `quick`
async function keepBrain(name, quick) {
  await post('/api/brains', { player: YS.store.player.id, name, brain }); brainName = name; brainReady();
  if (!quick) for (let i = 0; i < ckpts.length; i++) { say('bnote', `Kept ${name}. Sending its snapshots (${i + 1} of ${ckpts.length})…`); await post('/api/brains/ckpt', { player: YS.store.player.id, name, i, ckpt: ckpts[i] }); }
}
function huntWith(name) { YS.store.set('ys-climb-brain', name); YS.store.flush(); listBrains(); }
async function listBrains() {
  if (!server) { say('bnote', 'Log in on the arcade to keep brains and give them to the Fly hunt’s robots. You can still download one.'); return; }
  const j = await fetch('/api/brains').then(r => r.json()), inUse = YS.store.get('ys-climb-brain');
  for (const b of j.brains) b.meta = YS.Hunter.upMeta(b.meta || {}); // (levels as this build numbers them)
  kept = j.brains; renderMine();
  const ul = $('blist'); ul.innerHTML = '';
  for (const b of j.brains) {
    const li = document.createElement('li'); if (b.name === inUse) li.className = 'inuse';
    const m = b.meta || {};
    li.innerHTML = `<b></b><span></span>`;
    li.querySelector('b').textContent = b.name;
    const pts = YS.Hunter.curve.points(m), lv = pts.length ? pts[pts.length - 1].skill : null;
    li.querySelector('span').textContent = `${b.sizes.slice(1, -1).join(' × ')}${lv != null ? ` · measured: level ${(lv + 1).toFixed(2)}` : ''} · ${m.from === 'practice' ? `practised to level ${m.level != null ? m.level + 1 : '?'} (${((m.steps || 0) / 1e6).toFixed(2)}M decisions)` : m.from === 'lessons' ? 'learned from your lessons' : 'learned from ' + (m.from === 'mine' ? 'your hunts' : m.from === 'both' ? 'you and the scripted robot' : 'the scripted robot') + ` (${m.examples || '?'} examples)`}${m.lessons ? ` · ${Math.round(m.lessons / 10)} s of lessons` : ''}${b.ckpts ? ` · ${b.ckpts} snapshots` : ''}${b.name === inUse ? ' · hunts in the Fly hunt' : ''}`;
    const btn = (label, fn) => { const x = document.createElement('button'); x.textContent = label; x.onclick = fn; li.append(x); };
    btn('Open', () => openBrain(b).then(() => say('bnote', `${b.name} is open: try it, or give it to the robots.`), e => say('bnote', e.message)));
    btn(b.name === inUse ? 'Stop using' : 'Use in the Fly hunt', () => { huntWith(b.name === inUse ? '' : b.name); say('bnote', b.name === inUse ? 'The Fly hunt’s robots are back to the scripted brain.' : `The Fly hunt’s robots will hunt with ${b.name}’s brain (from the next visit).`); });
    btn('Delete', async () => { if (!confirm(`Delete the brain ${b.name}?`)) return; await post('/api/brains/forget', { name: b.name }); if (b.name === inUse) { YS.store.set('ys-climb-brain', ''); YS.store.flush(); } listBrains(); });
    ul.append(li);
  }
  if (!j.brains.length) say('bnote', 'No brains kept yet.');
}
$('bsave').onclick = async () => {
  const name = $('bname').value.trim();
  if (!server) { say('bnote', 'Log in on the arcade to keep brains (or download this one).'); return; }
  try {
    await keepBrain(name);
    say('bnote', `Kept ${name}` + (ckpts.length ? ` with ${ckpts.length} snapshots of it learning.` : '.')); listBrains();
  }
  catch (e) { say('bnote', e.message); }
};
$('bdown').onclick = () => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(brain)], { type: 'application/json' }));
  a.download = ($('bname').value.trim() || 'spider-brain') + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('bfile').onchange = async () => {
  const f = $('bfile').files[0]; if (!f) return;
  try { let j = JSON.parse(await f.text()); delete j.name; YS.Brain.load(j); j = YS.Hunter.upgrade(j); brain = j; brainName = null; ckpts = []; brainReady(); say('bnote', `Opened ${f.name}.`); }
  catch (e) { say('bnote', 'That file isn’t a spider brain.'); }
};
$('recnote').textContent = server && globalThis.YS_SERVER && YS_SERVER.recordings ? HOW_TO_RECORD : 'Recorded hunts need the arcade\u2019s home server with recordings on.';
if (server && globalThis.YS_SERVER && YS_SERVER.recordings) { for (const v of ['mine', 'both']) $('from').querySelector(`option[value=${v}]`).disabled = false; $('lessons').hidden = false; $('plessonsl').hidden = false; $('picks').hidden = false; $('ppicksl').hidden = false; }
listBrains().catch(() => {});

// ---- the simple part at the top: the player's brains, each with Train and Hunt with it. Train does the steps in
// order: a new brain copies (the scripted robot, and the player's hunts when recordings are on); a kept one first
// learns from the Fly hunt lessons waiting for it. Then it practises from the level it's at, and keeps itself (every
// 25 lessons too, so closing the page loses little). Everything else is under Advanced ----
const recOn = !!(server && globalThis.YS_SERVER && YS_SERVER.recordings);
// {brain name: [lesson take ids it learned from]}; with a patch, merged in and kept
const lessonsDone = patch => { let d = {}; try { d = JSON.parse(YS.store.get('ys-gym-lessons') || '{}') || {}; } catch (e) { /* start again */ } if (patch) { d = { ...d, ...patch }; YS.store.set('ys-gym-lessons', JSON.stringify(d)); YS.store.flush(); } return d; };
let climbFrom = null; // where the chart's climb started (a hollow dot)
let training = null; // the name of the brain being trained
const sout = (t, done) => { $('sout').textContent = t; $('sout').className = done ? 'done' : ''; };
const levelOf = m => { const p = YS.Hunter.curve.points(m || {}); return p.length ? p[p.length - 1].skill : null; };
const TOP = ENV.LEVELS.length - 1;
const levelText = sk => sk == null ? 'not measured yet' : `level ${Math.min(TOP, Math.floor(sk)) + 1} of ${TOP + 1}: ${ENV.LEVELS[Math.min(TOP, Math.floor(sk))].name}`;
// its level as it practises, for people: one band per level (named), the minutes along the bottom, a line that climbs
// inside a band as it catches more of that level's goal and steps up a band when it moves up. pts: [{m, sk, up}]
function drawClimb(pts) {
  const c = $('scurve'), dpr = devicePixelRatio || 1, W = c.clientWidth, Hh = c.clientHeight;
  c.width = W * dpr; c.height = Hh * dpr;
  const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, Hh);
  const L = 46, R = 12, T = 10, B = 30, n = TOP + 1, bh = (Hh - T - B) / n;
  const maxM = Math.max(5, Math.ceil((pts.length ? pts[pts.length - 1].m : 0) / 5) * 5);
  const x = m => L + (W - L - R) * m / maxM, y = sk => Hh - B - bh * Math.min(n, Math.max(0, sk));
  const reached = pts.length ? Math.floor(Math.max(...pts.map(p => p.sk))) : -1;
  g.font = '12px system-ui, sans-serif'; g.textBaseline = 'middle';
  for (let k = 0; k < n; k++) { // the bands, the ones it has reached a little brighter
    g.fillStyle = k <= reached ? 'rgba(89,255,235,.07)' : k % 2 ? 'rgba(255,255,255,.025)' : 'rgba(255,255,255,0)';
    g.fillRect(L, y(k + 1), W - L - R, bh);
    if (k) { g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(L, Math.round(y(k)), W - L - R, 1); }
    g.fillStyle = '#a3b3c5'; g.textAlign = 'right'; g.fillText('level ' + (k + 1), L - 6, y(k + 0.5));
    g.textAlign = 'left'; g.fillStyle = 'rgba(163,179,197,.55)'; g.fillText(ENV.LEVELS[k].name, L + 8, y(k + 0.5));
  }
  g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = '#a3b3c5';
  for (let m = 0, every = maxM <= 10 ? 1 : maxM <= 30 ? 5 : 10; m <= maxM; m += every) g.fillText(String(m), x(m), Hh - B + 5);
  g.fillText('minutes practising', L + (W - L - R) / 2, Hh - 13);
  if (climbFrom != null) { g.strokeStyle = '#ff761a'; g.lineWidth = 2; g.beginPath(); g.arc(x(0) + 5, y(Math.min(n - 0.01, climbFrom)), 5, 0, 7); g.stroke(); } // where it started
  if (!pts.length) return;
  g.strokeStyle = '#ff761a'; g.lineWidth = 2.5; g.lineJoin = 'round'; g.beginPath();
  pts.forEach((p, i) => i ? g.lineTo(x(p.m), y(p.sk)) : g.moveTo(x(p.m), y(p.sk))); g.stroke();
  g.fillStyle = '#ffd84a'; for (const p of pts) if (p.up) { g.beginPath(); g.arc(x(p.m), y(p.sk), 4.5, 0, 7); g.fill(); } // the moves up
  const last = pts[pts.length - 1]; g.fillStyle = '#ff761a'; g.beginPath(); g.arc(x(last.m), y(last.sk), 5, 0, 7); g.fill();
}
function renderMine() {
  const ul = $('mine'), inUse = YS.store.get('ys-climb-brain');
  if (!server) { ul.innerHTML = '<li class="empty">Log in on the arcade first (on the dress-up page): brains are kept with your player.</li>'; $('snewgo').disabled = true; return; }
  ul.replaceChildren(...(kept.length ? kept.map(b => {
    const li = document.createElement('li'), m = b.meta || {}, me = b.name === inUse;
    if (me) li.className = 'inuse';
    const nm = document.createElement('b'), info = document.createElement('span');
    nm.textContent = b.name;
    info.textContent = levelText(levelOf(m)) + (me ? ' · hunts in the Fly hunt' : '') + (m.memory ? '' : ' · too old to train: make a new one');
    const train = document.createElement('button'); train.className = 'primary';
    train.textContent = training === b.name ? 'Training…' : 'Train'; train.disabled = !!training || !m.memory;
    train.onclick = () => trainSimple(b.name, b);
    const hunt = document.createElement('button');
    hunt.textContent = me ? 'Stop hunting with it' : 'Hunt with it'; hunt.disabled = training === b.name;
    hunt.onclick = () => { huntWith(me ? '' : b.name); sout(me ? 'The Fly hunt’s robots are back to the scripted robot.' : `${b.name} will hunt in the Fly hunt (press Robot there, or B).`, !me); };
    li.append(nm, info, train, hunt); return li;
  }) : [Object.assign(document.createElement('li'), { className: 'empty', textContent: 'No brains yet: give one a name below and make it.' })]));
  $('snewgo').disabled = !!training;
}
async function trainSimple(name, b) {
  if (training || practising) return;
  training = name; renderMine(); $('sstop').hidden = false; $('sstop').disabled = false;
  const budget = +$('slong').value || 30, t0 = performance.now(), mins = () => Math.round((performance.now() - t0) / 60000);
  let started = false, learned = ''; // (what it learned from the Fly hunt lessons, said while it practises)
  try {
    if (!b) {
      const head = `Step 1 of 2: ${name} watches the scripted robot hunt${recOn ? ', and your recorded hunts,' : ''} and copies it. About six minutes.`;
      const tick = setInterval(() => sout(head + '\n' + $('teachout').textContent.split('\n')[0]), 1000); // (how the copying goes, from Advanced)
      try { await teach({ from: recOn ? 'both' : 'scripted' }).catch(e => { if (recOn) return teach({ from: 'scripted' }); throw e; }); } finally { clearInterval(tick); }
      await keepBrain(name, true);
    } else {
      sout(`Opening ${name}…`); await openBrain(b);
      // lessons from the Fly hunt: a take doesn't say which brain it taught, so they go to the brain that hunts there,
      // and each only once (the takes each brain has learned from are kept with the player's saves)
      if (recOn && YS.store.get('ys-climb-brain') === name) {
        sout(`Step 1 of 2: ${name} looks for new lessons from the Fly hunt (your driving and treats)…`);
        const had = new Set(lessonsDone()[name] || []);
        await learnLessons({ only: t => !had.has(t) }).then(L => {
          learned = L.kept ? `First it learned from your new lessons: ${Math.round(L.her / 10)} s of driving and ${L.treats} treats.\n`
            : `It tried your new lessons (${Math.round(L.her / 10)} s of driving, ${L.treats} treats), but they made it hunt worse, so it kept its old self.\n`;
          lessonsDone({ [name]: [...had, ...L.takes] });
        }).catch(() => {});
      }
    }
    if ($('sstop').disabled) throw new Error('stopped');
    // back: the highest level it ever reached (its curve), for climbing back through the ones below it: a Train that
    // was stopped part way back keeps that
    let from = Math.max(0, Math.min(TOP, Math.floor(levelOf(brain.meta) ?? brain.meta.level ?? 0)));
    const back = Math.min(TOP, Math.floor(Math.max(0, ...YS.Hunter.curve.points(brain.meta).map(p => p.skill))));
    if (from > 0) { // has it slipped on an easier level? then it starts there, and climbs back up
      const low = await slipped(from, L => sout(learned + `${name} checks it can still do the easier levels: ${levelText(L)}…`));
      if ($('sstop').disabled) throw new Error('stopped');
      if (low < from) learned += `It had slipped on ${levelText(low)}, so it starts there and works back up.\n`;
      from = low;
    }
    sout(learned + `Step 2 of 2: ${name} practises, starting at ${levelText(from)}…`); started = true;
    const climb = [], tp = performance.now(); let shown = null; // its last flies a minute at this level (an own-way test's stays up until practice has its own) $('sclimb').hidden = false; climbFrom = levelOf(brain.meta) ?? from; drawClimb(climb);
    // (it practises for the time left of the Train's, after copying the robot or checking the easier levels)
    await practise({ minutes: Math.max(3, budget - (performance.now() - t0) / 60000), level: from, back, lessons: false, picks: false, onLesson: row => {
      const here0 = row.own ?? row.here, m = (performance.now() - tp) / 60000;
      if (here0 != null && (practising.hist.length > 2 || row.up)) climb.push({ m, sk: YS.ClimbEnv.skill(row.level, here0) }); // (once it has hunted enough there to tell)
      if (row.up) climb.push({ m, sk: row.level + 1, up: true });
      drawClimb(climb);
      const here = row.own ?? row.here ?? (shown && shown.level === row.level ? shown.here : null);
      shown = row.up ? null : here != null ? { level: row.level, here } : shown;
      sout(learned + `Step 2 of 2: ${name} practises. Lesson ${row.it}, ${mins()} of about ${budget} min.\n` + (row.up
        ? (here != null ? `It caught ${here} flies a minute on ${levelText(row.level)}, so it` : 'It') + ` just moved up to level ${row.level + 2}!`
        : `It's on ${levelText(row.level)}` + (here != null ? `, catching ${here} flies a minute there.` : `, timing its first hunts there (${Math.min(row.done, SHOW_AFTER)} of ${SHOW_AFTER} done).`)));
      if (row.it % 25 === 0) keepBrain(name, true).catch(() => {});
    } });
  } catch (e) { if (e.message !== 'stopped') { sout(`It didn’t work: ${e.message || e}`); training = null; renderMine(); $('sstop').hidden = true; return; } }
  try {
    sout(`Keeping ${name}…`); if (started || !b) await keepBrain(name);
    const sk = levelOf(brain.meta);
    sout(learned + `Done! ${name} trained for ${mins() ? mins() + ' min' : 'under a minute'} and is on ${levelText(sk)}.` + (YS.store.get('ys-climb-brain') === name ? ' It’s the brain that hunts in the Fly hunt.' : ' Press “Hunt with it” to take it to the Fly hunt.'), true);
  } catch (e) { sout(`It trained, but keeping it didn’t work: ${e.message || e}`); }
  training = null; $('sstop').hidden = true; await listBrains().catch(() => {});
}
$('sstop').onclick = () => { $('sstop').disabled = true; if (practising) practising.stop = true; sout('Stopping after this lesson…'); };
$('snewgo').onclick = () => {
  const name = $('snew').value.trim();
  if (!name) { sout('Give the new brain a name first.'); $('snew').focus(); return; }
  if (kept.some(b => b.name.toLowerCase() === name.toLowerCase()) && !confirm(`There's already a brain called ${name}. Start it again from scratch?`)) return;
  lessonsDone({ [name]: [] }); // (a new brain of that name: lessons are new to it)
  $('snew').value = ''; trainSimple(name, null);
};
renderMine();

YS.gym = { start, stop, check, checkOnce, bench, teach, tryIt, practise, suite, get practising() { return practising; }, gatherScripted, gatherMine, gatherLessons, learnLessons, gatherPicks, learnPicks, get likes() { return likes; }, measure, slipped, review, grow, get ckpts() { return ckpts; }, snapshot, listBrains, trainSimple, drawClimb, total: () => tot, blob, get brain() { return brain; }, set brain(b) { brain = b; brainReady(); } };
}
