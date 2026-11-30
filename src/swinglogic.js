// Day 11 (idea by @elenaabrosimova1968: "MORE toys"): a swing with a bell for the parrot. A wooden play stand stands
// beside the perch, with a ring swing on two chains and a little brass bell inside the ring. While a parrot waits on
// its perch with your seed, tap the swing (or leave it waiting a while): it flits across onto the swing, pumps it
// higher and higher, pecks the bell, gives a happy squawk, and flits back to its perch: a couple of coins for you.
// Tap the swing with nobody on it and it just swings, and the bell rings.
//
// Pure logic, no three.js: where the stand is, the swing's angle as a pure function of the clock (a damped pendulum
// driven by pushes), and the timeline of a ride. swing.js draws it, parrots.js moves the bird, main.js wires it up.
import { GARDEN_AT, gardenFrame, SCALE } from './gardenlogic.js';

const clamp01 = (x) => Math.min(1, Math.max(0, x));

// ---------------------------------------------------------------- where it is (metres in the world)
/** The stand: to the right of the perch (as you face the garden's front), half a metre (real) along, facing the same way. */
export const SWING_LX = 22.5, SWING_LZ = 3.5;
export const SWING_AT = { ...gardenFrame(SWING_LX, SWING_LZ), rot: GARDEN_AT.rot, scale: SCALE };
const SC = Math.cos(SWING_AT.rot), SS = Math.sin(SWING_AT.rot);
/** a spot in the stand's own frame (lx to its right as you face its front, lz out of its front) in the world */
export const swingFrame = (lx, lz) => ({ x: SWING_AT.x + SC * lx + SS * lz, z: SWING_AT.z - SS * lx + SC * lz });
/** its footprint as a circle (world metres): you, the cats and the bombs go round it */
export const SWING_CIRCLE = { x: SWING_AT.x, z: SWING_AT.z, r: 3.4 };
/** a spot pushed out of its footprint by r (the cats go round it, never through it) */
export function outOfSwing(x, z, r = 0) {
  const dx = x - SWING_CIRCLE.x, dz = z - SWING_CIRCLE.z, d = Math.hypot(dx, dz), R = SWING_CIRCLE.r + r;
  if (d >= R) return [x, z];
  const ux = d > 1e-4 ? dx / d : Math.sin(SWING_AT.rot), uz = d > 1e-4 ? dz / d : Math.cos(SWING_AT.rot);
  return [SWING_CIRCLE.x + ux * R, SWING_CIRCLE.z + uz * R];
}
/** where you stand to give it a push, and how near counts as "at the swing" */
export const SWING_STAND = swingFrame(0, 6.4);
export const SWING_NEAR = 9.5;
export const atSwing = (x, z) => Math.hypot(x - SWING_AT.x, z - SWING_AT.z) < SWING_NEAR;
/** where the cats sit to watch a ride: in front of it, a little to each side, looking up at it */
export const WATCH = { kitty: swingFrame(-0.6, 8.0), friend: swingFrame(-3.6, 3.4) };

// ---------------------------------------------------------------- the model's measures (swing.json replaces them)
/**
 * Real-size metres, Blender axes (x right, -y front, z up) from the build (art/day11/build_swing.py).
 * pivot: where the ring hangs from the crossbar; grip: where the parrot's origin goes, at rest; gripLength: pivot to grip.
 * sign: which way a positive swing angle turns SwingPivot about its local X (+1: toward the front, -Y in Blender).
 */
export const INFO = { pivot: [0, 0, 0.64], grip: [0, 0, 0.415], gripLength: 0.225, bellPeck: [0.035, -0.02, -0.06], sign: 1, safe: 0.6 };
export function setSwingInfo(info) {
  if (!info || typeof info !== 'object') return;
  for (const k of ['pivot', 'grip', 'bellPeck']) if (Array.isArray(info[k]) && info[k].length === 3 && info[k].every(Number.isFinite)) INFO[k] = info[k].map(Number);
  for (const k of ['gripLength', 'safe']) if (Number.isFinite(info[k]) && info[k] > 0) INFO[k] = info[k];
  if (info.sign === 1 || info.sign === -1) INFO.sign = info.sign;
}

// ---------------------------------------------------------------- the pendulum
/** The swing: real pendulum timing for its length (time is real time, like the cats' gaits), a slow fade, a cap. */
export const SWING = {
  g: 9.81,
  fade: 3.4,          // seconds for a swing to die down to a third (rope and wood friction)
  max: 0.55,          // it never swings further than this (rad); a soft cap, so it stays smooth
  tap: 0.3,           // a push from you (rad of swing it adds)
  ringAbove: 0.1,     // the bell rings at each end of a swing bigger than this (rad)
};
/** seconds for one swing there and back (2·pi·sqrt(L/g)) */
export const period = () => 2 * Math.PI * Math.sqrt(INFO.gripLength / SWING.g);

/**
 * The swing's angle at t (rad; + = toward its front) and how fast it is turning (rad/s), from the pushes it has had.
 * Each push {t, a} starts a damped swing of size a; they add up, under a soft cap. A pure function of the clock.
 */
export function swingState(pushes, t) {
  const w = (2 * Math.PI) / period(), k = 1 / SWING.fade;
  let raw = 0, vel = 0;
  for (const p of pushes) {
    const s = t - p.t;
    if (s <= 0) continue;
    const e = p.a * Math.exp(-s * k);
    raw += e * Math.sin(w * s);
    vel += e * (w * Math.cos(w * s) - k * Math.sin(w * s));
  }
  const M = SWING.max, th = Math.tanh(raw / M);
  return { angle: M * th, vel: vel * (1 - th * th) };
}
export const swingAngle = (pushes, t) => swingState(pushes, t).angle;

// ---------------------------------------------------------------- a ride
/**
 * The parrot's clip timings (parrot.json replaces them via parrots.js). Flit: a hop-flutter from bar to bar, done in
 * place (the root is moved along an arc in code): its feet leave the bar at `flitLeave`, touch the next at `flitTouch`.
 */
export const RIDE_CLIPS = { Flit: 0.8, flitLeave: 0.2, flitTouch: 0.6, Ride: 2.0, Peck: 0.7, peckHit: 0.32, Squawk: 1.0 };
export function setRideClips(info) {
  if (!info || typeof info !== 'object') return;
  const c = info.clips || {};
  for (const k of ['Flit', 'Ride', 'Peck', 'Squawk']) if (Number.isFinite(c[k]) && c[k] > 0) RIDE_CLIPS[k] = c[k];
  for (const k of ['flitLeave', 'flitTouch', 'peckHit']) if (Number.isFinite(info[k]) && info[k] > 0) RIDE_CLIPS[k] = info[k];
}
/** How a ride goes: a moment to notice, about six swings on it, three pecks at the bell, a squawk, and back. */
export const RIDE = {
  react: 0.15,        // seconds from the tap to the start of its hop
  swings: 6,          // full swings it rides
  land: 0.1,          // the push its landing gives (rad)
  pump: 0.11,         // each pump it gives, once a swing, in time with it (rad)
  pumps: 5,
  pecks: [1, 2, 3],   // whole swings after it lands: when its beak meets the bell (always at the back end of a swing)
  squawkBefore: 1.15, // seconds before it hops back: a happy squawk
  kick: 0.05,         // the push its hop back gives
  arc: 1.6,           // how high (world m) its hop arcs between the bars
  coins: 2,           // what a ride pays (the first ride of each visit)
  selfAfter: 6.5,     // a parrot left waiting this long hops onto the swing by itself (once a visit)
};

/**
 * The timeline of a ride that starts at t (the tap). All times in seconds on the game clock.
 * @returns {{at:number, flit1:number, leave1:number, land:number, pecks:number[], squawk:number, flit2:number,
 *   leave2:number, back:number, end:number, pushes:{t:number,a:number}[]}}
 */
export function planRide(t) {
  const C = RIDE_CLIPS, T = period();
  const flit1 = t + RIDE.react, leave1 = flit1 + C.flitLeave, land = flit1 + C.flitTouch;
  const rideFor = RIDE.swings * T;
  const flit2 = land + rideFor, leave2 = flit2 + C.flitLeave, back = flit2 + C.flitTouch, end = flit2 + C.Flit;
  // it lands on the swing (a little push forward), then pumps once a swing, always at the same moment of the swing so
  // every pump adds to the last; it pecks the bell at the back end of a swing (where the bell swings toward it)
  const pushes = [{ t: land, a: RIDE.land }];
  for (let k = 1; k <= RIDE.pumps; k++) pushes.push({ t: land + k * T, a: RIDE.pump });
  pushes.push({ t: leave2, a: -RIDE.kick });
  const pecks = RIDE.pecks.map((n) => land + n * T + 0.75 * T).filter((h) => h + C.Peck < flit2 - 0.2);
  return { at: t, flit1, leave1, land, pecks, squawk: flit2 - RIDE.squawkBefore, flit2, leave2, back, end, pushes };
}
/** where in a ride it is at t: 'flit-on' | 'ride' | 'flit-back' | null (before it starts, or after it is back) */
export function ridePhase(r, t) {
  if (!r || t < r.flit1 || t >= r.end) return null;
  if (t < r.land) return 'flit-on';
  if (t < r.flit2) return 'ride';
  return 'flit-back';
}
/** on the swing (feet on its bar) at t? */
export const onSwing = (r, t) => !!r && t >= r.land && t < r.leave2;
/** how far along its hop between the bars it is (0 = still on the bar it left, 1 = on the next), and which way */
export function flitK(r, t) {
  if (t < r.land) return { from: 'perch', k: clamp01((t - r.leave1) / (r.land - r.leave1)) };
  return { from: 'swing', k: clamp01((t - r.leave2) / (r.back - r.leave2)) };
}

/**
 * The bell's clapper, as a pure function of the clock: it trails the swing (a little pendulum inside a pendulum) and
 * wobbles hard after each peck. Rad, about the bell's own X.
 */
export function clapperAngle(pushes, pecks, t) {
  const lag = swingAngle(pushes, t - 0.09) - swingAngle(pushes, t);
  let c = Math.max(-0.6, Math.min(0.6, lag * 3.2));
  for (const h of pecks) {
    const s = t - h;
    if (s > 0 && s < 1.2) c += 0.42 * Math.exp(-s / 0.22) * Math.sin(s * 2 * Math.PI * 5.5);
  }
  return Math.max(-0.75, Math.min(0.75, c));
}

/**
 * When the bell rings between t0 and t1 (exclusive, inclusive): at each end of a big enough swing (its turn has
 * changed sign), and at every peck. Found by stepping the pure swing at 240 Hz, so any frame rate gets the same list.
 * @returns {{t:number, kind:'swing'|'peck', size:number}[]}
 */
export function bellRings(pushes, pecks, t0, t1) {
  const out = [];
  if (!(t1 > t0)) return out;
  // (on a fixed grid of 1/240 s, by whole steps: every call that covers a moment judges it from the same two samples)
  const HZ = 240;
  let k = Math.floor(t0 * HZ + 1e-7);
  let prev = swingState(pushes, k / HZ);
  for (k += 1; k / HZ <= t1 + 1e-12; k++) {
    const n = k / HZ, cur = swingState(pushes, n);
    if (n > t0 && Math.sign(cur.vel) !== Math.sign(prev.vel) && prev.vel !== 0 && Math.abs(cur.angle) > SWING.ringAbove)
      out.push({ t: n, kind: 'swing', size: clamp01(Math.abs(cur.angle) / SWING.max) });
    prev = cur;
  }
  for (const h of pecks) if (h > t0 && h <= t1) out.push({ t: h, kind: 'peck', size: 1 });
  return out.sort((a, b) => a.t - b.t);
}
