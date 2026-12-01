// Day 9: treats for the parrot and the cats (idea by @elenaabrosimova1968: "Treats for parrot and cats").
// Pure logic, no three.js and no DOM, so it runs the same in the browser, in node tests and in frame-exact
// recordings.
//
// A treat jar is bought in the kitty shop (6 treats). Tap Treat (or press T) and you toss one to whoever is
// near: the kitty or Mochi gets a fish biscuit, lands it with a pounce (or a step, when it is close) and
// crunches it up: a coin, hearts, and a cross cat is mended. The parrot on its perch gets a seed cookie: it
// lets go of its seed packet to catch it, gobbles it, and drops a second packet as thanks.
// Everything that moves here is a function of the clock (tossPose), so any frame can be drawn on its own.

import { TREAT_JAR, MAX_TREATS } from './tokens.js';

export const TREAT = {
  jar: TREAT_JAR,          // (tokens.js: what the jar costs and holds; the wallet keeps the count)
  max: MAX_TREATS,         // the most treats you can carry
  reach: 30,               // a cat or the parrot this far from you (m) can be tossed a treat
  coins: 1,                // a cat eats one: this many coins
  again: 0.9,              // seconds from one toss to the next (the throw has to finish)
};

/** The throw: you swing your arm, and the treat leaves your hand this far into it (player.glb's Toss clip). */
export const TOSS = { length: 1.0, release: 0.4 };   // (art/day09/player_toss_info.json)
export function setTossInfo(info) {
  if (!info || typeof info !== 'object') return;
  if (Number.isFinite(info.length) && info.length > 0.3) TOSS.length = info.length;
  if (Number.isFinite(info.release) && info.release > 0 && info.release < TOSS.length) TOSS.release = info.release;
}

/** What a treat does after it leaves your hand. */
export const FLIGHT = {
  lie: 0.0,                // its origin is at its bottom: it lies on the floor at y = 0
  bounce: 0.28,            // one small hop on landing (s)
  hop: 0.55,               // ...this high (m)
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;

/** How long a toss from `from` to `to` is in the air (s): a lob, longer when it is far. */
export function flightTime(from, to) {
  const d = Math.hypot(to.x - from.x, to.z - from.z);
  return clamp(0.48 + d * 0.022, 0.5, 0.95);
}

/**
 * One toss. `from`: where your hand lets go (world, at `t`); `to`: where it lands (a floor spot, y = 0) or
 * is caught (the parrot's beak). Worked out once; tossPose draws it at any time.
 */
export function planToss({ t, from, to, kind = 'fish', caught = false, id = 0, dur: fixed = null }) {
  const dur = fixed ?? flightTime(from, to);                  // (fixed: the catcher was already told when it lands)
  const d = Math.hypot(to.x - from.x, to.z - from.z);
  // how high the lob goes above the higher end: a gentle arc you can follow
  const arc = 1.4 + d * 0.16 + (caught ? 0.6 : 0);
  const spin = (kind === 'fish' ? 2.1 : 1.6) + d * 0.05;      // turns while it flies
  return { id, t, kind, caught, from: { ...from }, to: { ...to }, dur, arc, spin, yaw: Math.atan2(to.x - from.x, to.z - from.z) };
}

/** When it lands (or is caught). */
export const landsAt = (p) => p.t + p.dur;

/**
 * Where the treat is at time t: { pos:[x,y,z], tumble (radians about its side axis), yaw, phase }.
 * phase: 'air' | 'bounce' | 'down' (lying on the floor) | 'caught' (in the beak: the parrot's code holds it)
 * Before the toss: null.
 */
export function tossPose(p, t) {
  const a = t - p.t;
  if (a < 0) return null;
  if (a < p.dur) {
    const k = a / p.dur;
    const y = lerp(p.from.y, p.to.y, k) + 4 * p.arc * k * (1 - k);
    return { pos: [lerp(p.from.x, p.to.x, k), y, lerp(p.from.z, p.to.z, k)], tumble: k * p.spin * Math.PI * 2, yaw: p.yaw, phase: 'air' };
  }
  if (p.caught) return { pos: [p.to.x, p.to.y, p.to.z], tumble: p.spin * Math.PI * 2, yaw: p.yaw, phase: 'caught' };
  const b = a - p.dur;
  // it lands on its side, hops once, and settles flat (the tumble eases to the next whole turn)
  const full = Math.ceil(p.spin) * Math.PI * 2;
  if (b < FLIGHT.bounce) {
    const k = b / FLIGHT.bounce;
    return { pos: [p.to.x, p.to.y + FLIGHT.lie + Math.sin(k * Math.PI) * FLIGHT.hop, p.to.z], tumble: lerp(p.spin * Math.PI * 2, full, k * (2 - k)), yaw: p.yaw + 0.4 * k, phase: 'bounce' };
  }
  return { pos: [p.to.x, p.to.y + FLIGHT.lie, p.to.z], tumble: full, yaw: p.yaw + 0.4, phase: 'down' };
}

/**
 * Where a treat for a cat should land: in front of it, toward you, far enough for a pounce when there is room.
 * cat: {x, z, heading}; you: {x, z}. Returns {x, z, pounce} (pounce: it will leap onto it).
 */
export function catSpot(cat, you, { mouth = 2.7, pounce = 4.8, keep = null } = {}) {
  const dx = you.x - cat.x, dz = you.z - cat.z, d = Math.hypot(dx, dz) || 1;
  let ux = dx / d, uz = dz / d;
  // far enough from it for a leap (pounce + mouth), toward you
  const far = pounce > 0 ? pounce + mouth + 0.4 : mouth + 2.6;
  if (d < far + 4) {
    // you are close: it goes off to one side (the side it is facing), not at your feet
    const fx = Math.sin(cat.heading ?? 0), fz = Math.cos(cat.heading ?? 0);
    const rot = (a) => [ux * Math.cos(a) - uz * Math.sin(a), ux * Math.sin(a) + uz * Math.cos(a)];
    const A = rot(1.05), B = rot(-1.05);
    [ux, uz] = A[0] * fx + A[1] * fz >= B[0] * fx + B[1] * fz ? A : B;
  }
  let s = { x: cat.x + ux * far, z: cat.z + uz * far };
  if (keep) s = keep(s.x, s.z);
  const got = Math.hypot(s.x - cat.x, s.z - cat.z);
  return { x: s.x, z: s.z, pounce: pounce > 0 && got > mouth + pounce * 0.6 };
}

/**
 * Who gets the treat: the nearest one that can have it, with whoever had the last one a little further down
 * the list (so the two cats take turns when they are together). Candidates: {who, x, z, ok}.
 * Returns the chosen candidate or null.
 */
export function chooseTarget(you, list, last = null, reach = TREAT.reach) {
  let best = null, bestScore = Infinity;
  for (const c of list) {
    if (!c || !c.ok) continue;
    const d = Math.hypot(c.x - you.x, c.z - you.z);
    if (d > reach) continue;
    const score = d + (c.who === last ? 9 : 0) + (c.who === 'parrot' ? -4 : 0);   // (the parrot only waits so long)
    if (score < bestScore) { bestScore = score; best = c; }
  }
  return best;
}
