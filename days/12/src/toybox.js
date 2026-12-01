// Day 10 (idea by @stevenfettterley6291: "Toys"): the toy chest. A painted wooden chest outside the cottage holds
// her toys: walk up to it (or tap it) and its lid swings open; the toy you pick hops out of it and her game starts
// there. models/toys10.glb (art/day10/build_toys10.py) holds it (ToyChest, its lid ChestLid hinged at the back).
// The lid's swing is a pure function of the kitty's clock (open and close times), so recordings stay frame-exact.
import * as THREE from '../vendor/three/three.module.js';
import { GLTFLoader } from '../vendor/three/addons/loaders/GLTFLoader.js';
import { skyReflections } from './outfits.js';
import { CHEST, chestFrame, CHEST_STAND, CHEST_NEAR, atChest, outOfChest, CHEST_R } from './homelogic.js';

export { CHEST, chestFrame, CHEST_STAND, CHEST_NEAR, atChest, outOfChest, CHEST_R };
/** The lid: how far it opens (radians about its hinge, the model's local X), and how long the swing takes. The sign
 *  and the stop are the model's (art/day10/build_toys10.py says which way opens it). */
export const LID = { open: -1.85, up: 0.42, down: 0.3 };
/** where a toy lands when it hops out: out to the chest's open side (its +x: the cottage is on its -x), a little forward,
 *  so it lands in view of you standing at its front, and of the camera behind you */
export const HOP_OUT = { side: 8.5, out: 3.5 };

const clamp01 = (k) => Math.max(0, Math.min(1, k));
/** the lid's angle (0 = shut) `a` seconds after it was told to open, `c` seconds after it was told to close (or null) */
export function lidAngle(a, c = null) {
  if (a == null || a < 0) return 0;
  // up with a little bounce off its stop
  const k = clamp01(a / LID.up);
  const e = 1 - (1 - k) ** 3;
  let open = e + (k >= 1 ? 0.06 * Math.exp(-(a - LID.up) * 9) * Math.sin((a - LID.up) * 26) : 0);
  if (c != null && c >= 0) {
    const d = clamp01(c / LID.down);
    open = Math.min(open, 1) * (1 - d * d);                 // down it falls, faster as it goes
  }
  return LID.open * open || 0;                             // (never -0)
}

/** @param {{scene:THREE.Scene, url:string, renderer:THREE.WebGLRenderer}} o */
export async function createToyChest(o) {
  const gltf = await new GLTFLoader().loadAsync(o.url);
  const src = gltf.scene.getObjectByName('ToyChest');
  if (!src) throw new Error('toys10.glb has no ToyChest');
  const lid = src.getObjectByName('ChestLid');
  if (!lid) throw new Error('toys10.glb has no ChestLid');
  const env = skyReflections(o.renderer);
  const aniso = Math.min(8, o.renderer.capabilities.getMaxAnisotropy());
  src.removeFromParent();
  src.position.set(0, 0, 0);
  const group = new THREE.Group();
  group.name = 'ToyChestSet';
  group.add(src);
  group.position.set(CHEST.x, 0, CHEST.z);
  group.rotation.y = CHEST.rot;
  group.scale.setScalar(CHEST.scale);
  src.traverse((m) => {
    if (!m.isMesh) return;
    m.castShadow = true; m.receiveShadow = true;
    for (const mat of [].concat(m.material)) {
      if (mat.map) mat.map.anisotropy = aniso;
      mat.envMap = env; mat.envMapIntensity = mat.metalness > 0.5 ? 1.1 : 0.5;
    }
  });
  o.scene.add(group);
  group.updateMatrixWorld(true);
  // its size in the world (closed), for walking round it, tapping it and the toy's way out
  const size = new THREE.Box3().setFromObject(src).getSize(new THREE.Vector3());
  const half = { x: size.x / 2, z: size.z / 2 };
  const top = size.y;
  const rest = lid.quaternion.clone();
  const axis = new THREE.Vector3(1, 0, 0), q = new THREE.Quaternion();
  // a soft patch of shade on the ground under it
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 8, 32, 32, 31);
  gr.addColorStop(0, 'rgba(40,30,20,0.42)'); gr.addColorStop(1, 'rgba(40,30,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
  shade.rotation.x = -Math.PI / 2; shade.rotation.z = CHEST.rot;
  shade.scale.set(size.x * 1.5, size.z * 1.9, 1);
  shade.position.set(CHEST.x, 0.03, CHEST.z);
  shade.renderOrder = 1;
  o.scene.add(shade);

  let openAt = null, closeAt = null;
  const obb = new THREE.Box3(), ray = new THREE.Ray();
  return {
    group,
    /** walls to walk round (player.js boxes) */
    box: { x: CHEST.x, z: CHEST.z, hx: half.x + 0.4, hz: half.z + 0.4, rot: CHEST.rot },
    /** how tall it stands (closed), metres */
    top,
    /** the lid swings open at kitty-time t (already open: it stays open) */
    open(t) { if (openAt != null && (closeAt == null || closeAt < openAt)) return false; openAt = t; closeAt = null; return true; },
    /** ...and shuts at t */
    close(t) { if (openAt == null || closeAt != null) return false; closeAt = Math.max(t, openAt + LID.up); return true; },
    get isOpen() { return openAt != null && closeAt == null; },
    reset() { openAt = null; closeAt = null; lid.quaternion.copy(rest); },
    /** where a toy leaves it (the middle of its open mouth, a little above) and where it lands */
    hop() {
      const f = chestFrame(half.x + HOP_OUT.side, half.z + HOP_OUT.out);
      return { from: { x: CHEST.x, y: top + 0.6, z: CHEST.z }, land: { x: f.x, z: f.z } };
    },
    update(t) {
      const a = lidAngle(openAt == null ? null : t - openAt, closeAt == null ? null : t - closeAt);
      lid.quaternion.copy(rest).multiply(q.setFromAxisAngle(axis, a));
      if (closeAt != null && t - closeAt > LID.down) { openAt = null; closeAt = null; }
    },
    /** does this ray hit it (its box, a little generous) */
    pick(r) {
      src.updateMatrixWorld(true);
      obb.setFromObject(src);                               // (axis-aligned around the turned chest: generous enough)
      ray.copy(r);
      return !!ray.intersectBox(obb.expandByScalar(0.6), new THREE.Vector3());
    },
  };
}
