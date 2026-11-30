// Day 11 (idea by @elenaabrosimova1968: "MORE toys"): the parrot's swing with a bell
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { SWING_AT, SWING_CIRCLE, SWING_STAND, WATCH, SWING, RIDE, RIDE_CLIPS, INFO as SINFO, swingFrame, outOfSwing, atSwing,
  period, swingState, swingAngle, planRide, ridePhase, onSwing, flitK, clapperAngle, bellRings } from '../src/swinglogic.js';
import { PERCH_AT, GARDEN_AT, BED, gardenFrame } from '../src/gardenlogic.js';
import { planVisit, parrotPose, perchedAt, riding, INFO } from '../src/parrots.js';
import { createBrain, STEP } from '../src/kittybrain.js';
import { DEMOS, KITTY_DEMOS } from '../src/demo.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);

test('the swing stands beside the perch, on the side away from the garden bed, facing the same way', () => {
  const dPerch = Math.hypot(SWING_AT.x - PERCH_AT.x, SWING_AT.z - PERCH_AT.z);
  near(dPerch, 7, 0.01, 'half a metre (real) from the perch');
  assert.equal(SWING_AT.rot, PERCH_AT.rot);
  // clear of the bed and the perch, and on the plate
  const bedR = Math.hypot(BED.w, BED.d) / 2;
  assert.ok(Math.hypot(SWING_AT.x - GARDEN_AT.x, SWING_AT.z - GARDEN_AT.z) > bedR + SWING_CIRCLE.r, 'off the bed');
  assert.ok(dPerch > SWING_CIRCLE.r + 2.4, 'off the perch');
  assert.ok(Math.hypot(SWING_AT.x, SWING_AT.z) < 100, 'on the plate');
  // its own frame: +z is out of its front, like the garden's
  const f = swingFrame(0, 10);
  near(Math.atan2(f.x - SWING_AT.x, f.z - SWING_AT.z), SWING_AT.rot, 1e-9, 'front');
  const g = gardenFrame(22.5 + 1, 3.5), s = swingFrame(1, 0);
  near(g.x, s.x, 1e-9, 'x'); near(g.z, s.z, 1e-9, 'z');
  // where you stand to push it, and where the cats watch from, are in front of it and outside it
  for (const [p, r] of [[SWING_STAND, 2], [WATCH.kitty, 2], [WATCH.friend, 1.4]]) {
    assert.ok(Math.hypot(p.x - SWING_AT.x, p.z - SWING_AT.z) > SWING_CIRCLE.r + r, 'outside the stand');
    assert.ok(Math.hypot(p.x - PERCH_AT.x, p.z - PERCH_AT.z) > 2.4 + r, 'clear of the perch');
  }
  assert.ok(atSwing(SWING_STAND.x, SWING_STAND.z));
  assert.ok(!atSwing(PERCH_AT.x - 12, PERCH_AT.z));
  const [ox, oz] = outOfSwing(SWING_AT.x + 0.5, SWING_AT.z, 1);
  near(Math.hypot(ox - SWING_AT.x, oz - SWING_AT.z), SWING_CIRCLE.r + 1, 1e-9, 'pushed out of the stand');
});

test('it swings like a real pendulum of its length: there and back in about a second', () => {
  const T = period();
  near(T, 2 * Math.PI * Math.sqrt(SINFO.gripLength / 9.81), 1e-12, 'period');
  assert.ok(T > 0.7 && T < 1.3, `period ${T}`);
});

test('a push swings it out and back; it dies down, never goes past its cap, and its speed is its slope', () => {
  const T = period();
  assert.equal(swingAngle([], 3), 0);
  const P = [{ t: 1, a: 0.3 }];
  assert.equal(swingAngle(P, 0.9), 0, 'nothing before the push');
  const top = swingAngle(P, 1 + T / 4), back = swingAngle(P, 1 + 0.75 * T);
  assert.ok(top > 0.2 && top < 0.3, `out toward the front ${top}`);
  assert.ok(back < -0.15, `and back ${back}`);
  assert.ok(Math.abs(swingAngle(P, 1 + 12 + T / 4)) < 0.1 * top, 'it dies down');
  // the speed is the slope of the angle
  for (const t of [1.1, 1.37, 2.02, 3.3]) {
    const h = 1e-5, num = (swingAngle(P, t + h) - swingAngle(P, t - h)) / (2 * h);
    near(swingState(P, t).vel, num, 1e-4, `slope at ${t}`);
  }
  // pushed again and again in time with it: it grows, but never past the cap
  const many = Array.from({ length: 30 }, (_, k) => ({ t: k * T, a: 0.3 }));
  let peak = 0;
  for (let t = 0; t < 30 * T; t += 0.01) peak = Math.max(peak, Math.abs(swingAngle(many, t)));
  assert.ok(peak <= SWING.max + 1e-9 && peak > SWING.max * 0.9, `capped ${peak}`);
});

test('a ride: it hops on, pumps the swing up in time with it, pecks the bell at the back of a swing, and hops back', () => {
  const r = planRide(10), T = period(), C = RIDE_CLIPS;
  assert.ok(r.flit1 > 10 && r.leave1 > r.flit1 && r.land > r.leave1, 'the hop on');
  near(r.flit2 - r.land, RIDE.swings * T, 1e-9, 'it rides six swings');
  assert.ok(r.leave2 > r.flit2 && r.back > r.leave2 && r.end > r.back, 'the hop back');
  assert.equal(r.pecks.length, 3);
  assert.ok(r.squawk > r.pecks[2] && r.squawk + C.Squawk <= r.flit2 + 1e-9, 'a squawk just before it hops back');
  // pumps in time: every push of the ride is a whole number of swings after its landing
  for (const p of r.pushes.slice(0, -1)) { const f = ((p.t - r.land) / T) % 1; near(Math.min(f, 1 - f), 0, 1e-9, 'in time'); }
  // the swing builds up to a good big swing while it rides
  let peak = 0;
  for (let t = r.land; t < r.flit2; t += 0.005) peak = Math.max(peak, Math.abs(swingAngle(r.pushes, t)));
  assert.ok(peak > 0.3 && peak <= SWING.max, `ride peak ${peak}`);
  // each peck lands at the back end of a swing (the swing is near still there, and turned back)
  for (const h of r.pecks) {
    const s = swingState(r.pushes, h);
    assert.ok(s.angle < -0.05, `turned back at the peck (${s.angle})`);
    assert.ok(Math.abs(s.vel) < 0.6, `near still at the peck (${s.vel})`);
    assert.ok(h - C.peckHit > r.land && h - C.peckHit + C.Peck < r.flit2, 'the peck clip fits in the ride');
  }
  // phases
  assert.equal(ridePhase(r, 9), null);
  assert.equal(ridePhase(r, (r.flit1 + r.land) / 2), 'flit-on');
  assert.equal(ridePhase(r, r.land + 1), 'ride');
  assert.equal(ridePhase(r, r.back), 'flit-back');
  assert.equal(ridePhase(r, r.end + 0.01), null);
  assert.ok(onSwing(r, r.land + 0.01) && !onSwing(r, r.leave2 + 0.01) && !onSwing(r, r.land - 0.01));
  assert.deepEqual(flitK(r, r.leave1 - 0.01), { from: 'perch', k: 0 });
  assert.deepEqual(flitK(r, r.back + 0.1), { from: 'swing', k: 1 });
});

test('the bell rings at the ends of a big swing and at every peck, the same however the frames fall', () => {
  const r = planRide(2);
  const all = bellRings(r.pushes, r.pecks, 0, 20);
  assert.ok(all.filter((e) => e.kind === 'peck').length === 3, 'every peck');
  const swings = all.filter((e) => e.kind === 'swing');
  assert.ok(swings.length >= 6, `the ends of the swings (${swings.length})`);
  for (const e of swings) assert.ok(Math.abs(swingAngle(r.pushes, e.t)) > SWING.ringAbove, 'only big swings ring');
  // two ends a swing: half a swing apart
  const T = period();
  for (let i = 1; i < Math.min(5, swings.length); i++) near(swings[i].t - swings[i - 1].t, T / 2, 0.03, 'half a swing apart');
  // in 30 fps frames, or in 60 fps frames: the same rings
  const frames = (fps) => { const out = []; for (let f = 0; f < 20 * fps; f++) out.push(...bellRings(r.pushes, r.pecks, f / fps, (f + 1) / fps)); return out; };
  for (const fps of [30, 60]) {
    const got = frames(fps);
    assert.equal(got.length, all.length, `${fps} fps`);
    got.forEach((e, i) => near(e.t, all[i].t, 1e-9, `${fps} fps ring ${i}`));
  }
  // nobody on it, nothing pushes it: silence
  assert.equal(bellRings([], [], 0, 5).length, 0);
  // the clapper trails the swing and shakes after a peck, within its stops
  for (let t = 0; t < 12; t += 0.013) assert.ok(Math.abs(clapperAngle(r.pushes, r.pecks, t)) <= 0.75);
  const h = r.pecks[0];
  assert.ok(Math.abs(clapperAngle(r.pushes, r.pecks, h + 0.045) - clapperAngle(r.pushes, [], h + 0.045)) > 0.1, 'a peck shakes it');
});

/** a perched visit, and a swing that is just a point moving with the pure swing (the real one is swing.js) */
function visitOnSwing(rideAt) {
  const G = { x: PERCH_AT.x, y: 5.88, z: PERCH_AT.z };
  const v = planVisit({ t: 0, grip: G, face: PERCH_AT.rot, seed: 'pineapple' });
  const r = planRide(rideAt);
  const S = { x: swingFrame(0, 0).x, y: 5.81, z: swingFrame(0, 0).z };
  v.ride = r;
  v.swingAt = (t) => { const a = swingAngle(r.pushes, t); return { pos: [S.x, S.y + 0.1 * Math.cos(a), S.z + 3 * Math.sin(a)], pitch: -a }; };
  return { v, r, G, S };
}

test('the parrot on its ride: from the perch to the swing in an arc, riding it, and back; your packet waits on the perch', () => {
  const at = perchedAt(planVisit({ t: 0, grip: { x: 0, y: 0, z: 0 }, face: 0 })) + 2;
  const { v, r, G } = visitOnSwing(at);
  assert.ok(riding(v, r.land) && !riding(v, at - 0.01) && !riding(v, r.end));
  // before it springs it is on its perch, with your packet in its beak
  const p0 = parrotPose(v, r.flit1 + 0.05);
  near(p0.pos[0], G.x, 1e-9, 'still on the perch'); assert.equal(p0.beakSeed, 'pineapple');
  // half way across it is up in the air, above both bars
  const mid = (r.leave1 + r.land) / 2, pm = parrotPose(v, mid);
  assert.ok(pm.pos[1] > Math.max(G.y, v.swingAt(mid).pos[1]) + RIDE.arc * 0.8, 'an arc over');
  assert.equal(pm.phase, 'flit');
  assert.equal(pm.beakSeed, null); assert.equal(pm.hooked, 'pineapple', 'the packet waits hooked on the perch');
  // on the swing, its feet are where the swing's grip is, and it turns with the ring
  for (const t of [r.land + 0.5, r.land + 2.2, r.pecks[1], r.flit2 - 0.05]) {
    const p = parrotPose(v, t), s = v.swingAt(t);
    assert.equal(p.phase, 'ride');
    for (let i = 0; i < 3; i++) near(p.pos[i], s.pos[i], 1e-9, `grip ${i} at ${t}`);
    near(p.pitch, s.pitch * 0.8, 1e-9, 'it turns with the ring');
    near(p.clips.reduce((a, c) => a + c[2], 0), 1, 1e-6, 'its clips add up');
    assert.ok(!p.clips.some((c) => ['Fly', 'Glide', 'TakeOff', 'Land'].includes(c[0])), 'no flying-wing clips on the swing');
  }
  // it pecks: the Peck clip is at its hit beat as the beak meets the bell
  const ph = parrotPose(v, r.pecks[0]).clips.find((c) => c[0] === 'Peck');
  assert.ok(ph && Math.abs(ph[1] - RIDE_CLIPS.peckHit) < 1e-9 && ph[2] > 0.9, 'pecking at the hit');
  // and it squawks once before it goes back
  assert.ok(parrotPose(v, r.squawk + 0.4).clips.some((c) => c[0] === 'Squawk'));
  // back on its perch with the packet in its beak again; after the ride it sits on the bar as before
  const pb = parrotPose(v, r.back + 0.01);
  for (let i = 0; i < 3; i++) near(pb.pos[i], [G.x, G.y, G.z][i], 1e-9, `back on the perch ${i}`);
  assert.equal(pb.beakSeed, 'pineapple'); assert.equal(pb.hooked, null);
  const pe = parrotPose(v, r.end + 0.5);
  assert.equal(pe.phase, 'perch');
  assert.ok(pe.clips.every((c) => c[0] === 'Perch'), 'no squawk jumps in half way after the ride');
  // the perch loop runs on underneath, so nothing jumps where the ride starts and ends
  const before = parrotPose(v, r.flit1 - 1e-4), after = parrotPose(v, r.flit1 + 1e-4);
  near(before.clips.find((c) => c[0] === 'Perch')[1], after.clips.find((c) => c[0] === 'Perch')[1], 1e-3, 'perch loop time at the start');
});

test('she comes to watch: trots over, faces the swing and sits down', () => {
  const b = createBrain({ seed: 3, x: 0, z: 0, mode: 'sit', viewer: [0, 40] });
  const look = { x: 30, z: 30 };
  assert.ok(b.watch(20, 20, look));
  let sat = false;
  for (let i = 0; i < Math.round(8 / STEP); i++) { b.step(STEP); b.drain(); if (b.mode === 'sit' && Math.hypot(b.x - 20, b.z - 20) < 5) sat = true; }
  assert.ok(sat, `sat down there (${b.mode} at ${b.x.toFixed(1)}, ${b.z.toFixed(1)})`);
  const want = Math.atan2(look.x - b.x, look.z - b.z), diff = Math.atan2(Math.sin(want - b.heading), Math.cos(want - b.heading));
  assert.ok(Math.abs(diff) < 0.2, `facing the swing (${diff})`);
  // not while she is asleep
  const s = createBrain({ seed: 3, x: 0, z: 0, mode: 'sleep', viewer: [0, 40] });
  assert.equal(s.watch(20, 20, look), false);
});

test('the swing\'s demos are listed, and the model files the game loads are there', () => {
  for (const d of ['parrotswing', 'swingbell', 'swingposter']) { assert.ok(DEMOS.includes(d), d); assert.ok(KITTY_DEMOS[d], d); }
  for (const f of ['models/swing.glb', 'models/swing.json']) assert.ok(existsSync(join(ROOT, f)), f);
  const info = JSON.parse(readFileSync(join(ROOT, 'models/swing.json'), 'utf8'));
  assert.ok(info.gripLength > 0.15 && info.gripLength < 0.35, 'a bird-swing length');
  const parrot = JSON.parse(readFileSync(join(ROOT, 'models/parrot.json'), 'utf8'));
  for (const c of ['Flit', 'Ride', 'Peck']) assert.ok(parrot.clips[c] > 0, `the parrot has its ${c} clip`);
  assert.ok(parrot.flitLeave > 0 && parrot.flitTouch > parrot.flitLeave && parrot.flitTouch < parrot.clips.Flit, 'flit beats');
  assert.ok(parrot.peckHit > 0 && parrot.peckHit < parrot.clips.Peck, 'peck beat');
  // (the parrot's info is read by the game, and its eight old clips are all still there)
  for (const c of Object.keys(INFO.clips)) if (!['Flit', 'Ride', 'Peck'].includes(c)) assert.ok(parrot.clips[c] > 0, c);
});
