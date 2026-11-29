// Day 9: the treats you toss (idea by @elenaabrosimova1968: "Treats for parrot and cats"). treatlogic.js decides
// where they go and when; this file draws them: the one in your hand as you wind up, each one in the air, the
// ones on the floor, and each getting smaller with every bite the cat takes, until it is gone.
// models/treats.glb (art/day09/build_treats.py): `FishTreat` (the cats'), `SeedTreat` (the parrot's), `TreatJar`.
// Everything is a function of the clock, so recordings come out the same every time.
import * as THREE from '../vendor/three/three.module.js';
import { GLTFLoader } from '../vendor/three/addons/loaders/GLTFLoader.js';
import { skyReflections } from './outfits.js';
import { tossPose, landsAt } from './treatlogic.js';

/** Drawn bigger than life (×14 is cat size), so a treat reads from the camera across the plate (at ×14 a biscuit
 *  is a 20 px speck at 15 m: art/day09); the cookie in the parrot's beak is held nearer true size (`beak`). */
export const TREAT_LOOK = { fish: 14 * 2.3, seed: 14 * 2.1, inHand: 0.8, beak: 14 * 1.25 };
/** what is left of a treat after 0, 1, 2 and 3 bites */
const LEFT = [1, 0.72, 0.46, 0];

/**
 * @param {{scene:THREE.Scene, url:string, infoUrl?:string, renderer:THREE.WebGLRenderer}} o
 */
export async function createTreats(o) {
  const [gltf, info] = await Promise.all([new GLTFLoader().loadAsync(o.url),
    o.infoUrl ? fetch(o.infoUrl).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null]);
  const env = skyReflections(o.renderer);
  const src = { fish: gltf.scene.getObjectByName('FishTreat'), seed: gltf.scene.getObjectByName('SeedTreat'), jar: gltf.scene.getObjectByName('TreatJar') };
  if (!src.fish || !src.seed) throw new Error('treats.glb has no FishTreat or SeedTreat');
  for (const k of Object.keys(src)) {
    src[k]?.traverse((m) => {
      if (!m.isMesh) return;
      m.castShadow = true; m.receiveShadow = true;
      for (const mat of [].concat(m.material)) { mat.envMap = env; mat.envMapIntensity = 0.4; }
    });
  }
  // how thick each one is (m, real size): the pivot it tumbles about is its middle, and it lies on its bottom
  const size = (k, name) => {
    const s = (info?.objects || info)?.[name]?.size;           // (Blender X, Y, Z = three.js X, Z, Y)
    if (Array.isArray(s) && s.length === 3) return { w: s[0], d: s[1], h: s[2] };
    const b = new THREE.Box3().setFromObject(src[k]), v = b.getSize(new THREE.Vector3());
    return { w: v.x, d: v.z, h: v.y };
  };
  const dims = { fish: size('fish', 'FishTreat'), seed: size('seed', 'SeedTreat') };
  // the fish lies on its bottom; the cookie is centred on its origin (treats.json says so too)
  const bottom = { fish: true, seed: false };

  /** a treat to draw: a pivot at its middle, with the model hung under it */
  function make(kind) {
    const pivot = new THREE.Group();
    const m = src[kind].clone(true);
    m.position.set(0, bottom[kind] ? -dims[kind].h / 2 : 0, 0);
    m.rotation.set(0, 0, 0);
    pivot.add(m);
    pivot.visible = false;
    o.scene.add(pivot);
    return pivot;
  }
  const pool = { fish: Array.from({ length: 5 }, () => make('fish')), seed: Array.from({ length: 3 }, () => make('seed')) };
  const hand = { fish: make('fish'), seed: make('seed') };
  let tosses = [];                                            // {plan, eaten: () => {bites, eatenAt} | null, landed}
  const events = [];
  const e3 = new THREE.Euler();

  function pose(obj, kind, pos, yaw, tumble, k) {
    const sc = TREAT_LOOK[kind] * k;
    obj.visible = k > 0.001;
    obj.scale.setScalar(sc);
    // lying flat: its middle is half its thickness up off the floor
    obj.position.set(pos[0], pos[1] + dims[kind].h / 2 * sc, pos[2]);
    e3.set(tumble, yaw, 0, 'YXZ');
    obj.quaternion.setFromEuler(e3);
  }

  return {
    /** the jar itself (the shop's picture is made from it; the game does not draw it yet) */
    jar: src.jar || null,
    /** the cookie the parrot eats: a fresh copy for parrots.js to hold in its beak (radius in userData) */
    cookie() {
      const c = src.seed.clone(true);
      if (bottom.seed) c.position.y -= dims.seed.h / 2;
      const g = new THREE.Group(); g.add(c);
      g.userData.radius = Math.max(dims.seed.w, dims.seed.d) / 2;
      return g;
    },
    /** how big they are drawn (the parrot holds the cookie at this size) */
    look: TREAT_LOOK,
    /** a toss (treatlogic.js planToss); eaten(): the cat's snack {bites, eatenAt} as it eats it, or null */
    toss(plan, eaten = null) { tosses.push({ plan, eaten, landed: false }); },
    /** the treat in your hand while you wind up (pos: world, or null: none) */
    hold(kind, pos) {
      for (const k of ['fish', 'seed']) hand[k].visible = false;
      if (!pos || !hand[kind]) return;
      pose(hand[kind], kind, [pos.x, pos.y - dims[kind].h / 2 * TREAT_LOOK[kind] * TREAT_LOOK.inHand, pos.z], 0.6, 0.5, TREAT_LOOK.inHand);
    },
    /** what the lens keeps sharp: every treat in the air or on the floor */
    subjects(t) {
      const list = [];
      for (const s of tosses) { const p = tossPose(s.plan, t); if (p && p.phase !== 'caught') list.push(p.pos); }
      return list;
    },
    /** treats on their way or lying there, and not eaten yet */
    get count() { return tosses.length; },
    reset() { tosses = []; events.length = 0; for (const list of Object.values(pool)) for (const m of list) m.visible = false; for (const m of Object.values(hand)) m.visible = false; },
    /** every frame: draws them all; returns what happened ('treat-land') since the last call */
    update(t) {
      const out = events.splice(0);
      const used = { fish: 0, seed: 0 };
      for (const list of Object.values(pool)) for (const m of list) m.visible = false;
      tosses = tosses.filter((s) => {
        const p = tossPose(s.plan, t);
        if (!p) return true;
        if (p.phase === 'caught') return t - landsAt(s.plan) < 1;   // (the parrot has it now: parrots.js draws it)
        if (!s.landed && t >= landsAt(s.plan)) { s.landed = true; out.push({ type: 'treat-land', t: landsAt(s.plan), x: s.plan.to.x, z: s.plan.to.z, kind: s.plan.kind }); }
        const snack = s.eaten?.();
        if (snack && snack.eatenAt != null && t >= snack.eatenAt) return t - snack.eatenAt < 1;
        const bites = snack ? Math.min(3, snack.bites) : 0;
        const m = pool[s.plan.kind][used[s.plan.kind]++];
        if (m) pose(m, s.plan.kind, p.pos, p.yaw, p.tumble, LEFT[bites]);
        // a treat nobody came for stays a while, then it is tidied away
        return !(p.phase === 'down' && !snack && t - landsAt(s.plan) > 60);
      });
      return out;
    },
  };
}
