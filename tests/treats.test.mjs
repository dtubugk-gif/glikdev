// Day 9: treats for the parrot and the cats (idea by @elenaabrosimova1968). Pure logic: the jar, the throw,
// who gets it, the cats eating it, the parrot catching it, the recordings, and the files they need.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createWallet, rewardFor, TREAT_JAR, MAX_TREATS } from '../src/tokens.js';
import { TREAT, TOSS, planToss, tossPose, landsAt, flightTime, catSpot, chooseTarget } from '../src/treatlogic.js';
import { createBrain, STEP, KITTY, SNACK } from '../src/kittybrain.js';
import { createFriendBrain, NIBBLE } from '../src/friendbrain.js';
import { planVisit, parrotPose, perchedAt, leaveTimes, treatTimes, INFO } from '../src/parrots.js';
import { createMind } from '../src/kittymind.js';
import { KITTY_DEMOS, DEMOS, demoPose } from '../src/demo.js';

const GAME = join(dirname(fileURLToPath(import.meta.url)), '..');

test('a treat jar: bought with coins, six treats, kept in the save, never more than you can carry', () => {
  const w = createWallet({ tokens: 12 });
  assert.equal(w.treats, 0);
  assert.equal(w.useTreat(), false, 'none to toss yet');
  assert.ok(w.canBuyTreats());
  assert.ok(w.buyTreats());
  assert.equal(w.treats, TREAT_JAR.gives);
  assert.equal(w.tokens, 12 - TREAT_JAR.price);
  assert.ok(w.buyTreats());
  assert.equal(w.buyTreats(), false, 'too dear now');
  assert.ok(w.useTreat());
  assert.equal(w.treats, TREAT_JAR.gives * 2 - 1);
  const again = createWallet(JSON.parse(JSON.stringify(w.toJSON())));
  assert.equal(again.treats, w.treats, 'kept');
  assert.equal(createWallet({ treats: 9999 }).treats, MAX_TREATS, 'clamped');
  assert.equal(createWallet({ treats: 'x' }).treats, 0, 'a broken save gives none');
  const full = createWallet({ tokens: 99, treats: MAX_TREATS });
  assert.equal(full.canBuyTreats(), false, 'pockets full');
  assert.equal(full.buyTreats(), false);
  assert.equal(full.tokens, 99, 'nothing spent');
  assert.equal(rewardFor({ type: 'snack-eaten' }), 1, 'a cat eating one: a coin');
  assert.equal(TREAT.jar, TREAT_JAR);
});

test('the throw: a lob that leaves the hand and lands where it was aimed, on time', () => {
  assert.ok(TOSS.release > 0 && TOSS.release < TOSS.length);
  const from = { x: 0, y: 3, z: 0 }, to = { x: 10, y: 0, z: 4 };
  const p = planToss({ t: 2, from, to });
  assert.equal(tossPose(p, 1.9), null, 'not before it is thrown');
  const a = tossPose(p, 2);
  assert.deepEqual(a.pos.map((v) => +v.toFixed(6)), [0, 3, 0], 'from your hand');
  const mid = tossPose(p, 2 + p.dur / 2);
  assert.ok(mid.pos[1] > 3 + 1, 'an arc, up over the top');
  const down = tossPose(p, landsAt(p) + 2);
  assert.equal(down.phase, 'down');
  assert.deepEqual([down.pos[0], down.pos[2]], [10, 4]);
  assert.ok(Math.abs(Math.cos(down.tumble) - 1) < 1e-9, 'lies flat (whole turns)');
  assert.ok(flightTime(from, to) >= 0.5 && flightTime(from, { x: 80, z: 0 }) <= 0.95);
  const fixed = planToss({ t: 0, from, to, dur: 0.8 });
  assert.equal(fixed.dur, 0.8, 'the catcher was told when: it keeps to that');
  const caught = planToss({ t: 0, from, to: { x: 5, y: 6, z: 0 }, caught: true, kind: 'seed' });
  assert.equal(tossPose(caught, caught.dur + 0.1).phase, 'caught');
});

test('where a cat\'s treat lands: a leap in front of it, toward you; to one side when you are close', () => {
  const cat = { x: 0, z: 0, heading: 0 };
  const far = catSpot(cat, { x: 0, z: 30 });
  assert.ok(far.pounce);
  assert.ok(Math.abs(far.x) < 1e-9 && far.z > KITTY.mouth + 4 && far.z < 9, 'toward you, a leap away');
  const near = catSpot(cat, { x: 0, z: 5 });
  assert.ok(Math.hypot(near.x, near.z - 5) > 5, 'not at your feet');
  const kept = catSpot(cat, { x: 0, z: 30 }, { keep: (x, z) => ({ x: x + 3, z }) });
  assert.equal(kept.x, 3, 'kept off buildings');
  const kitten = catSpot(cat, { x: 0, z: 30 }, { mouth: 2.1, pounce: 0 });
  assert.equal(kitten.pounce, false, 'the kitten walks to it');
});

test('who gets it: the nearest that can have it; the two cats take turns; nobody too far or busy', () => {
  const you = { x: 0, z: 0 };
  const list = [{ who: 'kitty', x: 6, z: 0, ok: true }, { who: 'friend', x: 9, z: 0, ok: true }];
  assert.equal(chooseTarget(you, list).who, 'kitty');
  assert.equal(chooseTarget(you, list, 'kitty').who, 'friend', 'Mochi next');
  assert.equal(chooseTarget(you, [{ who: 'kitty', x: 6, z: 0, ok: false }, list[1]]).who, 'friend', 'she is busy');
  assert.equal(chooseTarget(you, [{ who: 'kitty', x: 90, z: 0, ok: true }]), null, 'too far');
  assert.equal(chooseTarget(you, [...list, { who: 'parrot', x: 12, z: 0, ok: true }]).who, 'kitty');
  assert.equal(chooseTarget(you, [{ who: 'kitty', x: 13, z: 0, ok: true }, { who: 'parrot', x: 14, z: 0, ok: true }]).who, 'parrot', 'the parrot will not wait long');
});

/** steps a brain until `until` and returns its events (types) */
const run = (b, until, w = null) => { const ev = []; while (b.t < until) { if (w) b.step(STEP, w); else b.step(STEP); ev.push(...b.drain()); } return ev; };

test('the kitty: she leaps onto a treat and lands on it, crunches it in three bites, a coin; then washes', () => {
  const b = createBrain({ x: 0, z: 0, heading: 0, mode: 'idle', timer: 60 });
  run(b, 0.5);
  assert.ok(b.canSnack());
  const at = b.t + 0.9;
  assert.ok(b.treat(0, 7.6, at, { pounce: true }));
  assert.equal(b.canSnack(), false, 'one at a time');
  const ev = run(b, b.t + 6);
  const types = ev.map((e) => e.type);
  const leap = ev.find((e) => e.type === 'leap'), land = ev.find((e) => e.type === 'land');
  assert.ok(leap && land, 'a pounce');
  assert.ok(leap.t > at - 1.0 && land.t > at, 'she leaps as it comes down, and lands after it has');
  assert.equal(ev.filter((e) => e.type === 'bite' && e.snack).length, SNACK.bites.length);
  assert.ok(types.includes('snack-eaten'));
  assert.ok(types.indexOf('snack-eaten') > types.indexOf('land'));
  const mouth = [b.x + Math.sin(b.heading) * KITTY.mouth, b.z + Math.cos(b.heading) * KITTY.mouth];
  assert.ok(Math.hypot(mouth[0], mouth[1] - 7.6) < 0.6, `her mouth on it (${mouth})`);
  assert.equal(b.snack, null, 'tidied away');
  assert.ok(b.canSnack(), 'ready for another');
});

test('the kitty: far away she runs over first; a call mid-way, and she goes back to it after', () => {
  const b = createBrain({ x: 0, z: 0, heading: 0, mode: 'sit', timer: 60 });
  run(b, 0.3);
  assert.ok(b.treat(0, 26, b.t + 0.7, { pounce: true }));
  run(b, b.t + 0.9);
  b.call(-20, 0);
  const ev = run(b, b.t + 14);
  assert.ok(ev.some((e) => e.type === 'snack-eaten'), 'she came back for it');
  const asleep = createBrain({ x: 0, z: 0, mode: 'sleep', timer: 60 });
  assert.equal(asleep.canSnack(), false, 'a sleeping cat is never tossed one');
});

test('a treat mends a cross kitty', () => {
  const mind = createMind({ seed: 5 });
  mind.feel('woken');
  const before = mind.mood.anger;
  mind.outcome('treat');
  assert.ok(mind.mood.anger < before - 0.4);
  assert.ok(mind.mood.joy > 0.3);
});

test('Mochi: trots to its treat, waits for it to land, three bites, then washes', () => {
  const f = createFriendBrain({ x: 6, z: 0, heading: 0, mode: 'sit', timer: 60, met: true });
  const w = { kitty: { x: 0, z: 0, heading: 0, head: [0, 3, 2], mode: 'sit', asleep: false, moving: false, playing: false, eating: false, yarn: null, bowl: null }, player: { x: 0, z: 20 } };
  run(f, 0.4, w);
  assert.ok(f.canSnack());
  const at = f.t + 0.7;
  assert.ok(f.treat(9, 8, at));
  const ev = run(f, f.t + 6, w);
  const start = ev.find((e) => e.type === 'snack-start');
  assert.ok(start && start.t >= at, 'not before it landed');
  assert.equal(ev.filter((e) => e.type === 'bite' && e.snack).length, NIBBLE.bites.length);
  assert.ok(ev.some((e) => e.type === 'snack-eaten'));
  assert.equal(f.snack, null);
});

test('the parrot: lets go of its packet, catches the cookie, eats it, drops a bonus packet, then leaves', () => {
  const v = planVisit({ t: 0, grip: { x: 0, y: 5.9, z: 0 }, face: 0, seed: 'pineapple' });
  const t = perchedAt(v) + 2, catchAt = t + TOSS.release + 0.7;
  v.giveAt = t; v.treat = { ...treatTimes(t, catchAt), bonus: 'mangosteen' };
  const at = (x) => parrotPose(v, x);
  assert.equal(at(t - 0.01).beakSeed, 'pineapple', 'its own packet first');
  assert.equal(at(t + INFO.dropRelease + 0.05).beakSeed, null, 'let go');
  assert.ok(at(catchAt + 0.05).cookie, 'the cookie in its beak');
  assert.equal(at(v.treat.eatFrom + 1.0).cookie.bites, 3);
  assert.equal(at(v.treat.bonusAt + 0.05).beakSeed, 'mangosteen', 'the thank-you packet');
  const lv = leaveTimes(v);
  assert.ok(lv.hop > v.treat.bonusAt + INFO.dropRelease, 'it hops off only after');
  // the pose never jumps: the clip weights change as smoothly as the bird's own 0.12 s blends (a 30 fps frame: < 0.5)
  for (let x = t; x + 1 / 30 < lv.off; x += 1 / 30) {   // (to the take-off, which is its own clip from Day 7)
    const a = at(x), b = at(x + 1 / 30);
    const w = (p, n) => p.clips.filter((c) => c[0] === n).reduce((s, c) => s + c[2], 0);
    for (const n of ['Perch', 'Drop', 'Squawk', 'Hop']) assert.ok(Math.abs(w(a, n) - w(b, n)) < 0.5, `${n} at ${x.toFixed(2)}`);
  }
});

test('the Day 9 recordings exist, toss to who they say, and have a camera', () => {
  for (const name of ['treatkitty', 'treatpounce', 'treatboth', 'parrottreat', 'treatposter']) {
    assert.ok(DEMOS.includes(name), name);
    const d = KITTY_DEMOS[name];
    assert.ok(d.treats && d.player, `${name}: treats and you`);
    assert.ok(d.script.some((s) => s.type === 'treat'), `${name}: a toss`);
    for (const s of d.script.filter((x) => x.type === 'treat')) assert.ok(['kitty', 'friend', 'parrot'].includes(s.to));
    if (d.script.some((s) => s.to === 'friend')) assert.ok(d.friend, `${name}: Mochi is there`);
    const home = { az: 0.32, pol: 1.05, dist: 32, height: 16, target: [0, 0, 0], shift: 0, fov: 60, horizon: 0.42 };
    for (const t of [0, 1, 3]) {
      const p = demoPose(name, t, home, null);
      assert.ok(p && p.position.every(Number.isFinite) && p.look.every(Number.isFinite), `${name} camera at ${t}`);
    }
  }
});

test('every file the treats need is there, and the page knows the new modules', () => {
  for (const f of ['src/treatlogic.js', 'src/treats.js', 'models/treats.glb', 'models/treats.json', 'models/shop/treatjar.webp']) assert.ok(existsSync(join(GAME, f)), f);
  const html = readFileSync(join(GAME, 'index.html'), 'utf8');
  for (const m of ['treatlogic.js', 'treats.js']) assert.ok(html.includes(`"./src/${m}": "./src/${m}?v=`), `import map: ${m}`);
  for (const id of ['care-treat', 'care-treats', 'shop-treats']) assert.ok(html.includes(`id="${id}"`), id);
  const info = JSON.parse(readFileSync(join(GAME, 'models', 'treats.json'), 'utf8'));
  for (const n of ['FishTreat', 'SeedTreat', 'TreatJar']) assert.ok(info.objects[n]?.size?.length === 3, `treats.json: ${n}`);
  const glb = readFileSync(join(GAME, 'models', 'treats.glb'));
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
  const names = json.nodes.map((n) => n.name);
  for (const n of ['FishTreat', 'SeedTreat', 'TreatJar']) assert.ok(names.includes(n), `treats.glb: ${n}`);
  const player = readFileSync(join(GAME, 'models', 'player.glb'));
  const pj = JSON.parse(player.subarray(20, 20 + player.readUInt32LE(12)).toString('utf8'));
  assert.ok(pj.animations.some((a) => a.name === 'Toss'), 'player.glb: the Toss clip');
});
