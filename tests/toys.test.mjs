// Day 10 (idea by @stevenfettterley6291: "Toys"): the wind-up mouse, and kicking a toy along
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBrain, STEP, KITTY, WINDUP, KICK, kickFor } from '../src/kittybrain.js';
import { createMind } from '../src/kittymind.js';
import { ITEMS, NEW_ITEM, itemById, createWallet } from '../src/tokens.js';

const run = (b, seconds, onStep) => {
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) { b.step(STEP); onStep?.(b); }
};
const windupBrain = (o = {}) => { const b = createBrain({ seed: 8, x: 0, z: 0, mode: 'sit', viewer: [0, 40], ...o }); b.toyWindup = true; return b; };

test('the shop sells the wind-up mouse, and it is the new thing of the day', () => {
  const it = itemById('toywindup');
  assert.ok(it, 'in the shop');
  assert.equal(it.slot, 'toy');
  assert.equal(it.windup, true);
  assert.equal(it.roll, false, 'it runs nose first, it does not roll');
  assert.equal(NEW_ITEM, 'toywindup');
  assert.ok(ITEMS.filter((i) => i.slot === 'toy').length >= 6);
  const w = createWallet({ tokens: it.price });
  assert.ok(w.buy('toywindup'));
  assert.equal(w.wearing.toy, 'toywindup');
});

test('wind-up mouse: tossed in, it lands and scurries off by itself, then runs down', () => {
  const b = windupBrain();
  b.play();
  const ev = [];
  let landedAt = null, fastest = 0, path = 0, last = null, stoppedAt = null;
  run(b, 12, (k) => {
    const y = k.yarn;
    for (const e of k.drain()) { ev.push(e); if (e.type === 'scurry' && landedAt == null) landedAt = k.t; if (e.type === 'rundown' && stoppedAt == null) stoppedAt = k.t; }
    if (landedAt != null && stoppedAt == null && y.motor > 0) {
      fastest = Math.max(fastest, Math.hypot(y.vx, y.vz));
      if (last) path += Math.hypot(y.x - last[0], y.z - last[1]);
      last = [y.x, y.z];
    }
  });
  assert.ok(ev.some((e) => e.type === 'windup'), 'you wind it as you toss it');
  assert.ok(landedAt != null && landedAt < 1.2, `it runs as soon as it lands (${landedAt})`);
  assert.ok(fastest > WINDUP.speed * 0.9 && fastest <= WINDUP.speed + 1e-6, `top speed ${fastest.toFixed(2)}`);
  assert.ok(fastest < KITTY.trotSpeed, 'slower than her trot: she can catch it');
  assert.ok(path > 12, `it covers ground on its own (${path.toFixed(1)} m)`);
  assert.ok(stoppedAt != null, 'its spring runs out');
});

test('wind-up mouse: she chases it, pounces and bats it; each swat sends it off again; three rounds', () => {
  const b = windupBrain();
  b.play();
  const ev = [];
  const modes = new Set();
  let runsAfterSwat = 0;
  run(b, 45, (k) => {
    for (const e of k.drain()) {
      ev.push(e);
      if (e.type === 'swat' && k.yarn.motor > 0) runsAfterSwat++;
    }
    modes.add(k.mode);
  });
  const swats = ev.filter((e) => e.type === 'swat');
  assert.equal(swats.length, 3, `three rounds (got ${swats.length})`);
  for (const m of ['trot', 'pounce', 'bat']) assert.ok(modes.has(m), m);
  assert.equal(runsAfterSwat, 3, 'every swat sets it running');
  assert.ok(b.yarn.motor === 0 && Math.hypot(b.yarn.vx, b.yarn.vz) < 1e-6, 'it ends at rest');
  assert.ok(Math.hypot(b.yarn.x, b.yarn.z) < KITTY.roam + 8 + 1, 'it stays in the play area');
});

test('wind-up mouse: never runs out past the edge of the play area', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7]) {
    const b = windupBrain({ seed, x: 26, z: 4 });
    b.play();
    let far = 0;
    run(b, 40, (k) => { k.drain(); far = Math.max(far, Math.hypot(k.yarn.x, k.yarn.z)); });
    assert.ok(far < KITTY.limit, `seed ${seed}: ${far.toFixed(1)} m`);
  }
});

test('wind-up mouse: the same seed gives the very same run (recordings depend on it)', () => {
  const trace = () => { const b = windupBrain(); b.play(); const out = []; run(b, 20, (k) => { k.drain(); if (Math.round(k.t / STEP) % 30 === 0) out.push(+k.yarn.x.toFixed(4), +k.yarn.z.toFixed(4), k.mode); }); return out; };
  assert.deepEqual(trace(), trace());
});

test('wind-up mouse: Play when it is on the floor winds it up again and off it goes', () => {
  const b = windupBrain();
  b.play();
  run(b, 45, (k) => k.drain());
  assert.equal(b.yarn.motor, 0);
  b.play();
  const ev = b.drain().map((e) => e.type);
  assert.ok(ev.includes('windup') && ev.includes('scurry'), ev.join(','));
  assert.ok(b.yarn.motor > WINDUP.run - 1e-6);
});

test('an ordinary toy never runs by itself', () => {
  const b = createBrain({ seed: 8, mode: 'sit', viewer: [0, 40] });
  b.play();
  let ran = false;
  run(b, 30, (k) => { if (k.drain().some((e) => e.type === 'scurry')) ran = true; if (k.yarn.motor > 0) ran = true; });
  assert.equal(ran, false);
});

test('kickFor: only a walking foot that meets the toy in front of you kicks it', () => {
  const y = { x: 0, z: 2 };
  const p = { x: 0, z: 0, heading: 0, speed: 8, airborne: false };   // heading 0 = toward +z
  const k = kickFor(p, y);
  assert.ok(k, 'kicked');
  assert.ok(k[1] > 0 && Math.abs(k[0]) < 1e-9, 'straight on: along the way you go');
  assert.ok(Math.hypot(...k) <= KICK.max + 1e-9 && Math.hypot(...k) > KICK.base);
  assert.equal(kickFor({ ...p, speed: KICK.min * 0.5 }, y), null, 'standing still');
  assert.equal(kickFor({ ...p, airborne: true }, y), null, 'in the air');
  assert.equal(kickFor(p, { x: 0, z: KICK.reach + 0.5 }), null, 'too far');
  assert.equal(kickFor(p, { x: 0, z: -2 }), null, 'behind you');
  assert.equal(kickFor(p, { x: 2.2, z: 0.2 }), null, 'beside you');
  const off = kickFor(p, { x: 1, z: 2 });
  assert.ok(off && off[0] > 0, 'it goes a little the way it sat off your foot');
  assert.ok(Math.hypot(...kickFor({ ...p, speed: 400 }, y)) <= KICK.max + 1e-9, 'never faster than max');
});

test('kick: the toy on the floor flies off with a hop, she is after it; not twice at once', () => {
  const b = createBrain({ seed: 8, mode: 'sit', viewer: [0, 40] });
  b.play();
  run(b, 40, (k) => k.drain());
  const y = b.yarn;
  const x0 = y.x, z0 = y.z;
  assert.ok(b.kick(15, 0), 'kicked');
  assert.ok(y.air && y.vy > 0, 'a little hop');
  assert.equal(b.kick(15, 0), false, 'not twice in a moment');
  const ev = b.drain().map((e) => e.type);
  assert.ok(ev.includes('kick') && ev.includes('chirp'));
  const swats = [];
  run(b, 25, (k) => { for (const e of k.drain()) if (e.type === 'swat') swats.push(e); });
  assert.ok(y.x - x0 > 8, `it went the way it was kicked (${(y.x - x0).toFixed(1)} m)`);
  assert.ok(Math.abs(y.z - z0) < 40);
  assert.ok(swats.length >= 2, `she plays with it again (${swats.length} swats)`);
  assert.ok(swats.every((e) => !e.solo), 'your game: her swats earn coins');
});

test('kick: the fish on a stick and a toy in your hand cannot be kicked', () => {
  const b = createBrain({ seed: 8, mode: 'sit', viewer: [0, 40] });
  b.setWand(true);
  assert.equal(b.kick(10, 0), false);
  const c = createBrain({ seed: 8, mode: 'sit', viewer: [0, 40] });
  c.play();
  run(c, 40, (k) => k.drain());
  c.grabYarn();
  assert.equal(c.kick(10, 0), false);
});

test('kick a wind-up mouse: it lands running the way it was kicked', () => {
  const b = windupBrain();
  b.play();
  run(b, 45, (k) => k.drain());
  const y = b.yarn;
  assert.equal(y.motor, 0);
  b.kick(0, -14);
  let ran = false, dirAtRun = null;
  run(b, 2, (k) => { for (const e of k.drain()) if (e.type === 'scurry' && !ran) { ran = true; dirAtRun = y.dir; } });
  assert.ok(ran, 'it runs');
  assert.ok(Math.cos(dirAtRun - Math.PI) > 0.6, `along the kick (dir ${dirAtRun?.toFixed(2)})`);
});

test('with a mind: a kick is a game she may join, and nothing breaks over a long session', () => {
  const b = createBrain({ seed: 5, mode: 'sit', viewer: [0, 40], mind: createMind({ seed: 3 }) });
  b.toyWindup = true;
  b.play();
  let kicks = 0;
  run(b, 240, (k) => {
    k.drain();
    if (Math.round(k.t / STEP) % 600 === 0 && k.yarn && !k.yarn.air) { if (k.kick(12, 5)) kicks++; }
    assert.ok(Number.isFinite(k.x) && Number.isFinite(k.yarn?.x ?? 0));
  });
  assert.ok(kicks > 3, `kicks: ${kicks}`);
});

// ---------------------------------------------------------------- the toy chest (homelogic.js numbers, toybox.js lid)
import { CHEST, CHEST_R, CHEST_STAND, atChest, outOfChest, chestFrame, HOME, HOUSE, toLocal, collide, DOOR_OUT } from '../src/homelogic.js';
import { lidAngle, LID } from '../src/toybox.js';

test('the toy chest stands outside the cottage, clear of its walls and its door path, on the plate', () => {
  const l = toLocal(CHEST.x, CHEST.z);
  assert.ok(l.z > HOUSE.oz + CHEST_R + 1, 'in front of the house');
  assert.ok(Math.abs(l.x) > 7, 'not on the path to the door');
  assert.ok(Math.hypot(CHEST.x - DOOR_OUT.x, CHEST.z - DOOR_OUT.z) > 8, 'clear of the doormat');
  assert.ok(Math.hypot(CHEST.x, CHEST.z) < 100, 'on the plate');
  const [cx, cz] = collide(CHEST.x, CHEST.z, CHEST_R);
  assert.ok(Math.hypot(cx - CHEST.x, cz - CHEST.z) < 1e-9, 'nothing of the house pushes it');
  assert.ok(atChest(CHEST_STAND.x, CHEST_STAND.z), 'where you stand to open it counts as at the chest');
  const f = chestFrame(0, 1);
  assert.ok(Math.hypot(f.x - CHEST.x, f.z - CHEST.z) > 0.99, 'its own frame is metres');
});

test('outOfChest: a spot inside its footprint is pushed out by the radius; outside it is left alone', () => {
  const [x, z] = outOfChest(CHEST.x + 0.5, CHEST.z, 2);
  assert.ok(Math.abs(Math.hypot(x - CHEST.x, z - CHEST.z) - (CHEST_R + 2)) < 1e-9);
  assert.deepEqual(outOfChest(CHEST.x + 20, CHEST.z, 2), [CHEST.x + 20, CHEST.z]);
  const [a, b] = outOfChest(CHEST.x, CHEST.z, 1);
  assert.ok(Number.isFinite(a) && Number.isFinite(b) && Math.hypot(a - CHEST.x, b - CHEST.z) > CHEST_R);
});

test('the lid: shut, swings open with a little bounce, stays open, then falls shut', () => {
  assert.equal(lidAngle(null), 0);
  assert.equal(lidAngle(-1), 0);
  assert.equal(lidAngle(0), 0);
  const top = lidAngle(LID.up);
  assert.ok(Math.abs(top - LID.open) < 1e-9, 'fully open at the end of its swing');
  let most = 0;
  for (let a = 0; a < 2; a += 0.01) most = Math.max(most, Math.abs(lidAngle(a)));
  assert.ok(most > Math.abs(LID.open) && most < Math.abs(LID.open) * 1.08, 'a small bounce past its stop');
  assert.ok(Math.abs(lidAngle(5) - LID.open) < 1e-3, 'it stays open');
  assert.ok(Math.abs(lidAngle(5, 0)) > 1, 'closing starts from open');
  assert.equal(lidAngle(5, LID.down), 0, 'shut again');
  let prev = Infinity;
  for (let c = 0; c <= LID.down; c += 0.02) { const v = Math.abs(lidAngle(5, c)); assert.ok(v <= prev + 1e-9); prev = v; }
});

test('the chest toss: the toy hops out of the chest, lands in front of it, and she goes for it', () => {
  const b = createBrain({ seed: 4, x: CHEST.x + 20, z: CHEST.z + 10, mode: 'sit', viewer: [0, 40] });
  b.toyWindup = true;
  const land = chestFrame(0, 9);
  b.play({ from: { x: CHEST.x, y: 3.2, z: CHEST.z }, land });
  const y = b.yarn;
  assert.ok(Math.abs(y.y - 3.2) < 1e-9, 'it starts at the chest');
  let highest = 0, landedAt = null;
  run(b, 6, (k) => { highest = Math.max(highest, k.yarn.y); for (const e of k.drain()) if (e.type === 'scurry' && landedAt == null) landedAt = [k.yarn.x, k.yarn.z]; });
  assert.ok(highest > 4.5, `it hops up out of the chest (${highest.toFixed(2)} m)`);
  assert.ok(landedAt && Math.hypot(landedAt[0] - land.x, landedAt[1] - land.z) < 0.5, 'it lands where it was told');
  assert.ok(Math.hypot(b.x - (CHEST.x + 20), b.z - (CHEST.z + 10)) > 3, 'she has come for it');
});
