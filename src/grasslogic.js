// Day 12 (idea by @Darkbacon155: "Add grass to the baseplate and add texture to it"): the plate becomes a lawn.
// The tiles give way to a real lawn texture, and close to the camera thousands of Blender-made grass tufts, clover
// and little flowers grow on it. They sway in rolling gusts of wind, and part and flatten round you, the cats and
// their toys as you walk through. The slab's sides are the cut edge of a turf: grass roots and dark soil.
//
// Pure numbers and rules, no three.js: where grass may grow (not inside the cottage, the shop, the garden bed, or
// under the perch, the swing and the toy chest), how thick it grows with distance from the camera, the wind, and how
// a body pushes blades aside. grass.js draws it (the same rules again, in GLSL); the tests check these.
import { HOME, HOUSE, DOOR_OUT, CHEST, CHEST_R } from './homelogic.js';
import { GARDEN_AT, BED, PERCH_AT } from './gardenlogic.js';
import { SWING_CIRCLE } from './swinglogic.js';

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const k = clamp01((x - a) / (b - a)); return k * k * (3 - 2 * k); };

/** The lawn as a whole. tile: one repeat of the ground texture (m); scale: the tufts are drawn this much bigger than
 *  their real size, like every cat-world model; edge: grass stops this far in from the plate's rim (the turf edge
 *  shows there instead). */
export const LAWN = { tile: 4, scale: 14, plateHalf: 128, edge: 1.2 };

// The house's own frame (homelogic.js: world = HOME + rotY(rot) * local)
const HC = Math.cos(HOME.rot), HS = Math.sin(HOME.rot);
const SHOP = { x: 25, z: -27 };                            // (town.js SHOP / SHOP_BOX, repeated here so this file stays three.js free)
SHOP.rot = Math.atan2(-SHOP.x, -SHOP.z);
const SB = { cz: -0.3, hx: 7.6, hz: 4.4 };
const shopBox = (() => { const c = Math.cos(SHOP.rot), s = Math.sin(SHOP.rot); return { x: SHOP.x + s * SB.cz, z: SHOP.z + c * SB.cz }; })();

/**
 * Where no grass grows: rotated boxes {x, z, hx, hz, rot} and circles {x, z, r} (world metres), each with a soft edge
 * (`soft` metres) over which the tufts thin out and shrink, so a lawn meets a wall the way a real one does, not in a
 * cut line. The rule for both: a box contains (x, z) when |local x| < hx and |local z| < hz, local = rotY(-rot).
 */
export const KEEP_OUT = {
  boxes: [
    // the cottage: its walls and the floor inside (the roof lifts off while you are in: no grass on the rug)
    { x: HOME.x, z: HOME.z, hx: HOUSE.ox + 0.6, hz: HOUSE.oz + 0.6, rot: HOME.rot, soft: 1.6 },
    // the doormat and the step outside the arched door
    { x: DOOR_OUT.x, z: DOOR_OUT.z, hx: 4.2, hz: 2.4, rot: HOME.rot, soft: 1.2 },
    // the kitty shop (its plank floor runs out under the counter)
    { x: shopBox.x, z: shopBox.z, hx: SB.hx + 1.0, hz: SB.hz + 2.4, rot: SHOP.rot, soft: 1.6 },
    // the garden's raised bed (its own soil inside, a few weeds of its own along the boards)
    { x: GARDEN_AT.x, z: GARDEN_AT.z, hx: BED.w / 2 + 0.5, hz: BED.d / 2 + 0.5, rot: GARDEN_AT.rot, soft: 1.2 },
  ],
  circles: [
    { x: PERCH_AT.x, z: PERCH_AT.z, r: 1.6, soft: 1.0 },            // the perch's round foot
    { x: SWING_CIRCLE.x, z: SWING_CIRCLE.z, r: 2.6, soft: 1.0 },    // the swing's sledge feet
    { x: CHEST.x, z: CHEST.z, r: CHEST_R + 0.2, soft: 1.0 },        // the toy chest
  ],
};

/** How much grass grows at (x, z): 1 = a full lawn, 0 = none (inside a building, off the plate). */
export function lawnCover(x, z) {
  let k = 1;
  const rim = LAWN.plateHalf - LAWN.edge - Math.max(Math.abs(x), Math.abs(z));
  k = Math.min(k, smooth(0, 1.5, rim));
  for (const b of KEEP_OUT.boxes) {
    const c = Math.cos(b.rot), s = Math.sin(b.rot), dx = x - b.x, dz = z - b.z;
    const lx = c * dx - s * dz, lz = s * dx + c * dz;
    // the signed distance outside the box (negative inside), measured on the box's own axes
    const ox = Math.abs(lx) - b.hx, oz = Math.abs(lz) - b.hz;
    const out = Math.hypot(Math.max(ox, 0), Math.max(oz, 0)) + Math.min(Math.max(ox, oz), 0);
    k = Math.min(k, smooth(0, b.soft, out));
  }
  for (const r of KEEP_OUT.circles) k = Math.min(k, smooth(0, r.soft, Math.hypot(x - r.x, z - r.z) - r.r));
  return k;
}

/**
 * How thick the tufts grow at a distance d (m) from the camera, 0..1 of the near density: every tuft has its own
 * random number and shows while that number is under this, so the lawn thins out smoothly with distance instead of
 * ending in a line. Near: the full set, out to `full`; then fewer and fewer, none past `far`.
 */
// Distances are from the camera itself (3D), since that is what decides how big a tuft looks: the game's camera
// usually sits 8-15 m up, 20-30 m from you. The far field's tufts are drawn a bit bigger (scale) and sparser.
export const FIELD = {
  pc: {
    near: { span: 36, density: 2.0, full: 16, fade: 24, scale: 1 },
    far: { span: 100, density: 0.95, from: 12, full: 26, fade: 60, scale: 1.3 },
    bloom: { span: 80, density: 0.045, full: 26, fade: 44, scale: 1 },
  },
  phone: {
    near: { span: 24, density: 1.25, full: 11, fade: 17, scale: 1 },
    far: { span: 70, density: 0.72, from: 8, full: 22, fade: 42, scale: 1.35 },
    bloom: { span: 56, density: 0.035, full: 18, fade: 32, scale: 1 },
  },
};
/** the near field (full-detail tufts): all of them out to full, thinning to none at fade */
export const nearDensity = (d, f) => 1 - smooth(f.full, f.fade, d);
/** the far field (the lighter tufts): coming in where the near field thins out, thinning to none at fade */
export const farDensity = (d, f) => smooth(f.from, f.full, d) * (1 - smooth(f.full, f.fade, d));

/** how many tufts a field holds: its square's area times its density per square metre */
export const fieldCount = (f) => Math.round(f.span * f.span * f.density);

/** The kinds of tuft, and how often each is picked (near and far fields; the flowers are their own field). */
export const TUFTS = [
  { name: 'TuftA', share: 0.6 },
  { name: 'TuftB', share: 0.27 },
  { name: 'TuftC', share: 0.06 },
  { name: 'Clover', share: 0.07 },
];
export const FLOWERS = [
  { name: 'Daisy', share: 0.5 },
  { name: 'Buttercup', share: 0.3 },
  { name: 'CloverFlower', share: 0.2 },
];

/** A stable random number for instance i of a field (0..1), the same in every run (a recording is frame exact). */
export function hash(i, k = 0) {
  const v = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

/**
 * The seeds of a field: for each tuft its place inside the field's square (0..1, 0..1), its turn, its size and its
 * own random number (which decides whether it shows at its distance). Split among the kinds by their shares, in
 * order, so each kind is one InstancedMesh: returns { kind: Float32Array(n * 4) }.
 */
export function fieldSeeds(total, kinds, salt = 0) {
  const out = {};
  const counts = kinds.map((k) => Math.round(total * k.share));
  let i = 0;
  kinds.forEach((k, j) => {
    const a = new Float32Array(counts[j] * 4);
    for (let n = 0; n < counts[j]; n++, i++) {
      a[n * 4] = hash(i, 1 + salt);
      a[n * 4 + 1] = hash(i, 2 + salt);
      a[n * 4 + 2] = hash(i, 3 + salt);      // turn (x 2 pi) and size (from it, mixed again in the shader)
      a[n * 4 + 3] = hash(i, 4 + salt);      // the tuft's own number: shows while the density at its distance is above it
    }
    out[k.name] = a;
  });
  return out;
}

/**
 * Where a field's tuft is in the world, for a field of `span` metres centred near (cx, cz): the square of tufts
 * repeats every span metres, and each tuft is drawn in the copy of the square nearest the centre. So the field
 * travels with the camera, but every tuft stays put on the ground until it is far behind (and long faded out).
 */
export function wrapPlace(u, v, span, cx, cz) {
  const wrap = (p, c) => { const r = ((p - c + span / 2) % span + span) % span; return r - span / 2 + c; };
  return [wrap(u * span, cx), wrap(v * span, cz)];
}

/** Where the field is centred: on the ground a little ahead of the camera (most of what it sees is ahead of it). */
export function fieldCentre(cam, fwd, f) {
  const l = Math.hypot(fwd[0], fwd[1]) || 1;
  const ahead = f.span * 0.22;
  return [cam[0] + (fwd[0] / l) * ahead, cam[2] + (fwd[1] / l) * ahead];
}

// ---------------------------------------------------------------- the wind
/** Rolling gusts: a slow swell across the lawn from the wind's quarter (the same in GLSL). dir: where it blows to. */
export const WIND = { dir: [0.83, -0.56], speed: 4.2, wave: 0.075, sway: 0.16, gust: 0.34, flutter: 0.05 };
/** how hard the wind leans the blades over at (x, z) and time t: about 0..1 */
export function windAt(x, z, t) {
  const along = x * WIND.dir[0] + z * WIND.dir[1];
  const across = -x * WIND.dir[1] + z * WIND.dir[0];
  const swell = 0.5 + 0.5 * Math.sin((along - t * WIND.speed) * WIND.wave + Math.sin(across * 0.031) * 1.6);
  const gust = 0.5 + 0.5 * Math.sin((along - t * WIND.speed * 1.35) * WIND.wave * 0.38 + across * 0.012 + 1.3);
  return WIND.sway * (0.4 + 0.6 * swell) + WIND.gust * swell * gust * gust;
}

// ---------------------------------------------------------------- walking through
/** Up to this many bodies part the grass at once (you, the two cats, a toy). r: how wide (m), each body's own. */
export const PUSHERS = { max: 5, you: 2.3, kitty: 3.0, friend: 2.0, toy: 1.1 };
/**
 * How far a blade standing at (x, z) is pushed over by a body at (px, pz) with radius r: 0 (untouched) .. 1 (pressed
 * flat). It falls off smoothly toward the edge of the body's circle; the blade leans away from the body's middle.
 */
export function pushAt(x, z, px, pz, r) {
  const d = Math.hypot(x - px, z - pz);
  return 1 - smooth(r * 0.35, r, d);
}

// ---------------------------------------------------------------- the lawn rolling out (the Short's first shot)
/**
 * The lawn spreads out over the old tiles from a point, in a ring that grows outward. Returns how grown the lawn
 * is at distance d from that point, at `a` seconds after it started: 0 = still tiles, 1 = a full lawn. The ring's
 * front is a few metres wide (the tufts sprout up just behind it).
 */
export const GROW = { speed: 9, accel: 7, front: 5 };
export const growRadius = (a) => (a <= 0 ? 0 : GROW.speed * a + 0.5 * GROW.accel * a * a);
export const grownAt = (d, a) => clamp01((growRadius(a) - d) / GROW.front);
