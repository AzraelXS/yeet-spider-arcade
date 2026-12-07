// Robot brains (brains.html): the Fly hunt's robot brains, the ones taught in the robot gym (trainer.html) and kept on
// the home server (server.py /api/brains), shown for the player who owns them:
//   - a card for each: its level (YS.ClimbEnv.skill: the practice level it's at, and how far on to the next), how it
//     got there (its curve, YS.Hunter.curve), how it learned, how it has done hunting with the player in the Fly hunt
//     (game.js keeps that: ys-climb-brainlog), and how big it is. A button picks it for the Fly hunt's robots.
//   - which hunt was better? Two 10 s clips of it hunting, side by side: the same start (seed and level), its own
//     rolls of the dice in each (as when it practises), played in the training env (env.js) a frame at a time and
//     drawn as the Fly hunt draws (scene.js). The player taps the better one. With recordings on (the grown-up's
//     switch), each pick is kept like a lesson (recorder.js's format, bot: 1, plus pick: [which, first clip's n]):
//     what the spider sensed and did in each clip. The robot gym learns what the player likes from them, and practice
//     can follow it.
{
const $ = id => document.getElementById(id), ENV = YS.ENV, E_LEVELS = ENV.LEVELS, N_S = YS.SENSES.size, L = YS.CLIMB.L;
const { add, mul, lerp, damp } = YS.math;
const server = !!(YS.store.server && YS.store.player), canPick = YS.ClimbRecorder.wanted();
const say = t => { $('note').textContent = t; };
const plural = (n, w) => `${n} ${n === 1 ? w : w === 'fly' ? 'flies' : w + 's'}`;
const mins = s => s < 60 ? plural(Math.round(s), 'second') : s < 5400 ? plural(Math.round(s / 60), 'minute') : `${(s / 3600).toFixed(1)} hours`;
const readLog = () => { try { return JSON.parse(YS.store.get('ys-climb-brainlog') || '{}'); } catch (e) { return {}; } };

// ---- the cards ----
function levelOf(b) {
  const pts = YS.Hunter.curve.points(b.meta || {});
  return pts.length ? pts[pts.length - 1].skill : b.meta && b.meta.level != null ? b.meta.level : null;
}
function chart(canvas, pts) {
  const d = Math.min(2, devicePixelRatio || 1), W = canvas.clientWidth || 280, H = canvas.clientHeight || 120;
  canvas.width = W * d; canvas.height = H * d;
  const g = canvas.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0);
  g.font = '11px system-ui'; g.fillStyle = '#a3b3c5';
  if (pts.length < 2) { g.textAlign = 'center'; g.fillText(pts.length ? 'Practise it in the robot gym to see it grow' : 'No curve yet: it was kept before brains had one', W / 2, H / 2); return; }
  const top = Math.max(2, Math.ceil(Math.max(...pts.map(p => p.skill)) + 0.2)), x = i => 26 + (W - 34) * i / (pts.length - 1), y = v => H - 16 - (H - 26) * v / top;
  g.textAlign = 'right'; g.textBaseline = 'middle';
  for (let v = 0; v <= top; v++) { g.fillStyle = '#a3b3c5'; g.fillText(String(v + 1), 18, y(v)); g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(24, y(v), W - 30, 1); }
  g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = '#a3b3c5'; g.fillText('level, as it learned →', 26, H - 3);
  g.strokeStyle = '#59ffeb'; g.lineWidth = 2.5; g.lineJoin = 'round'; g.beginPath();
  pts.forEach((p, i) => { i ? g.lineTo(x(i), y(p.skill)) : g.moveTo(x(i), y(p.skill)); }); g.stroke();
  const COL = { copied: '#a3b3c5', practised: '#59ffeb', lessons: '#ff761a', picks: '#ffd84a' };
  pts.forEach((p, i) => { if (p.how === 'practised') return; g.fillStyle = COL[p.how]; g.beginPath(); g.arc(x(i), y(p.skill), 4, 0, 2 * Math.PI); g.fill(); });
}
const HOW_LEARNED = m => m.from === 'practice' ? 'practising in the robot gym' : m.from === 'lessons' ? 'your lessons in the Fly hunt' : m.from === 'mine' ? 'copying your hunts' : m.from === 'both' ? 'copying you and the scripted robot' : 'copying the scripted robot';
async function show() {
  if (!server) { say('Log in on the arcade (the Wardrobe) to see your robot brains.'); return; }
  const j = await fetch('/api/brains').then(r => r.ok ? r.json() : Promise.reject(new Error(r.status)));
  const inUse = YS.store.get('ys-climb-brain'), log = readLog(), cards = $('cards');
  cards.innerHTML = '';
  if (!j.brains.length) { say('No brains yet. A grown-up can teach one in the robot gym (trainer.html).'); return; }
  say(j.brains.length === 1 ? 'One brain.' : `${j.brains.length} brains.`);
  for (const b of j.brains) {
    const m = b.meta || {}, lv = levelOf(b), el = document.createElement('section'), h = log['b:' + b.name] || null;
    el.className = 'brain' + (b.name === inUse ? ' inuse' : '');
    const n = Math.floor(lv ?? 0), on = Math.min(n, E_LEVELS.length - 1);
    const neurons = b.sizes.slice(1, -1), links = b.sizes.slice(1).reduce((a, s, i) => a + s * b.sizes[i], 0);
    el.innerHTML = `<h2></h2>
      <div class="level"><div class="big">level<strong></strong></div><div class="what"></div><div class="bar"><i></i></div></div>
      <canvas aria-label="How its level went as it learned"></canvas>
      <dl></dl><div class="row"></div>`;
    el.querySelector('h2').textContent = '\u{1F916} ' + b.name;
    if (b.name === inUse) el.querySelector('h2').insertAdjacentHTML('beforeend', '<small>hunts with you</small>');
    el.querySelector('.big strong').textContent = lv == null ? '?' : String(on + 1);
    const measured = YS.Hunter.curve.points(m).length > 0; // (before curves, a brain only knew the level it practised at)
    el.querySelector('.what').textContent = lv == null ? 'not measured yet' : `${E_LEVELS[on].name}` + (n >= E_LEVELS.length - 1 || !measured ? '' : ` · ${Math.round((lv - n) * 100)}% of the way to level ${on + 2}`);
    el.querySelector('.bar i').style.width = lv == null || !measured ? '0' : `${Math.round((lv - n) * 100)}%`;
    const facts = [
      ['Learned by', HOW_LEARNED(m) + (m.rounds ? ` (${plural(m.rounds, 'session')})` : '')],
      ...(m.steps ? [['Practised', `${(m.steps / 1e6).toFixed(m.steps < 1e6 ? 2 : 1)} million choices (${mins(m.steps * ENV.DT * ENV.REPEAT)} of hunting)`]] : []),
      ...(m.lessons ? [['Your lessons', mins(m.lessons / 10)]] : []),
      ...(m.picks ? [['Your picks', `followed ${plural(m.picks, 'pick')}`]] : []),
      ...(h ? [['With you', `${plural(h.flies, 'fly')} caught in ${mins(h.secs)}` + (h.treats ? `, ${plural(h.treats, 'treat')}` : '') + (h.drove ? `, ${mins(h.drove)} driven by you` : '')]] : []),
      ['Brain size', `${neurons.length} layer${neurons.length === 1 ? '' : 's'} of ${neurons.every(x => x === neurons[0]) ? neurons[0] : neurons.join(' and ')} neurons, ${links.toLocaleString()} connections`],
    ];
    const dl = el.querySelector('dl');
    for (const [k, v] of facts) { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = k; dd.textContent = v; dl.append(dt, dd); }
    const row = el.querySelector('.row'), btn = (t, fn, primary) => { const x = document.createElement('button'); x.textContent = t; x.onclick = fn; if (primary) x.className = 'primary'; row.append(x); return x; };
    btn(b.name === inUse ? 'Stop hunting with it' : 'Hunt with this one', () => { YS.store.set('ys-climb-brain', b.name === inUse ? '' : b.name); YS.store.flush(); show(); YS.ui.toast(b.name === inUse ? 'The robots will use their own brain' : `${b.name} will hunt with you!`, 1300); });
    if (canPick) btn('Which hunt was better?', () => openPick(b), true);
    cards.append(el);
    chart(el.querySelector('canvas'), YS.Hunter.curve.points(m));
  }
  if (!canPick && server) cards.insertAdjacentHTML('afterend', '<p id="note2" style="color:var(--dim)">To show a brain which of its hunts was better, a grown-up switches recordings on (on the account page).</p>');
}

// ---- a clip: a brain hunting in the training env, a frame at a time, drawn as the Fly hunt draws ----
const CLIP_DECISIONS = 100; // 10 s
function Clip(box) {
  const canvas = box.querySelector('canvas'), g = YS.Gfx(canvas, { fog: [0.16, 0.2, 0.24], fogK: 0.00085 });
  if (!g) return null;
  const cam = YS.Camera({ fov: 60, near: 0.3 * L, far: 1400 }), count = box.querySelector('span');
  const C = { done: true, senses: [], acts: [] };
  let env, S, net, logStd, mind, rnd, obs, frame, acc, view;
  C.start = (brain, seed, level, rolls) => {
    net = brain; logStd = brain.meta.std || YS.Hunter.std();
    env = YS.ClimbEnv(); obs = env.reset(seed, level); S = YS.ClimbScene(g, env.match.sdf);
    mind = net.sizes[0] > N_S ? YS.Hunter.mind() : null; rnd = YS.seeded(rolls);
    frame = ENV.REPEAT; acc = 0; C.done = false; C.senses = []; C.acts = [];
    view = { t: env.d.sp.p.slice(), arm: 5 * L };
    count.textContent = '';
  };
  function decide() {
    const q = new Int8Array(N_S); for (let i = 0; i < N_S; i++) q[i] = Math.round(Math.max(-1, Math.min(1, obs[i])) * 127);
    C.senses.push(q);
    const x = mind ? mind.see(obs) : obs, o = YS.Brain.forward(net, x), s = YS.Hunter.sample(o, logStd, rnd);
    if (mind) mind.did(YS.Hunter.meant(o, s.raw));
    env.act(YS.Hunter.action(s.raw)); frame = 0;
  }
  C.tick = dt => {
    if (!env) return;
    acc = Math.min(acc + dt, 0.1);
    while (!C.done && acc >= ENV.DT) {
      acc -= ENV.DT;
      if (frame === ENV.REPEAT) decide();
      env.frame(); frame++;
      if (frame === ENV.REPEAT) {
        const r = env.settle(), a = r.info.act;
        // what it did, as a lesson's act row (recorder.js: ACT, then who steered (1: its brain) and treat)
        C.acts.push([+a.move[0].toFixed(3), +a.move[1].toFixed(3), +a.look[0].toFixed(3), +a.look[1].toFixed(3), +a.sneak, +a.leap, +a.glue, +a.snip, +a.light, +a.fan, 0, 0, 1, 0]);
        obs = r.obs;
        if (r.done || C.acts.length >= CLIP_DECISIONS) C.done = true;
      }
    }
    const caught = env.info.caught; if (count._v !== caught) { count._v = caught; count.textContent = caught ? '\u{1FAB0} ' + caught : ''; }
    draw(dt);
  };
  function draw(dt) {
    const d = env.d, sp = d.sp, M = env.match;
    view.t = lerp(view.t, add(sp.p, mul(d.aim.up, 0.7 * L)), damp(16, dt));
    const f = d.fwd(), dist = 6 * L, want = add(view.t, mul(f, -dist)), room = Math.max(0.5 * L, M.sdf.march(view.t, want, 0.5 * L));
    view.arm = room < view.arm ? room : view.arm + (room - view.arm) * damp(4, dt);
    cam.up = d.aim.up; cam.follow({ e: add(view.t, mul(f, -view.arm)), t: add(view.t, f) }, dt, Infinity);
    cam.update(g.resize(), dt);
    g.begin(cam);
    g.drawAll(S.scenery); S.fan(M.fan); S.strands(); S.lineOf(sp);
    g.drawAll(S.spiderOf(sp, { squint: d.charge >= 0 || d.sneaking, eat: d.eatT }));
    g.drawAll(M.flies.parts(g, M.t));
    g.blended(() => { S.lampPool(M.fan); S.shadows(sp); });
  }
  return C;
}

// ---- which hunt was better? ----
let picking = null, clips = null; // picking: {b, brain, seed, level, rolls: [a, b], A, B, chosen}
const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return btoa(s); };
const rand = () => Math.floor(Math.random() * 2 ** 31);
async function openPick(b) {
  const j = await fetch('/api/brains/get?name=' + encodeURIComponent(b.name)).then(r => r.ok ? r.json() : null).catch(() => null);
  if (!j || !YS.Hunter.fits(j)) { YS.ui.toast('This brain doesn’t fit this game any more', 1600); return; }
  const lv = levelOf(b), level = Math.max(0, Math.min(E_LEVELS.length - 1, Math.floor(lv ?? 0)));
  $('pick').hidden = false;
  clips = clips || [Clip($('clipA')), Clip($('clipB'))]; // made once: each holds a WebGL context
  const [A, B] = clips;
  if (!A || !B) { $('pick').hidden = true; YS.ui.toast('This browser can’t draw the hunts (no WebGL)', 1600); return; }
  picking = { b, brain: YS.Brain.load(j), level, A, B, n: 0 };
  $('picksub').textContent = `${b.name} at level ${level + 1}: ${E_LEVELS[level].name}. Two tries from the same start.`;
  next();
}
function next() { picking.seed = rand(); picking.rolls = [rand(), rand()]; play(); }
function play() {
  const P = picking;
  P.A.start(P.brain, P.seed, P.level, P.rolls[0]); P.B.start(P.brain, P.seed, P.level, P.rolls[1]); P.chosen = false;
  for (const id of ['clipA', 'clipB']) $(id).classList.remove('won');
  for (const id of ['pickA', 'pickS', 'pickB']) $(id).disabled = true;
  $('pickq').textContent = 'Watch them hunt…';
}
function choose(which) { // 1: the first, 2: the second, 0: the same
  const P = picking; if (!P || P.chosen || !P.A.done || !P.B.done) return;
  P.chosen = true;
  if (which) $(which === 1 ? 'clipA' : 'clipB').classList.add('won');
  const senses = [...P.A.senses, ...P.B.senses], all = new Int8Array(senses.length * N_S); senses.forEach((q, i) => all.set(q, i * N_S));
  const take = Array.from({ length: 16 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
  YS.ClimbRecorder.sender()({ take, part: 0, v: 1, bot: 1, layout: N_S, seed: P.seed, secs: +((P.A.acts.length + P.B.acts.length) / 10).toFixed(1), frames: [],
    samples: { n: senses.length, senses: b64(new Uint8Array(all.buffer)), acts: [...P.A.acts, ...P.B.acts] }, pick: [which, P.A.senses.length], end: 'pick' }, false); // (not keepalive: the browser caps those at 64 KB, and a pick is near that)
  P.n++;
  YS.ui.toast(`Thanks! That helps ${P.b.name} learn what you like`, 1400);
  for (const id of ['pickA', 'pickS', 'pickB']) $(id).disabled = true;
  setTimeout(() => { if (picking === P) next(); }, 1500);
}
$('pickA').onclick = () => choose(1); $('pickB').onclick = () => choose(2); $('pickS').onclick = () => choose(0);
$('again').onclick = () => { if (picking && !picking.chosen) play(); };
$('pickx').onclick = () => { $('pick').hidden = true; picking = null; };
addEventListener('keydown', e => { if (picking && e.code === 'Escape') $('pickx').onclick(); });
YS.loop(dt => {
  if (!picking) return;
  picking.A.tick(dt); picking.B.tick(dt);
  if (picking.A.done && picking.B.done && !picking.chosen && $('pickA').disabled) {
    for (const id of ['pickA', 'pickS', 'pickB']) $(id).disabled = false;
    $('pickq').textContent = 'Which one hunted better?';
  }
});

show().catch(() => say('The arcade server didn’t answer. Try again in a moment.'));
YS.brainsPage = { show, openPick, choose, get picking() { return picking; }, Clip };
}
