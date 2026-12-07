// Robot gym (trainer.html): runs the fly hunt's training envs (games/climb/env.js) in Web Workers and shows how it
// goes. The workers start from the page's own text (the /*WORKER*/ block build.py fills), so the page stays one file.
// Here a brain (engine/brain.js, games/climb/hunter.js) learns to hunt by copying: the scripted robot, or the
// player's own recorded hunts (recorder.js). It is then tried on the same seeded hunts as the scripted robot, kept
// on the home server (server.py /api/brains), and can be given to the Fly hunt's robots.
{
const $ = id => document.getElementById(id), ENV = YS.ENV, H = YS.HUNTER, N_IN = YS.SENSES.size, N_OUT = H.ACT.length;
let brain = null; // the brain being taught or tried (YS.Brain.save form), and its name once kept
const withBrain = m => m.policy === 'brain' ? { ...m, brain } : m;
const blob = URL.createObjectURL(new Blob([$('worker').textContent], { type: 'text/javascript' }));
ENV.LEVELS.forEach((l, i) => $('level').append(new Option(`${i}: ${l.name}`, i)));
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
function bench({ level = ENV.LEVELS.length - 1, policy = 'scripted', hunts = 28, workers = +$('workers').value || 4 } = {}) {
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
          gold: sum('gold'), falls: sum('falls'), flings: sum('flings'), flips: sum('flips'), leaps: sum('leaps'), each: out });
      };
      w.onerror = e => { ws.forEach(x => x.terminate()); no(e.message); };
      w.postMessage(withBrain({ t: 'bench', seeds: seeds.filter((_, k) => k % Math.min(workers, hunts) === i), level, policy }));
    }
  });
}

// ---- teaching a brain by copying ----
const workerCount = () => Math.max(1, Math.min(32, +$('workers').value || 1));
const LEVELS = [0, 1, 0, 1, 2, 3, 4, 5]; // the scripted robot is at its best on the easy ones: more of those
// the scripted robot hunting, in every worker at once: -> [{obs, tgt, n}], one per worker (each covers every level)
function gatherScripted(total, how = { t: 'gather' }, salt = 0) {
  const W = workerCount(), each = Math.ceil(total / W);
  return Promise.all(Array.from({ length: W }, (_, i) => new Promise((ok, no) => {
    const w = new Worker(blob);
    w.onmessage = ({ data: m }) => { if (m.t === 'gathered') { w.terminate(); ok(m); } };
    w.onerror = e => { w.terminate(); no(e.message); };
    w.postMessage({ ...how, decisions: each, levels: LEVELS, seeds: Array.from({ length: 8 }, (_, k) => 100000 + salt * 10000 + i * 100 + k) });
  })));
}
// the player's own recorded hunts (recorder.js): what the spider sensed, then what the player did over the next tenth
async function gatherMine() {
  const list = await fetch('/api/recordings/takes').then(r => r.ok ? r.json() : Promise.reject(new Error('no recordings here')));
  const out = [];
  for (const { take } of list.takes) {
    const text = await fetch('/api/recordings/take?id=' + take).then(r => r.text());
    const parts = text.trim().split('\n').map(l => JSON.parse(l)).filter(p => p.samples && p.layout === N_IN).sort((a, b) => a.part - b.part);
    const senses = parts.flatMap(p => YS.ClimbReplay.senses(p)), acts = parts.flatMap(p => p.samples.acts);
    const n = Math.max(0, senses.length - 1), obs = new Float32Array(n * N_IN), tgt = new Float32Array(n * N_OUT);
    for (let i = 0; i < n; i++) { obs.set(senses[i], i * N_IN); tgt.set(YS.Hunter.target(acts[i + 1]), i * N_OUT); }
    if (n) out.push({ obs, tgt, n });
  }
  return out;
}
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
    if (from !== 'scripted') { say('teachout', 'Reading your recorded hunts…'); const mine = await gatherMine(); sources.push(mine.flatMap(c => split(c, 8))); }
    const set = joinSets(sources);
    if (set.n < 200) throw new Error('Not enough to learn from yet: record some hunts first.');
    say('teachout', `${set.n} examples (${set.test} kept back to test). Teaching…`);
    let r = await trainIn(set, { epochs, hidden: [size, size], seed: opt.seed || 1, lr: 1e-3, from, batch: 64 });
    brain = r.brain; brainName = null;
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
      brain = r.brain;
    }
    if (best) { r = best.r; brain = r.brain; r.best = best.k - 1; }
    r.coached = rounds;
    showHeads(r.heads);
    say('teachout', $('teachout').textContent + (rounds.length ? `\nHunting on its own (all the levels) it caught ${rounds.join(', ')} flies a minute after 0${rounds.slice(1).map((_, i) => ', ' + (i + 1)).join('')} coached hunts: kept the one after ${r.best}.` : '') + `\nDone in ${((performance.now() - t0) / 1000).toFixed(0)} s: a brain of ${YS.Brain.count(YS.Brain.load(brain))} numbers. Try it below.`);
    brainReady();
    return r;
  } catch (e) { say('teachout', 'It didn’t work: ' + (e.message || e)); throw e; } finally { $('teachgo').disabled = false; }
}
$('teachgo').onclick = () => teach().catch(() => {});
function brainReady() {
  const o = $('policy').querySelector('option[value=brain]'); o.disabled = !brain; o.textContent = brain ? 'The brain' + (brainName ? ` (${brainName})` : '') : 'The brain (teach one first)';
  $('trygo').disabled = $('bsave').disabled = $('bdown').disabled = !brain;
}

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
async function listBrains() {
  if (!server) { say('bnote', 'Log in on the arcade to keep brains and give them to the Fly hunt’s robots. You can still download one.'); return; }
  const j = await fetch('/api/brains').then(r => r.json()), inUse = YS.store.get('ys-climb-brain');
  const ul = $('blist'); ul.innerHTML = '';
  for (const b of j.brains) {
    const li = document.createElement('li'); if (b.name === inUse) li.className = 'inuse';
    const m = b.meta || {};
    li.innerHTML = `<b></b><span></span>`;
    li.querySelector('b').textContent = b.name;
    li.querySelector('span').textContent = `${b.sizes.slice(1, -1).join(' × ')} · learned from ${m.from === 'mine' ? 'your hunts' : m.from === 'both' ? 'you and the scripted robot' : 'the scripted robot'} (${m.examples || '?'} examples)${b.name === inUse ? ' · hunts in the Fly hunt' : ''}`;
    const btn = (label, fn) => { const x = document.createElement('button'); x.textContent = label; x.onclick = fn; li.append(x); };
    btn('Open', async () => { brain = await fetch('/api/brains/get?name=' + encodeURIComponent(b.name)).then(r => r.json()); delete brain.name; brainName = b.name; $('bname').value = b.name; brainReady(); say('bnote', `${b.name} is open: try it, or give it to the robots.`); });
    btn(b.name === inUse ? 'Stop using' : 'Use in the Fly hunt', () => { YS.store.set('ys-climb-brain', b.name === inUse ? '' : b.name); YS.store.flush(); listBrains(); say('bnote', b.name === inUse ? 'The Fly hunt’s robots are back to the scripted brain.' : `The Fly hunt’s robots will hunt with ${b.name}’s brain (from the next visit).`); });
    btn('Delete', async () => { if (!confirm(`Delete the brain ${b.name}?`)) return; await post('/api/brains/forget', { name: b.name }); if (b.name === inUse) { YS.store.set('ys-climb-brain', ''); YS.store.flush(); } listBrains(); });
    ul.append(li);
  }
  if (!j.brains.length) say('bnote', 'No brains kept yet.');
}
$('bsave').onclick = async () => {
  const name = $('bname').value.trim();
  if (!server) { say('bnote', 'Log in on the arcade to keep brains (or download this one).'); return; }
  try { await post('/api/brains', { player: YS.store.player.id, name, brain }); brainName = name; brainReady(); say('bnote', `Kept ${name}.`); listBrains(); }
  catch (e) { say('bnote', e.message); }
};
$('bdown').onclick = () => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(brain)], { type: 'application/json' }));
  a.download = ($('bname').value.trim() || 'spider-brain') + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('bfile').onchange = async () => {
  const f = $('bfile').files[0]; if (!f) return;
  try { const j = JSON.parse(await f.text()); delete j.name; YS.Brain.load(j); brain = j; brainName = null; brainReady(); say('bnote', `Opened ${f.name}.`); }
  catch (e) { say('bnote', 'That file isn’t a spider brain.'); }
};
if (server && globalThis.YS_SERVER && YS_SERVER.recordings) for (const v of ['mine', 'both']) $('from').querySelector(`option[value=${v}]`).disabled = false;
listBrains().catch(() => {});

YS.gym = { start, stop, check, checkOnce, bench, teach, tryIt, gatherScripted, gatherMine, listBrains, total: () => tot, blob, get brain() { return brain; }, set brain(b) { brain = b; brainReady(); } };
}
