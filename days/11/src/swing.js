// Day 11 (idea by @elenaabrosimova1968: "MORE toys"): the parrot's swing, drawn. models/swing.glb
// (art/day11/build_swing.py): SwingStand (still), SwingPivot (turns about its local X: everything that swings is under
// it), SwingGrip (where the parrot's feet go), Bell with its BellClapper, BellPeck (where its beak taps the bell).
// swinglogic.js decides how it swings; this file only draws it, says where its grip and bell are at any time, and
// reports when the bell rings. All of it is a pure function of the clock and the pushes it has had, so recordings
// come out the same on every run.
import * as THREE from '../vendor/three/three.module.js';
import { GLTFLoader } from '../vendor/three/addons/loaders/GLTFLoader.js';
import { skyReflections } from './outfits.js';
import { SWING_AT, SWING, INFO, setSwingInfo, swingState, clapperAngle, bellRings } from './swinglogic.js';

export * from './swinglogic.js';

/** @param {{scene:THREE.Scene, url:string, infoUrl?:string, renderer:THREE.WebGLRenderer}} o */
export async function createSwing(o) {
  const [gltf, info] = await Promise.all([new GLTFLoader().loadAsync(o.url),
    o.infoUrl ? fetch(o.infoUrl).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null]);
  setSwingInfo(info);
  const root = gltf.scene;
  const pivot = root.getObjectByName('SwingPivot'), gripNode = root.getObjectByName('SwingGrip');
  if (!pivot || !gripNode) throw new Error('swing.glb has no SwingPivot or SwingGrip');
  const clapper = root.getObjectByName('BellClapper'), peckNode = root.getObjectByName('BellPeck') || root.getObjectByName('Bell');
  const env = skyReflections(o.renderer);
  const aniso = Math.min(8, o.renderer.capabilities.getMaxAnisotropy());
  const group = new THREE.Group();
  group.name = 'SwingSet';
  group.add(root);
  group.position.set(SWING_AT.x, 0, SWING_AT.z);
  group.rotation.y = SWING_AT.rot;
  group.scale.setScalar(SWING_AT.scale);
  root.traverse((m) => {
    if (!m.isMesh) return;
    m.castShadow = true; m.receiveShadow = true;
    for (const mat of [].concat(m.material)) {
      if (mat.map) mat.map.anisotropy = aniso;
      mat.envMap = env; mat.envMapIntensity = mat.metalness > 0.5 ? 1.15 : 0.5;
      mat.emissiveIntensity = 0;
    }
  });
  o.scene.add(group);
  group.updateMatrixWorld(true);

  // the swinging part, measured once at rest in the group's own frame (model metres): the pivot, and the grip and the
  // bell's tap point as offsets from it; then which way a turn of the pivot swings it toward the front (+Z)
  const restQ = pivot.quaternion.clone();
  const inGroup = (node) => group.worldToLocal(node.getWorldPosition(new THREE.Vector3()));
  const P = inGroup(pivot), dGrip = inGroup(gripNode).sub(P), dPeck = peckNode ? inGroup(peckNode).sub(P) : dGrip.clone().add(new THREE.Vector3(0, 0.1, 0.03));
  const ax = new THREE.Vector3(1, 0, 0), q = new THREE.Quaternion();
  pivot.quaternion.copy(restQ).multiply(q.setFromAxisAngle(ax, 0.3));
  group.updateMatrixWorld(true);
  const swungZ = inGroup(gripNode).z - (P.z + dGrip.z);
  pivot.quaternion.copy(restQ);
  group.updateMatrixWorld(true);
  const sign = swungZ > 0 ? 1 : -1;                          // rotation.x = sign * angle swings it toward the front
  // (in the group's frame the pivot's X is the group's X when the pivot is not turned at rest: swing.json says so)
  const clapRest = clapper ? clapper.quaternion.clone() : null;

  // a soft patch of shade on the ground under it
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 8, 32, 32, 31);
  gr.addColorStop(0, 'rgba(40,30,20,0.36)'); gr.addColorStop(1, 'rgba(40,30,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
  shade.rotation.x = -Math.PI / 2; shade.rotation.z = SWING_AT.rot;
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  shade.scale.set(size.x * 1.35, size.z * 2.2, 1);
  shade.position.set(SWING_AT.x, 0.03, SWING_AT.z);
  shade.renderOrder = 1;
  o.scene.add(shade);

  let pushes = [], pecks = [], lastT = null;
  const v = new THREE.Vector3(), rq = new THREE.Quaternion(), box = new THREE.Box3(), hit = new THREE.Vector3();
  const S = SWING_AT.scale, cr = Math.cos(SWING_AT.rot), sr = Math.sin(SWING_AT.rot);
  /** the group's own frame (model metres) to the world */
  const toWorld = (p, out) => out.set(SWING_AT.x + (cr * p.x + sr * p.z) * S, p.y * S, SWING_AT.z + (-sr * p.x + cr * p.z) * S);
  /** an offset from the pivot, swung by rx about X, in the world */
  function swungPoint(d, rx, out) {
    const cy = Math.cos(rx), sy = Math.sin(rx);
    v.set(P.x + d.x, P.y + d.y * cy - d.z * sy, P.z + d.y * sy + d.z * cy);
    return toWorld(v, out);
  }
  const rotAt = (t) => sign * swingState(pushes, t).angle;
  const prune = (t) => { if (pushes.length > 24) pushes = pushes.filter((p) => p.t > t - SWING.fade * 7); if (pecks.length > 12) pecks = pecks.filter((h) => h > t - 3); };

  return {
    group,
    get sign() { return sign; },
    /** where the parrot's origin goes on the swing at t, and how far the ring is turned (its pitch, about the stand's X) */
    gripPose(t) {
      const rx = rotAt(t), w = swungPoint(dGrip, rx, new THREE.Vector3());
      return { pos: [w.x, w.y, w.z], pitch: rx };
    },
    /** the bell's tap point in the world at t */
    bellAt(t, out = new THREE.Vector3()) { return swungPoint(dPeck, rotAt(t), out); },
    /** the swing's angle at t (rad, + = toward its front) */
    angleAt: (t) => swingState(pushes, t).angle,
    /** a parrot rides it (swinglogic planRide): its pushes and its pecks */
    ride(r) { prune(r.at); pushes.push(...r.pushes); pecks.push(...r.pecks); },
    /** you give it a push at t: it swings on the way it was going (or forward, from still) */
    push(t, a = SWING.tap) {
      prune(t);
      const s = swingState(pushes, t);
      pushes.push({ t, a: Math.abs(s.vel) > 0.05 ? Math.sign(s.vel) * a : a });
    },
    /** is it still swinging (more than a hair) at t? */
    busy: (t) => Math.abs(swingState(pushes, t).angle) > 0.02 || Math.abs(swingState(pushes, t).vel) > 0.05,
    reset() { pushes = []; pecks = []; lastT = null; pivot.quaternion.copy(restQ); if (clapper) clapper.quaternion.copy(clapRest); },
    /** what the lens keeps sharp */
    subjects: (t) => { const w = swungPoint(dGrip, rotAt(t), new THREE.Vector3()); return [[w.x, w.y + 1, w.z]]; },
    /** does this ray hit it (its box, a little generous) */
    pick(r) {
      box.setFromObject(root);
      return !!r.intersectBox(box.expandByScalar(0.8), hit);
    },
    /** every frame: draws it at t; returns the bell's rings since the last call ({type:'bell', t, kind, size, x, y, z}) */
    update(t) {
      const rx = rotAt(t);
      pivot.quaternion.copy(restQ).multiply(rq.setFromAxisAngle(ax, rx));
      if (clapper) clapper.quaternion.copy(clapRest).multiply(rq.setFromAxisAngle(ax, sign * clapperAngle(pushes, pecks, t)));
      const out = [];
      if (lastT != null && t > lastT && t - lastT < 0.5) {
        for (const e of bellRings(pushes, pecks, lastT, t)) {
          const b = swungPoint(dPeck, rotAt(e.t), new THREE.Vector3());
          out.push({ type: 'bell', t: e.t, kind: e.kind, size: e.size, x: b.x, y: b.y, z: b.z });
        }
      }
      lastT = t;
      return out;
    },
  };
}
