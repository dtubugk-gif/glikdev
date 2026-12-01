// Day 12 (idea by @Darkbacon155: "Add grass to the baseplate and add texture to it"): the lawn
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { LAWN, KEEP_OUT, lawnCover, FIELD, nearDensity, farDensity, fieldCount, TUFTS, FLOWERS, fieldSeeds, hash, wrapPlace,
  fieldCentre, WIND, windAt, PUSHERS, pushAt, GROW, growRadius, grownAt } from '../src/grasslogic.js';
import { HOME, HOUSE, homeFrame, DOOR_OUT, CHEST } from '../src/homelogic.js';
import { GARDEN_AT, PERCH_AT, gardenFrame } from '../src/gardenlogic.js';
import { SWING_AT } from '../src/swinglogic.js';
import { DEMOS, KITTY_DEMOS, demoPose } from '../src/demo.js';

const GAME = join(dirname(fileURLToPath(import.meta.url)), '..');
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);

test('grass grows on the open plate, and not inside the cottage, the shop or the garden bed', () => {
  for (const [x, z] of [[0, 0], [7.5, 7], [2, -1], [-30, 30], [60, 40], [-90, -90]]) assert.equal(lawnCover(x, z), 1, `open lawn at ${x}, ${z}`);
  // the cottage: its middle, near each inside corner, and the step outside the door
  for (const [lx, lz] of [[0, 0], [HOUSE.ix - 1, HOUSE.iz - 1], [-(HOUSE.ix - 1), -(HOUSE.iz - 1)]]) {
    const p = homeFrame(lx, lz);
    assert.equal(lawnCover(p.x, p.z), 0, `in the cottage at ${lx}, ${lz}`);
  }
  assert.equal(lawnCover(DOOR_OUT.x, DOOR_OUT.z), 0, 'on the doormat');
  // the shop (town.js SHOP_BOX: its middle), the garden bed, under the perch, the swing and the toy chest
  for (const [x, z, what] of [[25 + Math.sin(Math.atan2(-25, 27)) * -0.3, -27 + Math.cos(Math.atan2(-25, 27)) * -0.3, 'shop'],
    [GARDEN_AT.x, GARDEN_AT.z, 'garden bed'], [PERCH_AT.x, PERCH_AT.z, 'perch'], [SWING_AT.x, SWING_AT.z, 'swing'], [CHEST.x, CHEST.z, 'chest']]) {
    assert.equal(lawnCover(x, z), 0, what);
  }
  // past the rim of the plate: none; well in from it: all
  assert.equal(lawnCover(LAWN.plateHalf - 0.2, 0), 0, 'the rim');
  assert.equal(lawnCover(0, -LAWN.plateHalf + LAWN.edge + 2), 1, 'just in from the rim');
});

test('a lawn meets a wall softly: the grass thins out over the keep-out edge, it does not stop in a line', () => {
  // walk out of the garden bed's front: 0 inside, rising smoothly to 1, never going back down
  let last = -1, mid = 0;
  for (let f = 0; f <= 14; f += 0.1) {
    const p = gardenFrame(0, f);
    const k = lawnCover(p.x, p.z);
    assert.ok(k >= last - 1e-12, `rising at ${f}`);
    if (k > 0.05 && k < 0.95) mid++;
    last = k;
  }
  assert.equal(last, 1);
  assert.ok(mid >= 4, `a soft edge (${mid} steps between)`);
});

test('the shop box here matches town.js (grasslogic cannot import it: town.js needs three.js)', () => {
  const src = readFileSync(join(GAME, 'src', 'town.js'), 'utf8');
  assert.match(src, /export const SHOP = \{ x: 25, z: -27, scale: 14 \}/);
  assert.match(src, /const BOX = \{ cz: -0\.3, hx: 7\.6, hz: 4\.4 \}/);
  const shop = KEEP_OUT.boxes[2];
  near(shop.rot, Math.atan2(-25, 27), 1e-12, 'shop turn');
  near(shop.x, 25 + Math.sin(shop.rot) * -0.3, 1e-9, 'shop x');
  near(shop.z, -27 + Math.cos(shop.rot) * -0.3, 1e-9, 'shop z');
  assert.ok(shop.hx >= 7.6 && shop.hz >= 4.4, 'at least the walls');
});

test('the demo spots and your start are on open lawn, clear of everything', () => {
  const spots = [[7.5, 7], [2, -1], [-5.5, 2.5], [7, 2.5], [1.5, 1.2], [-19, 8], [13, -1.5], [-24, 4.5], [9, -5]];
  for (const [x, z] of spots) assert.equal(lawnCover(x, z), 1, `${x}, ${z}`);
});

test('tufts thin out with distance: the near field fades as the far field comes in, so the lawn never ends in a line', () => {
  for (const f of [FIELD.pc, FIELD.phone]) {
    assert.equal(nearDensity(0, f.near), 1);
    assert.equal(nearDensity(f.near.fade + 0.01, f.near), 0);
    assert.equal(farDensity(0, f.far), 0, 'no big far tufts right under the lens');
    // from the lens out to the far field's fade there is always some grass
    for (let d = 0; d < f.far.fade - 6; d += 0.5) assert.ok(nearDensity(d, f.near) + farDensity(d, f.far) > 0.05, `grass at ${d} m`);
    assert.equal(farDensity(f.far.fade + 0.01, f.far), 0);
    // the squares the fields travel in are big enough to hold every tuft they show, ahead and to the sides
    for (const fl of [f.near, f.far, f.bloom]) assert.ok(fl.span / 2 + fl.span * 0.22 >= fl.fade * 0.95, `span ${fl.span} for fade ${fl.fade}`);
  }
});

test('seeds: the same every run, split among the kinds by their shares', () => {
  const a = fieldSeeds(1000, TUFTS), b = fieldSeeds(1000, TUFTS);
  for (const k of TUFTS) {
    assert.deepEqual(a[k.name], b[k.name], k.name);
    near(a[k.name].length / 4, 1000 * k.share, 1, `${k.name} count`);
    for (const v of a[k.name]) assert.ok(v >= 0 && v < 1);
  }
  near(TUFTS.reduce((s, k) => s + k.share, 0), 1, 1e-9, 'tuft shares');
  near(FLOWERS.reduce((s, k) => s + k.share, 0), 1, 1e-9, 'flower shares');
  // a different field, different seeds
  assert.notDeepEqual(fieldSeeds(100, TUFTS, 10).TuftA, fieldSeeds(100, TUFTS, 0).TuftA);
  // the random numbers are spread out (no clumps): about a quarter in each quarter
  const q = [0, 0, 0, 0];
  for (let i = 0; i < 4000; i++) q[Math.floor(hash(i, 4) * 4)]++;
  for (const n of q) assert.ok(n > 850 && n < 1150, `quarters ${q}`);
});

test('a field travels with the camera, but a tuft stays put on the ground while it is in the field', () => {
  const span = 36;
  for (let i = 0; i < 200; i++) {
    const u = hash(i, 1), v = hash(i, 2);
    const [x0, z0] = wrapPlace(u, v, span, 10, -4);
    assert.ok(Math.abs(x0 - 10) <= span / 2 + 1e-9 && Math.abs(z0 + 4) <= span / 2 + 1e-9, 'inside the square');
    const [x1, z1] = wrapPlace(u, v, span, 10.4, -4.3);   // the camera moves a little
    const moved = Math.hypot(x1 - x0, z1 - z0);
    assert.ok(moved < 1e-9 || Math.abs(moved - span) < 1e-6 || Math.abs(moved - span * Math.SQRT2) < 1e-6, `tuft ${i} jumped ${moved}`);
  }
  // the square sits ahead of the camera
  const [cx, cz] = fieldCentre([0, 12, 0], [0, -1], FIELD.pc.far);
  assert.equal(cx, 0); assert.ok(cz < -10);
});

test('the wind: gentle everywhere, rolling in gusts, the same at the same time', () => {
  let lo = Infinity, hi = -Infinity;
  for (let t = 0; t < 30; t += 0.37) for (let x = -60; x <= 60; x += 7) {
    const w = windAt(x, x * 0.5 - 10, t);
    lo = Math.min(lo, w); hi = Math.max(hi, w);
  }
  assert.ok(lo >= WIND.sway * 0.4 - 1e-9, `never dead still (${lo})`);
  assert.ok(hi <= WIND.sway + WIND.gust + 1e-9, `never a gale (${hi})`);
  assert.ok(hi - lo > 0.25, 'gusts you can see');
  assert.equal(windAt(3, 4, 5), windAt(3, 4, 5));
  // a gust travels the way the wind blows
  const at = (s, t) => windAt(WIND.dir[0] * s, WIND.dir[1] * s, t);
  let best = 0, bestS = 0;
  for (let s = 0; s < 40; s += 0.25) { const v = at(s, 1); if (v > best) { best = v; bestS = s; } }
  let best2 = 0, bestS2 = 0;
  for (let s = 0; s < 40; s += 0.25) { const v = at(s, 1.5); if (v > best2) { best2 = v; bestS2 = s; } }
  assert.ok(bestS2 > bestS, `downwind (${bestS} -> ${bestS2})`);
});

test('walking through: blades lean away from a body, flat under it, untouched beyond its reach', () => {
  for (const r of [PUSHERS.you, PUSHERS.kitty, PUSHERS.friend, PUSHERS.toy]) {
    assert.equal(pushAt(0, 0, 0, 0, r), 1);
    assert.equal(pushAt(r + 0.01, 0, 0, 0, r), 0);
    assert.ok(pushAt(r * 0.6, 0, 0, 0, r) > 0 && pushAt(r * 0.6, 0, 0, 0, r) < 1);
  }
  assert.ok(PUSHERS.kitty > PUSHERS.friend && PUSHERS.you > PUSHERS.toy, 'the big kitty parts more than Mochi; you more than a ball');
  assert.ok(PUSHERS.max >= 4, 'you, both cats and a toy at once');
});

test('the roll-out: the lawn spreads from its start, faster and faster, over the whole plate in a few seconds', () => {
  assert.equal(growRadius(0), 0);
  assert.equal(grownAt(1, 0), 0);
  let last = 0;
  for (let a = 0.1; a < 12; a += 0.1) { const r = growRadius(a); assert.ok(r > last); last = r; }
  assert.ok(growRadius(1) > 10, 'fast from the start');
  // corner to corner of the plate (from the middle) in under 10 s
  const corner = Math.hypot(LAWN.plateHalf, LAWN.plateHalf);
  assert.ok(growRadius(10) > corner, 'the whole plate');
  assert.equal(grownAt(0, 3), 1);
  assert.ok(grownAt(growRadius(2) - GROW.front / 2, 2) > 0.4 && grownAt(growRadius(2) - GROW.front / 2, 2) < 0.6, 'a front a few metres wide');
});

test('the lawn scenes exist, roll out (the first shot), and have a camera', () => {
  for (const n of ['grassgrow', 'grasswalk', 'grasskick', 'grasswind', 'grassposter']) {
    assert.ok(DEMOS.includes(n), n);
    assert.ok(KITTY_DEMOS[n], `${n} has a scene`);
  }
  assert.ok(KITTY_DEMOS.grassgrow.lawn?.roll?.at < 0.5, 'the Short starts on the tiles and it is moving at once');
  const home = { az: 0.32, pol: 1.05, dist: 32, target: [0, 0, 0], shift: 0, fov: 60, horizon: 0.42, horizonAt: () => 0, edgeDip: () => 0 };
  const kit = { x: 2, z: -1, heading: 0, head: [2, 4, -1], bowl: null, yarn: { x: 5, y: 0.5, z: 4 }, player: { x: 0, z: 6 } };
  for (const n of ['grassgrow', 'grasswalk', 'grasskick', 'grasswind', 'grassposter']) {
    for (const t of [0, 1.5, 4]) {
      const p = demoPose(n, t, home, kit);
      assert.ok(p && p.position && p.look, `${n} at ${t}`);
      assert.ok(p.position[1] > 1.2, `${n}: the lens is above the grass`);
    }
  }
});

test('every file the lawn needs is there, and the page knows the new modules', () => {
  const files = ['src/grasslogic.js', 'src/grass.js', 'models/lawn.glb', 'models/lawn.json',
    ...['BaseColor.jpg', 'Normal.png', 'Roughness.png', 'AO.png'].flatMap((f) => [`models/lawn/T_Lawn_${f}`, `models/lawn/T_Lawn_${f.replace('.', '_1k.')}`]),
    'models/lawn/T_Turf_BaseColor.jpg', 'models/lawn/T_Turf_Normal.png', 'models/lawn/T_Turf_Roughness.png'];
  for (const f of files) assert.ok(existsSync(join(GAME, f)), f);
  const html = readFileSync(join(GAME, 'index.html'), 'utf8');
  for (const m of ['grasslogic.js', 'grass.js']) assert.ok(html.includes(`"./src/${m}": "./src/${m}?v=`), `import map: ${m}`);
  const glb = readFileSync(join(GAME, 'models', 'lawn.glb'));
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
  const names = json.nodes.map((n) => n.name);
  for (const k of [...TUFTS, ...FLOWERS]) assert.ok(names.includes(k.name), `lawn.glb: ${k.name}`);
  // every tuft carries its data colours (how far along the blade, its own number, petal or not)
  for (const k of [...TUFTS, ...FLOWERS]) {
    const node = json.nodes.find((n) => n.name === k.name);
    const prim = json.meshes[node.mesh].primitives[0];
    assert.ok(prim.attributes.COLOR_0 !== undefined, `${k.name}: COLOR_0`);
  }
});

test('the lawn is light enough for a phone: triangles drawn at once stay within budget', () => {
  const info = JSON.parse(readFileSync(join(GAME, 'models', 'lawn.json'), 'utf8'));
  const tris = (name) => info.meshes?.[name]?.tris ?? info.meshes?.[name]?.triangles;
  const budget = (f) => {
    let t = 0;
    for (const k of TUFTS) t += fieldCount(f.near) * k.share * tris(k.name) + fieldCount(f.far) * k.share * (tris(`${k.name}_LOD1`) ?? tris(k.name));
    for (const k of FLOWERS) t += fieldCount(f.bloom) * k.share * tris(k.name);
    return t;
  };
  for (const k of [...TUFTS, ...FLOWERS]) assert.ok(tris(k.name) > 0, `lawn.json: tris of ${k.name}`);
  const pc = budget(FIELD.pc), phone = budget(FIELD.phone);
  assert.ok(pc < 1.2e6, `PC: ${Math.round(pc)} triangles`);
  assert.ok(phone < 3.2e5, `phone: ${Math.round(phone)} triangles`);
});

test('the Day 12 log entry: the lawn, by the viewer who asked for it', () => {
  const days = JSON.parse(readFileSync(join(GAME, 'days.json'), 'utf8'));
  const d = days.find((e) => e.day === 12);
  assert.ok(d, 'Day 12 is in the log');
  assert.equal(d.by, 'Darkbacon155');
  assert.match(d.idea, /grass/i);
  assert.ok(d.headline && d.alt, 'headline and alt');
});
