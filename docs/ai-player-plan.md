# AI spider for the Fly hunt: what's there now, and a phased plan

Status: **phases 1–10 built** (approved 2026-12-06 with the recommendations in section 4; phases 2–9 started 2026-12-07, phase 10 on 2026-12-08). Left for later: the rendered 8-eye view and NEAT.

### Phase 1 as built
- `games/climb/driver.js` holds one spider's controls as verbs (look, power up, leap, glue, snip, flip, uppies, walk axes), the same verbs for a person and a robot. `pilot.js` turns keys, mouse, touch, buttons and a game controller into them. `match.js` steps any number of drivers with no page. `senses.js` gives the eight-eye senses as a 117-number vector with a named layout (`YS.SENSES.layout`). `bots.js` is the scripted hunter. `ENGINE.md` covers all of it.
- Robots join with the Robot button (B), at most 2 per page, or with `?bots=N` (`&botlevel=easy` for a slower, blurrier one). The server names them "🤖 …", lets only their own page speak for them, never makes one host, and sends them home with their page. **The home server needs a restart for this part.**
- Replay check (`tools/replay-harness.js`, `tools/harness.py`): with no robots, the game is bit-identical to the old build, every frame for 6000 frames (seeds 3, 7, 11: hash `cec846eb` for seed 7). It notices a 0.1% change in leap speed in the first frame.
- Cost: with no robots, nothing changes. Each robot looks 10 times a second: its senses take 0.75 ms on average (2.4 ms at most). The sight test now checks only the solids whose bounding balls come near the line, and it agrees with the full test on 2640 random lines out of 2640. With two robots, a whole game step averages 2.1 ms (p95 3.6 ms), against 1.1 ms alone.
- **Baseline (scripted robot, normal level, 12 seeds × 3 min, headless at 10–20× real time): 0.14 catches a minute (5 catches), 5 hits from 7 leaps.** Its leaps are accurate. Most of its time goes on wandering and following buzzes: finding a fly that sits still long enough to stalk is the hard part, and that is where a learned brain can beat it. A random pilot catches 0.
- Not done from the plan: an energy meter (it belongs with phase 2's rewards), and a two-browser host handover test with a robot in the room (the server rules were tested directly instead).

### Phase 2 as built
- **The env** (`games/climb/env.js`): `YS.ClimbEnv().reset(seed, level) → obs`, `step(action) → {obs, reward, done, info}`. One decision = 6 frames of 1/60 s. Actions are the person's controls (`move`, `look`, `sneak`, `leap` held, and presses of `glue`, `snip`, `light`, `fan`; the switches can be flipped at most once every 5 s). Observations are the 117 senses. Energy (robots only) drains over 90 s, and a fly gives back half of it; the hunt ends at 0, or after 5 minutes. Rewards: +1 a fly, +3 a golden one, −0.5 for a fall of more than 30 cm with no safety line, −0.001 a decision. `info` counts leaps, falls, flings off the fan and switch flips for the hack watch.
- **Practice levels** (`YS.ENV.LEVELS`): 0 one still fly near the spider that never notices it · 1 three flies sitting nearby · 2 slow flies · 3 flies (lamp off) · 4 flies and the lamp · 5 the whole kitchen (lamp and fan at random).
- **Determinism**: `YS.seeded` goes through the match. The web strands' ids now come from it as well, which was the last unseeded randomness in the simulation. The same seed and actions give the same run: "Run it twice" in the gym hashes every observation and reward from two separate workers, and they come out identical. A worker also matches the page.
- **Faster `sdf.solid`**: a lazily built 4 cm grid over the kitchen. Each cell keeps only the solids that could be nearest anywhere in it, in their original order, so it gives exactly the old answer: 300,000 random points, 0 differences, and human play is still bit-identical (seeds 3, 7, 11). One spider went from 22× to 49× real time. `sdf.smooth` (the blended surface the spider walks on) still looks at every solid, because blending depends on order.
- **The robot gym** (`play/trainer.html`, not in the Play menu): Web Workers made from the page's own text (build.py's new `"worker"` scripts and `/*WORKER*/` slot). **7 workers run 194× real time** (about 1,900 decisions a second), so one sim-hour takes about 20 s. It has live counts and `YS.gym.bench({level, policy, hunts})`, a fixed-seed evaluation of whole hunts.
- **Recording** (`games/climb/recorder.js`, opt-in): "Teach the robot spiders (a grown-up's switch)" on the account box. When it's on, the Fly hunt's match is seeded. Every frame's length (in steps of 10 µs), the walk axes and each verb used go to `POST /api/recordings` every 8 s and when the page goes away: `data/recordings/<player id>/<take>.jsonl`, at most 50 MB a player. Ten times a second it also sends the senses (as int8) and that tenth of a second's action, so recordings stay useful after the game changes. The server accepts only numbers, short control words and base64, so no free text gets in. A player can see how much there is and delete it all; `/api/recordings/takes` and `/take?id=` give back only their own. It's on at home and off with `--public` unless `--recordings on`. A take is one visit hunting alone: robots on the page are fine, and someone joining ends it.
- **Replay** (`YS.ClimbReplay(parts).run()`): a 19 s take recorded in the live game (keys, a fake game controller, two robots, a reset, the light and fan) replays exactly, from a fresh page fetching it from the server: the spider, both robots, every fly, the clock, and all 191 sense snapshots.
- **Bugs found and fixed**:
  - Since phase 1's split, every match added the fan's 13 moving parts to the kitchen's one shared list, so the live game drew a still copy of the fan blades and switch levers. Each match now has its own copy.
  - Each match also rewired the shared lamp lure to its own fan.
- **Changed from the plan**: the live game keeps its variable frame time, so human play stays bit-identical. Exact replay comes from recording each frame's length instead.

**Baseline** (`YS.gym.bench`, 28 seeded whole hunts a row, energy on):

| level | who plays | flies a minute | minutes a hunt | ran out of energy | reward a hunt | leaps | long falls |
|---|---|---|---|---|---|---|---|
| 0 one still fly | scripted | 8.65 | 3.95 | 46% | 31.8 | 549 | 0 |
| 1 flies sitting about | scripted | 4.12 | 2.65 | 96% | 9.3 | 318 | 0 |
| 2 slow flies | scripted | 0.05 | 1.56 | 100% | −0.86 | 3 | 0 |
| 3 flies | scripted | 0.02 | 1.53 | 100% | −0.88 | 2 | 0 |
| 4 flies and the lamp | scripted | 0.15 | 1.62 | 100% | −0.58 | 11 | 0 |
| 5 the whole kitchen | scripted | 0.11 | 1.56 | 100% | −0.76 | 6 | 0 |
| 0 one still fly | random buttons | 0.02 | 1.51 | 100% | −1.32 | 1387 | 25 |
| 5 the whole kitchen | random buttons | 0 | 1.50 | 100% | −1.35 | 1378 | 25 |

On the easy levels, when the scripted robot starves it is usually stuck: on seed 8 it circles the end of the counter 18 cm from a fly it can hear but not see. With moving flies it hardly ever gets close enough, and its leaps are the good part. A learned brain has plenty of room to beat it, and the easy levels give it something to learn from first. Gold, flings and switch flips were 0 or near 0 for both pilots.

### Phase 3 as built
- **`engine/brain.js`**: a small neural network in plain JS (tanh hidden layers, plain outputs), Adam with gradient clipping, and save/load as JSON (float32 numbers in base64). Its gradients match finite differences on 165 weights (worst relative error 0.25%, float32).
- **`games/climb/hunter.js`**: a brain as a hunter. It takes the 117 senses and gives 10 outputs: walk x and y, look yaw and pitch (as a share of 0.6 rad, the most a tenth of a second can turn), and yes/no for sneak, leap held, web, snip, light and fan. `YS.BrainPilot` plays it in the live game at 10 Hz, as the env does. Uppies are left out (they do nothing to the hunt).
- **The gym teaches by copying** ("Teach a brain by copying"):
  1. The scripted robot hunts in every worker (60,000 decisions over levels 0, 1, 0, 1, 2, 3, 4, 5), or the player's recorded hunts are read back.
  2. A worker teaches a 117-128-128-10 brain (32,906 numbers) on these, with the last eighth of each source kept back to test on. You see a loss curve, and a table for each control: R² for the numbers; for the yes/no ones, how often it's right and how many of the real yeses it catches. That table is the "moves like it" check.
  3. Then 3 coached hunts (DAgger): the brain hunts, the scripted robot watches through a pretend driver and says what it would have done, and the brain learns from that too. The brain that hunted best (on the same seeds each time) is kept.
  - About 5 minutes in all with 7 workers.
- **Two fixes that made copying work**:
  - *A steady robot to copy*: the scripted robot snaps its aim (up to half a turn, and an exact pitch) in one frame and lets go of a leap on the exact frame. A brain (or a person) can turn only 0.6 rad a decision and lets go only when a decision starts. The env's `scripted(env, level, {steady: true})` makes the robot live under the same limits, and it hunts about as well (8.25 flies a minute against 8.65 at level 0).
  - *Weights*: rare yeses first counted up to 20 times, which taught the brain to hold the leap button nearly always. Held buttons (leap, sneak) now count once, presses at most 5 times. Each number output's error is also scaled by its spread, so the aim's pitch (which changes only just before a pounce) is learned (R² 0.40, up from about 0).
- **Brains are kept** on the home server, for the player logged in (`/api/brains`; `data/brains/<player id>/`, at most 20; the server accepts only the network's numbers and a few fixed words), or downloaded and opened from a file. "Use in the Fly hunt" gives one to that player's robots from their next visit. When the hunt is being recorded the robots stay scripted, because a recording has to replay with the robots it had. `?brain=off` turns it off for a visit. **The home server needs a restart** for the brains API.
- **Checks**:
  - Human play is still bit-identical (harness seed 7: `cec846eb`, same: true).
  - A live take with a robot still replays exactly (75 of 75 sense snapshots, to int8 rounding).
  - The brains API refuses bad names, extra keys, free text in meta, the wrong size, bad base64, the wrong player, no login and another origin.
  - In the live game, two robots with a kept brain load it ("…wants to hunt too! (with the brain Copycat)"), walk about as much as scripted ones, and cost less per frame.
  - The recorder now marks a leap held at any moment in each tenth of a second, so short pounces aren't missed in the data.

**Results** (`YS.gym.bench`, the same 28 seeded hunts a row as the phase 2 baseline):

| level | who plays | flies a minute | minutes a hunt | ran out of energy | leaps | long falls |
|---|---|---|---|---|---|---|
| 0 one still fly | scripted | 8.65 | 3.95 | 46% | 549 | 0 |
| 0 | steady scripted (what's copied) | 8.25 | 4.36 | 32% | 427 | 0 |
| 0 | brain, first copy (snapping robot) | 0.78 | 2.46 | 96% | 120 | 1 |
| 0 | brain, copying the steady robot | 2.64 | 2.62 | 82% | 201 | 1 |
| 0 | **brain, final (weights fixed, 2 coached hunts)** | **6.34** | 3.78 | 57% | 480 | 1 |
| 0 | random buttons | 0.02 | 1.51 | 100% | 1387 | 25 |
| 1 flies sitting about | scripted | 4.12 | 2.65 | 96% | 318 | 0 |
| 1 | brain, final | 0.05 | 1.51 | 100% | 68 | 0 |
| 5 the whole kitchen | scripted | 0.11 | 1.56 | 100% | 6 | 0 |
| 5 | brain, final | 0.02 | 1.52 | 100% | 6 | 0 |

So the copied brain is far better than random and gets to 73% of the scripted robot when the fly sits still. With flies that can notice it (level 1 and up) it hardly catches anything. It is not scaring them off more than the robot does (12 flies spooked near each, on 4 seeds), and it spends more time near flies than the robot. It just doesn't land the catch. The likely reason is memory: the robot holds still for three looks to fix a fly's place, then pounces, and remembers where a fly went for 2 s. A brain that sees only this moment's senses can't count looks or remember. The next steps, for phase 4: give the brain a short memory (its last action, or a recurrent layer), then let it improve by reward (RL) from this copied start, up the practice levels.

### Phase 4 as built
- **A short memory** (`YS.HUNTER.MEMORY`, 22 numbers after the 117 senses; `meta.memory: 'short'`): what it meant to do last decision, what its front eyes last saw (and how long ago, up to 3 s), and how long it has been watching prey. Phase 3's main suspect was a brain with no memory, and with memory, copying alone does better: 7.31 flies a minute at level 0 (0 falls, 21% ran out of energy), up from 6.34. The memory keeps the *meant* action, not the rolled one. With the rolled one, any wobble got copied on into the next decision, because in the robot's examples one decision's action nearly always equals the last.
- **PPO** in the gym ("Practise"). Each lesson, 7 workers × 8 spiders play 128 decisions each (7,168), rolling the brain's actions: bell curves with learned widths for walk and look, coins for the buttons. A learner worker then runs 4 epochs of clipped PPO (0.2), stopping early past KL 0.03. A value brain (139-64-64-1) learns alongside, with GAE (γ 0.99, λ 0.95). The first 2 lessons only warm up the value brain. For the first 30 lessons it also keeps copying the scripted robot a little: the plan's BC term, weight 0.5 fading to 0. About 10 s a lesson.
- **Starting widths matter**: walking and looking are touchy. A width of 0.3 cut the copied brain's level-0 catch rate to a quarter, so they start at 0.15, 0.15, 0.08 and 0.05 (walk x, y, yaw, pitch) and are learned from there.
- **Rewards**: env.js's (+1 fly, +3 gold, −0.5 long fall with no line, −0.001 a decision), plus "hints" for prey in the front eyes, nearer and more nearly ahead. The hints are potential-based (γΦ′ − Φ, 0.3 by default), so they can't be farmed; in practice they summed to slightly below 0 a minute.
- **Curriculum**: it moves up a level when its last 40 hunts there average `YS.ENV.CURRICULUM[level]` flies a minute (6, 3, 3, 3, 1, 1, 1). A quarter of hunts are at a lower level, so it keeps those. **Two practice levels were added** (the env's levels are now 0–7), because the old step from level 0 to 1 was too big. A calm fly can just be walked into, but a fly that notices you can be caught only by sneaking in fast or leaping. Flies now have a `wary` share of their noticing distance (`flies.js`; undefined in the live game, so human play is still bit-identical, hash `cec846eb`):
  - 1 *flies that notice late* (0.4): even rushing in works;
  - 2 *flies that notice sooner* (0.7): walking works, running doesn't.
- **Hack watch** (each lesson): falls, fan rides and switch flips a minute, and hints earned in hunts with no catch. It warns past 1 flip, 0.5 rides or 1 fall a minute, or 0.2 hints without catches. Nothing was gamed: falls ≈ 0, rides 0, hints without catches ≤ 0. Rolling its button coins does flip the switches a lot (about 7 a minute), but that's noise from the coin, not a hack: no reward comes from it, and deterministic play flipped 4 times in 28 hunts.
- **Coaching when stuck** (`practise({coach: true})`; off by default): after N lessons at a level with almost no catches, the scripted robot coaches the brain there, as in phase 3. That's a short copying round, then practice goes on. **It didn't help**: at level 2 it stayed about 0.1–0.5 flies a minute, and coaching every 10 lessons wore down levels 0 and 1.
- **Not done**: Net2Net growth (no plateau reached where a bigger brain was the limit) and a weekly league. The every-level test ("The brain against the scripted robot, at every level", `YS.gym.suite`) serves as the seeded eval suite.
- Kept brains now carry `memory`, `std` (the widths), `level` and `steps` (decisions practised); the server checks each. Phase 3 brains with no memory still load and play.
- `YS.gym.bench({..., sample: true})` plays the brain rolling its actions, as in practice.

**Results**: "Practised L1", 1.16M decisions practised (32 sim-hours, about 25 minutes of practice) from a memory brain that copied the robot. 28 seeded hunts a row:

| level | brain (deterministic) | brain (rolling, as in practice) | scripted robot |
|---|---|---|---|
| 0 one still fly | **12.35** (71% ran out) | **14.79** (54%) | 8.65 (46%) |
| 1 flies that notice late | **10.55** (86%) | 6.46 (96%) | 7.99 (39%) |
| 2 flies that notice sooner | 0.02 | 0 | 4.79 |
| 3 flies sitting about (old 1) | 0.05 | 0 | 4.12 |
| 4 slow flies | 0 | – | 0.05 |
| 5 flies | 0 | – | 0.02 |
| 7 the whole kitchen | 0 | – | 0.11 |

- **Where it beats the robot**: on the first two levels it catches more flies a minute than the scripted robot, by walking or rushing straight in (0 leaps at level 0).
- **Where it falls short**: its hunts are hit or miss. At level 0 it either catches about 100 flies in 5 minutes, or gets stuck early (deterministic play can repeat one thing forever) and runs out of energy.
- **Level 2 is where it stops**: it needs to slow to under 6.3 cm/s (or sneak) for the last few centimetres, and it rushes in at 6–12 cm/s. Practice alone, the hints, and coaching haven't taught it that yet.
- **Next to try**:
  - a finer curriculum on speed;
  - a reward for being near prey *slowly* (still from the senses);
  - more lessons per level;
  - and phase 5's people in the loop: someone sneaking up on flies is just what it needs to copy.

### Phase 5 as built
- **Take the wheel** (🎮 Drive, G; shown while a robot is along): the player's hands (`HumanPilot.drive`) and the camera move onto the nearest robot; its own pilot waits and the player's spider stands still. G again (Give back) hands it back, and the brain's short memory starts afresh. Reset while driving puts the robot back at the start.
- **Treats** (Treat, T): a glow-jelly treat tossed to the nearest robot within 80 cm. It homes in on the robot, so a moving robot still catches it (a straight arc aimed ahead missed a walking robot). The robot munches and cheers ("Good spider, Boing!"). One every 10 s at most. There's no separate "Good spider!" button: the treat is the praise.
- **Lessons** (recorder.js `YS.ClimbLessons`; the same grown-up opt-in as recordings): a robot with a learned brain keeps a take of its own (`bot: 1`): its senses and actions ten times a second, who steered (its brain, or the player at the wheel) and when a treat landed. Samples only: a brain's hunt isn't replayed. The server takes `bot` as its one new key.
- **Recordings of her own spider**: the replay rule stands (a take must replay exactly), so a take now ends when a brain's robot comes (`end: 'brain'`) or she takes the wheel (`'wheel'`). Before, a picked brain was simply not used while recording; now the brain comes, and its lessons start. Her recordings for "Copy my recorded hunts" come from hunts with no robot or a scripted one.
- **In the gym**, "Lessons from the Fly hunt" fine-tunes the open brain by copying (DAgger with the player as the coach, and treats as reward-weighted copying): her driving counted 3 times, the brain's own actions in the 2 s before each treat twice, everything else it did once (so learning a few minutes of lessons doesn't wipe out how it hunts). Treats at most one per 10 s keep the credited share small (at most 20 of every 100 decisions). Practice can also keep copying the lessons a little ("Copy my lessons too"). Kept brains carry `lessons` (decisions learned from).
- **Not measured yet**: whether her lessons get it past level 2. That needs real lessons from her (sneaking up slowly is what it lacks), then a before/after on the every-level test.
- Human play with no robot is still bit-identical (the replay harness, seeds 3, 7 and 11, old build against new).
- **Pick the better hunt** is on the new **brains page** (Robot brains, in the Play menu), not after a Fly hunt round (the Fly hunt has no rounds, and a brain's live hunt can't be replayed): two 10 s clips of the brain at its level, the same seed, its own rolls in each (as in practice), played by the env a frame at a time (`env.act` / `frame` / `settle`, which `env.step` is now made of: the gym's hashes are unchanged) and drawn by the Fly hunt's drawing (now `scene.js`). "Watch again" replays them exactly. A pick is kept like a lesson (`pick: [which, n]`, recordings on only). Instead of re-simulating from seed + actions, it keeps what the brain sensed and did (about 40 KB a pick), so it still works after the game changes.
- **What she likes**, in the gym: a Bradley-Terry model (a `[127, 16, 1]` brain scoring each decision; a clip scores its mean), shifted and scaled to mean 0, spread 1. Practice can add `0.003 × tanh(score)` a decision (at most 1.8 a minute, about two flies), shown on each lesson and in the hack watch. Checked: on the same seed, the play is identical and the returns move by at most 0.03 with it on.
- **The brain stats page** (the same page): a card a brain with a level (1-based for her: `floor(skill) + 1`, the practice level's name, and a bar to the next), a chart of its level as it learned (`meta.curve`: added by practice once a level has 20 hunts, and by a measurement after teaching and after lessons), how it learned and how many sessions (`meta.rounds`), practice (decisions and hours of hunting), her lessons and picks, how it has done hunting with her in the Fly hunt (flies, time, treats, time driven; the `ys-climb-brainlog` setting) and its size (layers, neurons, connections). Brains kept before this have no curve yet: they show the level they practised at.
- **The eye view** (Eyes, V, in the Fly hunt): a panel drawn from the senses ten times a second, only while open: the four motion eyes all round (smudges), the front eyes' tunnel (named things with distances, depth tint), light and buzz. V cycles your spider (or the one you drive), each robot, off. Play is bit-identical with it open (harness, seed 7). The rendered 8-eye view (framebuffers) is left for later.
- The dock now has ten buttons and wraps onto two rows.
- **Not measured yet**: whether her picks help. They'd need a few dozen picks, then practice with and without "Follow my picks" on the every-level test.

### Phase 6 as built
- **The brain view** (`games/climb/brainview.js`, canvas 2D) in the Fly hunt: the Brain button (N), shown while a robot with a learned brain is along. Inputs in labelled groups (front eyes 1–3, depth, side and back eyes, buzz, light, body, memory), the two thinking layers, the outputs with their values (yes/no ones say "yes" when they would). Neurons glow warm or cool with their values; about 2000 of the 35,000 connections are drawn (each layer's share by the square root of its size, its strongest), warm or cool by sign, brighter while their neuron is busy, at 15 frames a second. Closed, it costs nothing: the brain isn't even asked for its layers.
- **Slow-mo**: open, the game runs at a quarter speed, only when hunting alone (a toggle in the panel). While she drives the robot, it shows its brain resting.
- **Tap a neuron**: an input says what it senses, an output what it does. A thinking neuron says which three things it listens to most (and whether they excite or calm it), and shows the three moments it fired hardest (a second or more apart, kept as the hunt goes on), each drawn by the eye view from the senses it had then (`YS.SpiderSenses.decode`).
- **Snapshots and the time-lapse**: the gym keeps up to 24 snapshots of a brain as it learns, a byte a number (about 47 KB each for a 2 × 128 brain). That's its random start, after each round of copying, every 10 practice lessons and after lessons, thinned like the curve. The server keeps them with the brain (`/api/brains/ckpt`). On the brains page, "Look inside" shows the brain thinking about one moment, with a scrubber over its snapshots and "Watch it learn", which blends each into the next: random static, then pathways.
- Not done: new neurons appearing as it grows (brains don't grow yet: Net2Net is still to come), and NEAT.
- Human play with no robot is still bit-identical (the replay harness, seeds 3, 7 and 11).

### Phase 7 as built: growing brains
- The plan had no phase 7; it's the piece phases 4 and 6 left: brains that **really grow** (section 2, decision 3).
- **Net2Net's wider net** (`YS.Brain.widen`): a new neuron copies one already there, and the two share what it said to the next layer (random shares that add up to all of it), so the brain hunts as before. Checked: outputs move by at most 0.001 (the copies' whisper of noise, there so they can tell themselves apart as they learn), and a brain hunts identically before and after (0.63 flies a minute both, the same 14 seeded hunts).
- **When**: "Grow it now" in the gym, or by itself in practice ("Grow when it's stuck", on by default): 40 lessons at a level without a 10% gain there. 32 more neurons a thinking layer each time, up to 192 (a 2 × 192 brain is 351 KB kept; the server takes 512 KB). The learner reloads the grown brain (fresh Adam state) and keeps its copying examples. Tested with a short trigger: it grew at lessons 12 and 15 and practised on.
- **Seen**: the brains page's time-lapse fades new neurons in, ringed green; the curve marks each growing with a green +; the card says how many times it grew. Snapshots keep their growings when thinned.
- **Not measured yet**: whether growing helps it past a level it was stuck on. That needs long practice runs, grown against not.
- Also: a **Home** button (H) sends the nearest robot home (Robot now stops at two), and recordings are easier to find: a red "Recording for the robot gym" dot in the Fly hunt (and why it stopped), and how-to notes in the gym and the Wardrobe. A recording replays exactly with robots going home in it (203 of 203 sense samples). Human play is still bit-identical (seeds 3, 7, 11).

### Phase 8 as built: flies a spider can catch
- Why: practice stalled where the flies fly free (level 4 up). Measured, the scripted robot caught **0.02 flies a minute at level 5** (flies, lamp off) and 0.11 in the whole kitchen, against 4.1 with flies sitting nearby (level 3). In the live game it's the same for a person: flies far off, under the table, on the window glass.
- **Trapped under the table**: a fly flew straight at a random goal; one below the table with its goal above stayed pressed against the underside for good. With the lamp off, flies spent **39% of their time flying under the table** (24% with it on). Now a fly only picks goals and landing spots it can see (`sdf.march`), and gives up on one it gets no nearer to for 2.5 s: 3% (2%).
- **Landing where a spider can pounce**: never upside down, nor above 2 m (but at the lamp). The window's flies land on its sill, not the glass: from the sill the scripted robot caught a fly on the glass 1 time in 6, on the sill 5 in 6 (the worktop: 6 in 6). Lures draw fewer (a landing 30%, a wander 25%, from 45% and 35%).
- **Somewhere to hunt wherever you are**: 60% of the other landings are 15–70 cm from a spider (any spider: robots and other players too). On the floor after a fall, one or two flies sat within a metre all the time. Tried on the same 10 hunts at level 5: 40% gave 0.13 flies a minute, 60% 0.89, 80% 1.34; 60% keeps the window and lamp worth visiting.
- **After a long fall**: a tip (once in two minutes at most) that Reset (R) goes back up to the counter; the hint says so too.
- **Result** (scripted robot, 28 seeded hunts a level, before → after): level 4 (slow flies) – → 0.69, level 5 0.02 → 0.89, level 6 – → 0.75, level 7 0.11 → 0.82. Level 3 is unchanged (4.12 → 4.04: its flies are placed by the env). The gym is still deterministic ("Run it twice", 3 seeds).
- **What changes for people**: this is a change to the game itself, so human play is no longer bit-identical to the build before (new replay hashes, seeds 3, 7, 11: `52791748`, `b80ed8d5`, `48a9706`). Takes recorded before it don't replay exactly any more (their flies went elsewhere), but their samples (senses and actions) still teach by copying. Kept brains still fit (the senses are the same) and should find more to catch.
- **Not measured yet**: practice from level 3 up with the new flies. The free-fly levels still ask for 1 fly a minute to move up (`CURRICULUM`), a bit more than the scripted robot manages (0.7–0.9). (Phase 10 measured it and lowered them.)

### Phase 9 as built: the crab walk, for people and robots
- **People** (asked for: walking like a first-person game, to crab-walk while doing uppies): the spider keeps facing where you look as it walks. A / D (and the sticks' sideways) step sideways, S backs up; before, it turned to face whichever way it walked. Measured in the live game: holding W, S, A or D, the body stayed 0° off the look, and moved straight ahead, back, left or right. Uppies work while crab-walking. The leap still goes where you look.
- **Robots too** (`YS.ClimbDriver.ROBOT_CRAB`, on): the brain's and the scripted robot's axes say `crab`, so they face where they look, as a jumping spider keeps its big front eyes on its prey. Above all, her recorded hunts are crab walks now, and a brain copying them should move as she did. Walking, a robot in the live game stayed 0° off its aim (20 samples). The brain's inputs and outputs are unchanged: a kept brain still fits.
- **Measured** (on the same seeds, crab off → on, 6 hunts each, single page): scripted robot level 3 3.93 → 5.02, level 5 1.01 → 0.88; a kept brain ("Curve test") level 2 0.19 → 0.75, level 3 0.47 → 0.39. With the gym's workers (28 hunts, against phase 8): level 3 4.04 → 4.08, level 5 0.89 → 0.72, level 7 0.82 → 0.86. About the same: it neither helps nor hurts the scripted robot much, and kept brains still hunt. The gym is still deterministic (Run it twice, 2 seeds).
- **Recordings**: frames keep it as flag 4; takes from before it replay without (exactly, as before). A new take with 642 crab-walking frames replayed exactly (250 of 250 sense samples, and the spider ended in the same place).
- **Human play changes on purpose**: new replay hashes (seeds 3, 7, 11: `bd239491`, `69f9218d`, `2d138f47`). The harness's made-up input was written for the old walk, so it catches fewer flies now; it checks sameness, not skill.
- **Not measured yet**: copying her new (crab) hunts, and practice from level 3 up, against brains from before.

### Phase 10 as built: measured, and tuned so brains climb
- The plan had no phase 10; this one measures practice with phase 8's flies and phase 9's crab walk, and fixes what held it back. Before it, no brain had got past level 2.
- **The robot a brain learns from, measured** (28 seeded hunts a level, flies a minute; "steady" is the scripted robot under a brain's limits, what's copied):

| level | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| scripted robot | 9.31 | 7.28 | 4.69 | 4.08 | 0.61 | 0.72 | 0.57 | 0.86 |
| steady (what's copied) | 8.18 | 5.46 | 2.94 | 2.63 | 0.29 | 0.59 | 0.59 | 0.63 |
| old goal to move up | 6 | 3 | **3** | **3** | **1** | **1** | **1** | – |
| **new goal** | 6 | 3 | 1.75 | 1.5 | 0.2 | 0.35 | 0.35 | – |

- **Finding 1: the goals asked more than the teacher can do.** From level 2 up, moving on needed more flies a minute than the steady robot catches. The goals are now about 60% of it (`YS.ENV.CURRICULUM`). A brain's level (its `skill`, the brains page's bar) is measured against these, so kept brains may show a higher level than before.
- **Finding 2: practice judged it on its wobbly hunts.** Practice hunts roll the brain's actions (a wobble on every walk and look, coins for the buttons). The Fly hunt plays its likelier choices, and on hard levels that hunts about twice as well: at level 2, "Curve test" caught 0.3 flies a minute rolling and 0.65 for real; 0.88 and 2.38 at lesson 71 below. Now, once the rolled rate is halfway to the goal, every 10 lessons it also hunts its own way on 14 set hunts, and that can move it up too (the lesson's row shows "its own way: …").
- **Tried and dropped**: a reward for creeping slowly with prey close (potential-based, like the hints). Over 80 lessons at level 2 it did worse than without (0.22 flies a minute against 1.09). Skipping level 2 (practising from level 3) didn't help either: about 0.1 at level 3 after 50 lessons. What the brain lacked there was found by measuring where flies noticed it: it walks up at about 6 cm/s, right at the run speed, and is noticed 1.6 cm away, too far to lunge (the robot leaps from about 1 cm).
- **Result**: "Curve test" (stuck at level 2 for 0.7M decisions), from level 2 with the new rules (seed 1): up at lesson 71 (its own way 2.38), up at 87 (2.35), and on (seed 3) through levels 4, 5 and 6 at lessons 10, 28 and 41, to the whole kitchen. About 33 minutes of practice in all (200 lessons). Kept on the test server as "Phase ten top". Hunting its own way (28 hunts a level):

| level | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| "Curve test" before | 9.44 | 3.67 | 0.65 | 0.38 | 0.28 | 0.23 | 0.30 | 0.29 |
| "Phase ten top" | 8.01 | 5.01 | 3.36 | 2.15 | 1.19 | 1.45 | 1.59 | 1.70 |
| scripted robot | 9.31 | 7.28 | 4.69 | 4.08 | 0.61 | 0.72 | 0.57 | 0.86 |

  Where flies fly free (levels 4–7), it catches about twice as many as the scripted robot. It lost a little at level 0 (a quarter of practice hunts are at lower levels, which keeps most of it).
- **Finding 3: the switches.** It had taken to tapping the light and fan switches, about 3 times a minute (no reward or cost either way, so nothing stopped it). Flipping doesn't help it: switches blocked, it caught 1.55 flies a minute at level 5 (1.51 with) and 1.39 at level 7 (1.57). In the Fly hunt that would make her lamp flicker. Now a flip costs a little in practice (`YS.ENV.FLIP`, −0.05; 40 more lessons halved its flips to about 1.3 a minute, catches the same), and in the Fly hunt a robot's brain flips a switch at most once every 30 s (`BrainPilot`; checked with a brain told to always flip: 0, 30, 60, 90 s).
- The gym is still deterministic (Run it twice, 2 seeds, level 7, the brain). Human play is still bit-identical (the replay harness, seed 7, old build against new: same, `69f9218d`); only the gym's rewards, its level goals and a robot brain's switch flips changed.
- **Not measured**: copying her crab-walk recordings (the home server's recordings are all from before phase 9), and practice from a freshly taught brain all the way up.
- **Measured after (2026-12-08): practice keeps copying the scripted robot at first, even for a top brain.** Practice copies it for its first 30 lessons (`bcWeight`, fading from 0.5), there so a newly taught brain doesn't forget what it copied. For a brain that already beats the robot, that looked like a pull back toward a worse teacher. Measured on "Phase ten top" (30 lessons at level 7, seed 1, then 28 set hunts a level, its own way), flies a minute at levels 2–7: before 3.36 2.15 1.19 1.45 1.59 1.70; with the copying 5.53 3.35 1.41 2.09 2.03 1.83; without 3.89 1.96 1.04 1.75 1.66 1.54. With it won at every level, and without was worse than before at levels 3, 4 and 7, though its practice hunts (rolled) caught more at level 7 (1.15 against 0.99 a minute). Copying seems to keep its likeliest moves, the ones the Fly hunt plays, sensible while practice shakes things up. So the copying stays. (One seed: the gaps are large and all one way, but a second seed would make it surer.)
- **Measured after (2026-12-08): brains don't leap, and a bonus for pounces doesn't teach them to.** Leaps a minute over 14 set hunts, the scripted robot against "Phase ten top": level 2: 4.46 against 0.02; level 4: 0.70 against 0; level 7: 0.92 against 0. Sneaking straight in always works: a fly notices a sneaking spider at 1.3 L and takes `REACT` 0.2 s to go, and a full-speed sneak covers the 0.68 L to `CATCH` in about 0.19 s. So practice never finds a leap that pays more. Copying her leaps doesn't stick either: holding leap is a small share of her tenths, held buttons count once in copying (phase 3: counted more, brains held them all the time), and in the Fly hunt a brain presses only above even odds.
  Tried: `ENV.POUNCE`, extra reward for a fly caught by a leap (or within 0.5 s of landing it). 30 lessons at level 7, seed 1, then 28 set hunts a level, flies a minute (leaps a minute) at levels 2–7:

  | bonus | 2 | 3 | 4 | 5 | 6 | 7 |
  |---|---|---|---|---|---|---|
  | 0 | 5.53 (0.09) | 3.35 (0.08) | 1.41 (0) | 2.09 (0.01) | 2.03 (0.04) | 1.83 (0.03) |
  | +0.5 | 1.30 (0.55) | 0.93 (0.36) | 0.82 (0.02) | 1.19 (0.16) | 1.06 (0.20) | 1.15 (0.06) |
  | +1 | 2.08 (0.45) | 1.86 (0.41) | 0.83 (0.07) | 1.38 (0.12) | 1.37 (0.15) | 1.34 (0.13) |

  (Bonus 0 repeats the run above exactly.) It leaps more, but its leaps hardly ever catch (pounces 0.05 a minute at most), and it catches far fewer flies. A bonus can't teach the hard part, aiming the leap and how long to hold it, from leaps tried by chance. So `POUNCE` is 0: kept so practice counts pounces (`info.pounces`, and in bench) and the gym can try sizes (`practise({pounce})`). What might work instead: a pounce the brain chooses but doesn't aim (pressing leap with prey close sets the aim and power as the scripted robot does), so that only *when* is learned.
- **Lessons wrecked a top brain, fixed (2026-12-08).** Learning from 2.3 min of lessons (16 s at the wheel, 2 treats) took "Phase ten top" from level 7.99 to 2.93; flies a minute at levels 0–7 went from 8.01 5.01 3.36 2.15 1.19 1.45 1.59 1.70 to 8.45 4.78 1.55 1.03 0.13 0.41 0.43 0.39. Copying the brain itself between her moments (a take doesn't say which brain was hunting) didn't stop it: 7.99 to 1.93. Learning far more gently did: 1 round at learning rate 1e-4, not 3 at 3e-4, kept it at 7.99. A fresh Adam moves every number about the learning rate a step, wanted or not, which a practised brain can't take. Now lessons are learned that gently, between her moments the brain copies itself, and the brain is measured before and after: if it got worse, it stays as it was (and Train says so).
- **The pounce instinct (2026-12-08): brains leap now.** `YS.ClimbPounce` (bots.js) is the scripted robot's pounce, pulled out to share (the scripted robot plays exactly as before: level 2, 14 hunts, 4.79 flies and 4.46 leaps a minute, both times). A brain robot that presses leap with prey in reach (a still fly in front, under 12 cm) gets it as an instinct: it aims, puts out a safety line, powers up and lets go by itself, and the brain's walk, look and leap wait until it has. Away from prey, leap works as held, as before. The same in practice (env.js) and the Fly hunt (`BrainPilot`); people's spiders don't have it. Thirty lessons at level 7 from "Phase ten top", seed 1, then 28 set hunts a level, flies a minute (leaps a minute) at levels 2–7:

  | | 2 | 3 | 4 | 5 | 6 | 7 |
  |---|---|---|---|---|---|---|
  | no instinct, no bonus (above) | 5.53 (0.09) | 3.35 (0.08) | 1.41 (0) | 2.09 (0.01) | 2.03 (0.04) | 1.83 (0.03) |
  | instinct, no bonus | 4.61 (4.31) | 3.73 (3.48) | 1.19 (0.35) | 1.63 (0.35) | 1.77 (0.47) | 1.74 (0.59) |
  | instinct, `POUNCE` +0.5 | 5.74 (3.26) | 4.66 (2.74) | 1.29 (0.35) | 1.81 (0.66) | 1.99 (0.60) | 1.88 (0.74) |

  With the bonus about three in four of its leaps catch (pounces 2.60 a minute at level 2, 0.52 at level 7), and it catches more than without the instinct at levels 2, 3 and 7, a little less at 4–6. So `POUNCE` is +0.5 again. That brain is kept as "Pouncer" (and `brains/Pouncer.json`, out of git).
- **The safety line catches later (2026-12-08).** It went taut 3 L (2.6 cm) below the take-off, a number from the 10 cm spider's days, so a leap down at a fly below was stopped short of it. Now 15 cm (`T.CATCH`), past the 12 cm pounce reach. And a brain's leap press with prey in reach but no leap that lands on it does nothing now (it went off as a plain leap). Before → after, same benches: scripted robot level 2, 4.79 → 5.03 flies a minute; Pouncer (not retrained), 28 hunts, flies (pounces) a minute: level 2 5.74 (2.60) → 5.77 (2.98), level 3 4.66 (2.03) → 5.26 (2.40), level 7 1.88 (0.52) → 1.87 (0.50).
- **Webs: where one would catch flies (2026-12-09).** Toward a level where flies never land, so a brain has to use silk. Flies spread over the whole kitchen (10 minutes, lamp on: no 20 cm cube held more than 0.7% of their flying time; busiest under the lamp and by the spider, where they like landing). Test webs hung for 10 simulated minutes, seed 5, one still spider on the counter, flies caught: an orb under the lamp (60 strands, 60 cm across) 8; twelve lines dropped from the lamp shade's rim to the table 4; an orb by the spider on the counter 1; an orb filling the window 0 (flies buzz 15–40 cm out from the glass). Against Pouncer's 1.9 flies a minute in the whole kitchen, only the lamp is worth it, and a spider keeps 34 strands, so lines dropped from the shade are the web to build. Flies now check their whole move against silk (`flies.js` `strandOn`), not only where it ends: a fly cruising at 0.5 cm a frame couldn't skip a strand (it catches across 0.53 cm), so the counts above didn't change, but a fleeing one (0.75 cm a frame) could.
- **Swing pounces (2026-12-09), the first commando move.** First, eating on the line: a spider swinging on its safety line always could eat, but eating was checked where it was each frame, and a fast swing (up to 2.2 cm a frame) passed through a fly between two frames (a 90 cm line from 85°: missed even dead centre). Now a fly is caught along the spider's whole move that frame (`flies.js` `nearest`, `M.prey`'s `from`; a jump of over 8 cm in a frame is a reset, not a move). Then the swing: the flight prediction can fly on past the line catching, swinging on it (`climber.js` `predict(…, {anchor, swing})`), and the pounce plans every leap with the safety line it glues first. For a still fly 6–45 cm below (`SWING_BELOW`, `SWING_REACH`), with no plain leap to it, `swingFor` searches leaps toward it along the surface, or mirrored, up and away, at four pitches, the power by a coarse look then golden sections (some 90 flights, ~0.13 s, not again until spider or fly moves), for one that swings through it or lands within 8 cm (`SWING_LAND`: then a pounce or a sneak; through it needs more aim than letting go on a frame gives). Tested on the side wall, flies 15–40 cm below, straight under and 6 cm to the side: 12 of 12 eaten (calm flies), 10 of 12 (flies that notice: two swings through it skimmed it and it flew). 8 cm below: no swing (the line catches after 15 cm), a sneak does. Benches: scripted robot level 3 5.03 → 5.28 flies a minute (leaps 4.73 → 4.94), level 8 1.00 → 1.01 (leaps 0.97 → 1.32); Pouncer unchanged (5.77, 5.26, 1.87 at levels 3, 4, 8): it hardly ever presses leap at a fly far below, so it needs a level where that's the way (next: flies on the walls).
- **Level 9: flies on the walls (2026-12-09).** The spider starts high on one of the kitchen's own walls, facing down it, with three flies sitting 15–40 cm below on that wall (eaten ones come back round about it, above or below). These flies feel footsteps: a spider moving on a surface within 15 cm (`feel`), sneaking or not, once it has stood a moment (`settled`: the thump of a landing isn't footsteps). So walking up and pouncing is out, and the way is from above. What building it turned up about the swing:
  - A leap on a wall can never come back to the wall: it drifts off as it falls, and nothing brings it back but the line. So there are no sideways pounces on walls, and landing near a wall fly is no use: on a wall a swing must go through it.
  - A swing hangs from where it took off and comes back almost straight under it: a fly 6 cm to the side was out of reach of any of 4,000 swings tried (nearest 1.9 cm, eating needs 0.55), 1.2 cm to the side out of reach of the planner. So a swing only goes for a fly within 1.2 cm of straight under (`SWING_ASIDE`), and getting right above it is the robot's job.
  - Clamping the line in the air (Web, in the air: people can too) at the fly's distance swings it round on a line that long, so flies nearer than the line's 15 cm catch can be swung onto too.
  - The planner's first look has to include leaping up and away and nearly flat to the wall: the swing that got a fly 31 cm below was one of those.
  - A swing has a few millimetres to spare, so the scripted robot (whose eyes wobble 1°) averages its readings longer first, about one per 3 cm.
  - A swing has the spider until it lands: the scripted robot used to climb its line on the way, and a brain could too.

  - What brains copy (2026-12-09): the scripted hunts they learn from didn't include the walls (`LEVELS` in the trainer: they now do, twice, a swing being a few moments of a long hunt). And the steady robot they copy (it turns at most a brain's turn in a decision, and used to let go only as a decision started) caught 0.06 flies a minute there to the free robot's 0.78: it let go up to a decision late, and its pounce aim, turned before it starts charging, was still turning when it let go. A brain has neither limit (pressing leap at a fly hands the aim and the letting go to the instinct, on the frame), so now the steady robot hasn't either. Steady, 12 hunts each: the walls 0.06 → 0.77, level 3 3.76 → 4.31, level 8 0.77 → 0.96.

  - A stepping stone (2026-12-09): Noodle, practising on the walls straight after the whole kitchen, caught 0–0.03 flies a minute for 40 lessons. Getting within a centimetre of straight above a fly, out of its feel, and only then pressing leap, is a lot to find by chance, and a brain that never catches one learns nothing there. So level 9 is now "a fly on the wall": one fly, 18–35 cm straight under the spider (within 1 cm to the side) and back straight under it when eaten, feeling footsteps as before. Pressing leap where it is works. Just pressing leap every 2 s: 0.22 flies a minute; the scripted robot 1.24 steady (1.30 free); Pouncer 0 (no leap on walls). Goal 0.75 (1.2 since flies came back). The flies on the walls are level 10. A brain at the walls before (code level 8) is now at the stepping stone. The other choice was an instinct that lines it up when it presses leap (sure to work, but the brain then doesn't learn to): kept in reserve, if a brain sticks on level 10.

  - Frightened wall flies come back (2026-12-09). Watching Noodle on the stepping stone: it walked straight down at the fly, as it had learned to in the kitchen, and the fly felt it at 15 cm and flew off, about the kitchen, for good. So a hunt there was one try, spent in its first 2 seconds, and 40 lessons of practice had next to nothing to learn from. Now a fly frightened off the walls' levels comes back to the wall after 2 s flying (`WALL_BACK`: below the spider again on the stepping stone). Noodle then had 26 tries in a hunt instead of 1. The robots, as brains copy them: the stepping stone 1.24 → 2.06 flies a minute, the flies on the walls 0.77 → 1.57; just pressing leap every 2 s still 0.22 and 0. Goals 1.2 and 0.95 (60% of the robot, as on the other levels).

  The scripted robot on walls: a still fly below, it crabs across, out of its feel, until it is within 0.4 cm of straight above it, then swings (or, with no swing from there, creeps up a little and looks again). The flies on the walls (then level 9, now 10), 14 hunts: 0.78 flies a minute (1.21 leaps); Pouncer 0 (it never presses leap there). Goals: the whole kitchen 0.6 (scripted 1.0), the walls 0.45. Other levels after all this: scripted level 3 5.28 → 5.10, level 8 1.01 → 0.97; Pouncer level 3 5.77 → 5.72, level 8 1.87 → 1.86.
- **Uppies for brain robots (2026-12-08):** a reflex in `BrainPilot`, not learned (practice hunts have no other spiders, and brains have no uppies output): another spider right in front (under 30 cm) and it does uppies, a wave, uppies, ta-da, at most every 20 s. Checked headless: a brain robot facing a spider 7.6 cm off did "Uppies!" at its first decision. A robot that leaps also raises its legs while aiming, as people's spiders do.

## 1. How the Fly hunt works today

### Pieces
| file | what it does |
|---|---|
| `games/climb/game.js` | One big closure that does everything: makes the world, reads input (keys, mouse, touch, gamepad), runs the rules, moves the camera, draws, plays sound, updates the HUD. Exposes `YS.climbGame` for debugging. |
| `games/climb/climber.js` | `YS.Climber(sdf)`: the fly hunt's spider. It is **kinematic**, not Verlet physics: `state` is `'stick'` (held at riding height above the nearest surface, `up` = surface normal) or `'air'` (ballistic flight, or swinging on a taut safety line). It has its own **fixed 120 Hz substep** (`T.DT`), with an accumulator capped at 0.1 s. |
| `games/climb/sdf.js` | The world as signed distance fields: `solids` (142 kitchen shapes), `strands` (web silk) and `bodies` (other spiders, as capsules). `smooth`, `exact`, `onSurface`, `march` (a ray march: **line-of-sight is already here**), `cut`. |
| `games/climb/flies.js` | 10 robot flies: fly → land → spook → flee, drawn to the window and the lamp, stick in strands. Takes an `rnd` function, so **it can already be seeded**. |
| `games/climb/fan.js` | Fan, lamp and wall switch. The blades are moving solids that carry and fling spiders, cut silk and bat flies. |
| `games/climb/together.js` + `engine/net.js` + `server.py` | Multiplayer (see below). |

### What the brief assumes that isn't quite true
- **The Fly hunt spider's legs are only for show.** In `climber.js` the body sticks and moves as a whole. The feet are placed on the distance field and bent with IK so they look right, but they don't hold the spider up. (The Verlet `YS.Spider`, whose legs do matter, is used by the other minigames, not this one.) This makes the AI easier: it really does only make high-level choices.
- **There is no separate hop.** Movement is walking (10.5 cm/s; Shift, a gentle stick or LT sneaks) and leaping: hold to charge 0–0.9 s, release to leap at 9–26 V, aimed where the camera looks. A leap does cover ground fastest.
- **There is no glow jelly, hunger or energy in the Fly hunt.** Web colour comes from the outfit (`YS.look`). Feed the Spider is a separate page with no shared state. Section 2 below suggests an energy meter for the AI.
- **Moving and leaping are relative to the camera.** WASD goes along `view.h` carried onto the surface, and the leap goes along `viewFwd()`. So the camera's heading and pitch are part of the controls. For the AI, "turn" means turning its own view.

### Game loop
`YS.loop` (requestAnimationFrame, dt clamped to 0.05 s) runs one closure that does all of this in order: gamepad poll → uppies → `input()` → `fan.update(dt)` → `crew.tick` → `sp.step(dt, inp)` (120 Hz substeps inside) → `crew.hunt` (flies) → camera → draw → HUD. Flies and the fan step **once per frame with a variable dt**, so the sim as a whole isn't fixed-step. Only the spider is. Simulation and rendering are tangled together in `game.js`, and the page stops (`throw 0`) when WebGL is missing.

### Input
Hard-wired, but it already narrows down to a few verbs. Keyboard, mouse, touch, pad and on-screen buttons all call these, so they're what an input layer would wrap:
`aimDown()` / `aimUp()` (charge and leap; while hanging, `aimDown` lets go), `glue()`, `cutLine()`, `flip('light'|'fan')`, `reset()`, `ups.down/up/move` (uppies), `lookBy(dx, dy)` (turn), and `input()` → `{move, sneak, reel, swing}`.

### Multiplayer
`server.py` is a relay: one room per game, up to 8 peers, and it keeps the room's strands. The host is the lowest-id peer still looking at its page. Each page is **authoritative for its own spider** and sends `Climber.snap()` 20 times a second. Other spiders are shown as `Climber.puppet`s 0.12 s late. The **host runs the flies** and sends `flies.snap()` 10 times a second. Other pages mirror them and `claim` what they catch. Fan switches are broadcast. One WebSocket = one spider, and the server puts the logged-in player's name on it.

### Measured headless speed
Run in the browser pane: the spider + 10 flies + the fan, no drawing, one core: **≈1,600 sim frames/s ≈ 27× real time**. Most of the cost is every distance query looping over all 142 solids. A coarse spatial grid (a broadphase) should give several times more, and would also make the game a little cheaper for human players.

## 2. Key decisions (recommendations)

1. **Where to train: in the browser, in plain JS. No TF.js and no Python bridge to start with.**
   - The sim only exists in JS. Python (with no numpy or torch installed yet) would have to drive a browser over a WebSocket every step, and that round trip costs more than the tiny network does. Porting the sim to Python would mean two physics engines that slowly drift apart.
   - The brain is a small MLP (~10–40k weights). Forward, backward and Adam in plain JS fit in ~300 readable lines (`engine/brain.js`), like a grown-up version of a Snake agent. The same code runs training and the live game. No ONNX, and no 1 MB+ library in pages that are built to be single self-contained files.
   - Throughput: about 7 Web Workers on this 8-core machine, each running ~8 matches at once, gives roughly 150–200× real time even before the broadphase. At 10 decisions per sim-second, 1M decisions ≈ 28 sim-hours ≈ **10–15 minutes of wall time**. The RTX 3080 Ti isn't needed at this network size.
   - Escape hatch: if the brain later needs to be big (e.g. a pixel-based eye view), add a Python + PyTorch learner that receives batches from the same workers. That's an optimisation for later, not phase 1.
   - Everything stays on this machine. The trainer is a page the home server serves, and checkpoints go into `data/` through a new local endpoint. `YS.store` won't do: its 128 KB per-value cap is too small for checkpoints and recordings.
2. **The AI controls a spider through exactly the verbs a human does.** A `Pilot` interface. A leap is "hold charge, then release", taking the same real time as a human's, with no instant max-power leap.
3. **Brain types:** **"Hunter"** = PPO on an MLP that **really grows**: when learning plateaus, its layers are widened Net2Net-style. The new neurons start as copies, so behaviour doesn't change, and then they specialise. That gives a brain that visibly grows new neurons and connections while still using PPO and the human-play recordings. **NEAT ("Sprout")** comes later as an optional second brain type. It grows more dramatically from nothing, but it can't learn from recordings and is much less sample-efficient. Good for the brain view, weak as the main hunter.
4. **How the AI joins a match:** inside a page, as a "companion" spider with **its own WebSocket**, so to everyone else it's an ordinary peer. The server labels it (`🤖 <name>, <owner>'s spider`) from the `hi` message, and caps it at 2 bots per player, since you plan to go public. This works solo from disk too (no network), on the iPad, and from a dedicated "bot tab" on the server PC.
5. **Energy (new, AI-only at first):** a hunger meter that drains slowly and refills with catches. It gives the brain a sense to act on and a natural end to an episode. It stays off for humans unless you want it.

## 3. Phases

Each phase ends with something playable, and none of them change how the game feels for humans. Phases 1 and 2 carry the risk, because they refactor `game.js`. Everything after that is additive.

### Phase 1: Input layer, senses, scripted bot in a live match
**What changes**
- `games/climb/pilot.js` (new): `Controls` = `{move:[x,y], look:[dyaw, dpitch], sneak, leapHeld, glue, snip, light, fan, uppies:{held, l, r}, gesture}` per frame (edges as one-shot flags). `HumanPilot` gathers today's keyboard, mouse, touch, pad and button code into this. `game.js` then reads only Controls. Each spider gets its own `aim` (heading + pitch). The human's camera follows its aim, and a bot's aim is just turned by its brain.
- `games/climb/match.js` (new): pulled out of `game.js` with no DOM. It owns `sdf`, `fan`, `flies` and the rules (catching, fan riding and flinging, line cutting, switches), and steps any number of `{climber, pilot, aim}` spiders. `game.js` keeps drawing, camera, HUD and sound.
- `games/climb/senses.js` (new, documented): `YS.SpiderSenses.encode(match, spider) → Float32Array`, with a named layout (`SENSES.layout`) so the brain view can label it:
  - **Principal eyes (AME):** ±15° cone, `sdf.march` line of sight. The 3 nearest targets: identity one-hot (fly, gold fly, spider, fan blade, strand-stuck fly), accurate yaw and pitch in the body frame, accurate distance.
  - **Secondary eyes:** ALE (forward 120°), PLE left and right, PME left and right (side to rear) = 5 motion eyes. Each reports its 2 strongest moving blips: present, accurate bearing (sin/cos yaw, pitch), **coarse distance** (near/mid/far), speed. No identity, and things that are still are invisible. Line of sight applies to every blip. Movement is judged on world velocity (the spider's own motion is ignored), which is close to how real spiders hold still while they watch.
  - **Proprioception:** gravity and velocity in the body frame, stick / air / hanging, on strand / fan / spider, line state and length, leap charge, energy, 8 leg-touch values (each foot's gap to its surface, like slit sensilla), and a time-since-catch.
  - Optional noise and reaction delay, as **difficulty knobs**, so the bot can be made kind to a 7-year-old.
- `games/climb/bots.js` (new): the scripted behaviour tree. Motion blip → snap-turn (aim yaw += bearing) → wait for the front eyes to identify it → stalk (sneak while < 6 L) → judge distance → charge for the power that `sp.predict` (the existing leap preview) says lands on it → leap. Plus lay a line before leaping off edges.
- `together.js` / `net.js` / `server.py`: a companion spider = a second `YS.Net` connection with `hi.bot = {name}`. The server keeps the "is a bot" flag (a client can't fake it), shows a 🤖 name tag, and limits bots per player. A page ignores echoes of its own bot.
- UI: a "Bring a robot friend" button in the Fly hunt (and `?bots=N` for testing).

**Testing**
- **A replay check for the refactor**: before refactoring, record 60 s of my play as Controls (seeded flies). Replay it through the old and the new code; spider and fly positions must match to within float noise. This harness is also the start of section 5's recording.
- Senses unit checks in the page console: a fly behind the toaster doesn't show; a still fly shows only in the front eyes; a moving fly behind shows in the right PME with the right bearing.
- Scripted-bot benchmark: catches per minute over 20 seeded 5-minute matches, headless. That number becomes the baseline.
- Play two browsers with a bot in the room; check the tag, that its catches count, and how host handover goes.

**Effect on human players:** none at runtime unless a bot is added. The input refactor is the risk, and the replay check is how we catch problems. The page grows by ~20 KB. Each bot costs ~0.1 ms of sim plus sensing per frame (measured in this phase).

### Phase 2: Headless fast sim, gym environment, opt-in recording
- Fixed timestep for everything: decisions at 10 Hz (action repeat 6 frames, like a spider's glance-and-hold), match frames at 60 Hz, climber substeps at 120 Hz as now. Flies and the fan move to a fixed dt in the live game too, a small improvement for humans. A seeded RNG goes through `match.js` (fly spawns, strand ids, gestures). Determinism is checked: same seed + same controls → identical run.
- An sdf broadphase (a uniform grid of solid indices; strands and bodies stay as linear lists). Benchmarked before and after.
- `games/trainer/` → `play/trainer.html` (a new built page, not in the Play menu): a Worker pool, with each worker running N `ClimbEnv`s: `reset(seed, curriculumLevel) → obs`, `step(action) → {obs, reward, done, info}`. Workers get the engine and climb scripts through the build (a worker blob from the page's own source; no extra files).
- Recording (**opt-in toggle, off by default**, a grown-up switch on the account page): on the human's spider, `senses.encode` + Controls at 10 Hz, plus a seed and fly snapshots for replay. Stored in the player's own folder through a new `/api/recordings` endpoint, `data/recordings/<player-id>/…` with a size cap. Never sent anywhere else, and turned off entirely under `--public` unless you deliberately allow it.
- **Test:** fixed-seed determinism; that a recorded human match replays exactly as it was played (it's seeded); steps/s per worker.
- **Humans:** unchanged, apart from the fixed-dt flies and a faster sdf.

### Phase 3: Behaviour cloning
- `engine/brain.js`: MLP (tanh), Adam, save/load as JSON with float32 base64. Actions: a Gaussian for `move` + `look`, and Bernoulli/categorical heads for leapHeld, sneak, glue, snip, light, fan, uppies.
- BC on the recordings in the trainer page, with a held-out set for loss, accuracy and a "does it move like us" check.
- The scripted bot's own play can be cloned too, as a starting point before there are many human recordings.
- **Test:** BC agent vs scripted bot vs random, catches per minute, headless; then watch it in the live game.

### Phase 4: RL fine-tuning with a curriculum
- PPO (GAE, clipped objective, value head) in the trainer, with a BC-regularisation term early on so it doesn't forget how we move.
- Curriculum, automatic on success rate: still fly on the counter → slow fly → normal flies → lamp toggling counts → fan on → webs and safety-line tricks (leaping between counters).
- Reward: +1 per catch (+3 gold); shaping for the target's front-eye bearing getting smaller and the distance closing (potential-based, so it can't be farmed); −0.5 for falls of more than 30 cm with no line; −0.001 per step. **Hack watch:** fan flings give no reward and their count is logged; switch flips are rate-limited and logged; strand-spam caps already exist (34); and an "idle-farming" monitor (reward without catches).
- Net2Net growth, by plateau detection, for the Hunter brain.
- **Test:** curves per level, a seeded eval suite, and a weekly "league" against the scripted bot.

### Phase 5: Humans in the loop, and the eight-eye view
- **Take the wheel:** a 🎮 button possesses the bot (the HumanPilot drives its spider), then hand it back. Those frames are labelled corrections (DAgger) in the recordings.
- **Treats:** toss a glow-jelly treat (a little arc projectile) or "Good spider!". Reward +0.3, credited to the last ~2 s of the bot's actions, limited to 1 per 10 s, and capped at a share of each episode's reward.
- **Pick the better hunt:** after a round, two 10 s replays side by side (driven by seed + actions, so tiny to store). Tap the better one. A small preference model (Bradley–Terry over senses+action features) becomes an extra reward term with a capped weight.
- **Brain stats page:** a name, a level from catches per minute, training rounds, a catches-over-time chart, the brain's size.
- **Eye view:** first the **sense view** (cheap, and true to what the brain gets): a picture-in-picture showing the crisp front-eye tunnel with labelled targets, and five blurry side-eye fields where only moving things show as smudges. Later, if wanted, a **rendered** 8-eye view: one extra low-res framebuffer pass for the side eyes, blurred, with a frame-difference shader for motion. That needs framebuffer support in `gfx.js` (it has none yet), and only runs while the view is open.

### Phase 6: Brain view
- A canvas-2D side panel (no WebGL cost) with inputs grouped and labelled by `SENSES.layout`, and outputs by action. Neurons glow with their activations; connections are drawn warm for positive weights and cool for negative, thicker the stronger. Only the strongest ~2,000 connections are drawn, and it redraws at 15 fps.
- Slow-mo thinking (game time ×0.25 while it's open in solo), tap a neuron to see the moments it fired hardest (its top stimuli, kept as a buffer).
- A checkpoint timeline: the trainer saves one every N updates (small, in `data/brains/`). A scrubber and a time-lapse play from random static to organised pathways, with new neurons appearing as it grows.
- **Cost when off:** zero, because the panel isn't created. When on, a forward pass with recorded activations is microseconds.
- Later, optionally: a NEAT "Sprout" brain type, using the same view.

## 4. Questions for you before phase 1
1. Is in-browser training (plain JS, Web Workers, no new dependencies) OK, with a Python + PyTorch learner kept only as a later option?
2. Should the bot join as a companion spider in someone's page, with its own connection (it works solo, on the iPad and from a bot tab)?
3. An energy meter for the AI only, or for everyone?
4. Phase 1 refactors `game.js` into pilot + match + drawing, checked by a recorded replay. Is a refactor of that size fine?
