// Robot gym (trainer.html): runs the fly hunt's training envs (games/climb/env.js) in Web Workers and shows how it
// goes. The workers start from the page's own text (the /*WORKER*/ block build.py fills), so the page stays one file.
// Phase 2: the envs, their speed, and a check that a seed always plays the same. Learning comes in phase 3.
{
const $ = id => document.getElementById(id), ENV = YS.ENV;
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
    w.postMessage({ t: 'run', envs, level: +$('level').value, policy: $('policy').value, seed: 1000 * i + 1 });
    pool.push(w);
  }
  timer = setInterval(show, 500);
}
let timer = 0;
function stop() { for (const w of pool) w.terminate(); pool = []; clearInterval(timer); if (tot) show(); }
$('go').onclick = () => { if (pool.length) { stop(); $('go').textContent = 'Start'; } else { start(); $('go').textContent = 'Stop'; } };

// the same seed, in two workers of their own: every observation and reward must come out the same
function checkOnce(m) {
  return new Promise((ok, no) => { const w = new Worker(blob); w.onmessage = ({ data }) => { w.terminate(); ok(data); }; w.onerror = e => { w.terminate(); no(e.message); }; w.postMessage({ t: 'check', ...m }); });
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
      w.postMessage({ t: 'bench', seeds: seeds.filter((_, k) => k % Math.min(workers, hunts) === i), level, policy });
    }
  });
}
YS.gym = { start, stop, check, checkOnce, bench, total: () => tot, blob };
}
