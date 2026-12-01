// Day 12 (idea by @Darkbacon155: "Add grass to the baseplate and add texture to it"): the lawn, drawn.
//
//   - The plate's top becomes a lawn: a texture set baked in Blender from real blade geometry (art/day12), laid twice
//     at different scales and turns and blended by noise so it never shows a repeat, with soft clouds of deeper and
//     drier green and faint mower stripes. The slab's sides become the cut edge of a turf: roots and dark soil.
//   - Close to the camera, thousands of Blender-made tufts (models/lawn.glb: three clumps, clover, and daisies,
//     buttercups and clover flowers) stand on it. Each kind is one instanced mesh; the shader places every tuft
//     (a field of them travels with the camera, each tuft staying put on the ground), thins them out with distance,
//     keeps them out of the buildings, sways them in rolling gusts of wind and pushes them aside round you, the cats
//     and their toys. All of it is a pure function of the time and the bodies' places, so recordings are exact.
//   - The lawn can roll out over the old tiles from a point (the Short's first shot, and once on a first visit).
//
// grasslogic.js holds the numbers and the same rules in plain JS (tested); the GLSL here must match it.
import * as THREE from '../vendor/three/three.module.js';
import { GLTFLoader } from '../vendor/three/addons/loaders/GLTFLoader.js';
import { TILE_GLSL, PALETTE } from './world.js';
import { LAWN, KEEP_OUT, FIELD, TUFTS, FLOWERS, fieldSeeds, fieldCount, fieldCentre, WIND, PUSHERS, GROW, growRadius } from './grasslogic.js';

const NB = KEEP_OUT.boxes.length, NC = KEEP_OUT.circles.length, NP = PUSHERS.max;

// ---------------------------------------------------------------- GLSL shared by the ground and the tufts
const LAWN_GLSL = /* glsl */`
uniform vec4 uBoxA[${NB}]; uniform vec4 uBoxB[${NB}]; uniform vec4 uCirc[${NC}];
uniform vec4 uGrow;                       // x, z, radius, front width (radius > 1e4: grown everywhere)
uniform float uTime;
float lawnCover(vec2 p) {
  float k = smoothstep(0.0, 1.5, ${(LAWN.plateHalf - LAWN.edge).toFixed(2)} - max(abs(p.x), abs(p.y)));
  for (int i = 0; i < ${NB}; i++) {
    vec4 a = uBoxA[i], b = uBoxB[i];
    vec2 d = p - a.xy;
    vec2 l = vec2(b.x * d.x - b.y * d.y, b.y * d.x + b.x * d.y);
    vec2 o = abs(l) - a.zw;
    float outside = length(max(o, 0.0)) + min(max(o.x, o.y), 0.0);
    k = min(k, smoothstep(0.0, b.z, outside));
  }
  for (int i = 0; i < ${NC}; i++) k = min(k, smoothstep(0.0, uCirc[i].w, length(p - uCirc[i].xy) - uCirc[i].z));
  return k;
}
float lawnGrown(vec2 p, float ragged) {
  if (uGrow.z > 1e4) return 1.0;
  return clamp((uGrow.z + ragged - length(p - uGrow.xy)) / uGrow.w, 0.0, 1.0);
}
const vec2 WIND_DIR = vec2(${WIND.dir[0]}, ${WIND.dir[1]});
float windAt(vec2 p, float t) {
  float along = dot(p, WIND_DIR);
  float across = -p.x * WIND_DIR.y + p.y * WIND_DIR.x;
  float swell = 0.5 + 0.5 * sin((along - t * ${WIND.speed.toFixed(3)}) * ${WIND.wave.toFixed(4)} + sin(across * 0.031) * 1.6);
  float gust = 0.5 + 0.5 * sin((along - t * ${(WIND.speed * 1.35).toFixed(3)}) * ${(WIND.wave * 0.38).toFixed(5)} + across * 0.012 + 1.3);
  return ${WIND.sway.toFixed(3)} * (0.4 + 0.6 * swell) + ${WIND.gust.toFixed(3)} * swell * gust * gust;
}`;

/** the shared uniforms: keep-out zones, the roll-out, the clock */
function makeShared() {
  const boxA = [], boxB = [], circ = [];
  for (const b of KEEP_OUT.boxes) {
    boxA.push(new THREE.Vector4(b.x, b.z, b.hx, b.hz));
    boxB.push(new THREE.Vector4(Math.cos(b.rot), Math.sin(b.rot), b.soft, 0));
  }
  for (const c of KEEP_OUT.circles) circ.push(new THREE.Vector4(c.x, c.z, c.r, c.soft));
  return {
    uBoxA: { value: boxA }, uBoxB: { value: boxB }, uCirc: { value: circ },
    uGrow: { value: new THREE.Vector4(0, 0, 1e5, GROW.front) },
    uTime: { value: 0 },
    uPush: { value: Array.from({ length: NP }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uEye: { value: new THREE.Vector3() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  };
}

// ---------------------------------------------------------------- the ground: tiles → lawn, sides → turf
function lawnGround(mat, tex, shared) {
  mat.map = null;
  mat.color.copy(PALETTE.plate);
  mat.roughness = 0.36;
  mat.metalness = 0;
  mat.envMapIntensity = 0.85;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, {
      uSeam: { value: PALETTE.seam },
      uLawnC: { value: tex.lawnC }, uLawnN: { value: tex.lawnN }, uLawnR: { value: tex.lawnR }, uLawnAO: { value: tex.lawnAO },
      uTurfC: { value: tex.turfC }, uTurfN: { value: tex.turfN }, uTurfR: { value: tex.turfR },
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNor; varying vec3 vLPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNor = normalize(mat3(modelMatrix) * objectNormal); vLPos = transformed;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
${TILE_GLSL.common}
${LAWN_GLSL}
varying vec3 vLPos;
uniform sampler2D uLawnC, uLawnN, uLawnR, uLawnAO, uTurfC, uTurfN, uTurfR;
float gGrown; float gRough; vec3 gN; float gTop;
const float LT = ${LAWN.tile.toFixed(1)};
const mat2 ROT2 = mat2(0.7986, 0.6018, -0.6018, 0.7986);   // the second layer is turned 37 degrees`)
      .replace('#include <color_fragment>', `#include <color_fragment>
gGrown = uGrow.z > 1e4 ? 1.0 : smoothstep(0.0, 1.0, lawnGrown(vLPos.xz, (tNoise(vLPos.xz * 0.32) - 0.5) * 4.0 + (tNoise(vLPos.xz * 1.7) - 0.5) * 1.2));
tSeam = 0.0; tBevel = vec2(0.0); tGrain = 0.5; tTop = step(0.9, vWNor.y);
if (gGrown < 0.999) ${TILE_GLSL.color}                  // (the old tiles: only where the lawn has not rolled out yet)
{
  vec3 tileCol = diffuseColor.rgb;
  vec2 p = vLPos.xz;
  gTop = step(0.9, vWNor.y);
  vec3 lawn;
  if (gTop > 0.5) {
    // two layers of the lawn texture, at different sizes and turns, blended by a slow noise: no repeat shows
    vec2 uv1 = p / LT, uv2 = ROT2 * (p / (LT * 1.31)) + vec2(0.37, 0.61);
    float m = smoothstep(0.32, 0.68, tNoise(p * 0.055 + 3.1));
    vec3 c1 = texture2D(uLawnC, uv1).rgb, c2 = texture2D(uLawnC, uv2).rgb;
    float ao = mix(texture2D(uLawnAO, uv1).r, texture2D(uLawnAO, uv2).r, m);
    lawn = mix(c1, c2, m) * mix(1.0, ao, 0.75);
    lawn = mix(lawn, vec3(dot(lawn, vec3(0.3, 0.59, 0.11))) * vec3(1.04, 1.0, 0.82), 0.12);   // (the same touch of olive)
    // soft clouds of deeper and drier green across the lawn, and faint stripes where the mower went up and back
    float patchy = tNoise(p * 0.043) * 0.65 + tNoise(p * 0.13 + 5.0) * 0.35;
    float dry = smoothstep(0.6, 0.86, tNoise(p * 0.019 + 7.3));
    lawn *= mix(0.86, 1.1, patchy);
    lawn = mix(lawn, lawn * vec3(1.16, 1.06, 0.7), dry * 0.4);
    float stripe = smoothstep(-0.25, 0.25, sin(p.x * 3.14159 / 5.0 + tNoise(p * 0.05) * 0.8));
    lawn *= mix(0.965, 1.04, stripe);
    gRough = mix(texture2D(uLawnR, uv1).r, texture2D(uLawnR, uv2).r, m);
    vec3 n1 = texture2D(uLawnN, uv1).xyz * 2.0 - 1.0, n2 = texture2D(uLawnN, uv2).xyz * 2.0 - 1.0;
    n2.xy = n2.xy * ROT2;                                   // (turned back into the plate's own directions)
    vec3 n = normalize(mix(n1, n2, m));
    gN = normalize(vec3(n.x * 0.85, n.z, n.y * 0.85));
  } else {
    // the slab's side: the cut edge of the turf (u along the edge, v from the bottom (0) to the top (1))
    float u = (abs(vWNor.x) > 0.5 ? vLPos.z : vLPos.x) / LT;
    vec2 uv = vec2(u, clamp(vLPos.y + 1.0, 0.0, 1.0));
    lawn = texture2D(uTurfC, uv).rgb;
    gRough = texture2D(uTurfR, uv).r;
    vec3 n = texture2D(uTurfN, uv).xyz * 2.0 - 1.0;
    vec3 T = abs(vWNor.x) > 0.5 ? vec3(0.0, 0.0, -sign(vWNor.x)) : vec3(sign(vWNor.z), 0.0, 0.0);
    gN = normalize(T * n.x + vec3(0.0, 1.0, 0.0) * n.y + vWNor * n.z);
  }
  diffuseColor.rgb = mix(tileCol, lawn, gGrown);
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
${TILE_GLSL.rough}
roughnessFactor = mix(roughnessFactor, gRough, gGrown);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
${TILE_GLSL.normal}
if (gGrown > 0.0) normal = normalize(mix(normal, normalize((viewMatrix * vec4(gN, 0.0)).xyz), gGrown));`);
  };
  mat.customProgramCacheKey = () => 'glikdev-lawn';
  mat.needsUpdate = true;
}

// ---------------------------------------------------------------- the tufts
/**
 * One kind of tuft in one field, as a material. field: {span, full, fade, from?, far?}; size: the kind's own size
 * range; the field's centre and the camera are per-field / shared uniforms.
 */
function tuftMaterial(src, shared, field, opts) {
  const mat = new THREE.MeshStandardMaterial({
    map: src.map || null, color: src.color ? src.color.clone() : new THREE.Color(1, 1, 1),
    roughness: src.roughness ?? 0.8, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.7,
  });
  if (mat.map) mat.map.anisotropy = opts.aniso;
  const own = { uSpan: { value: field.span }, uCentre: { value: new THREE.Vector2() },
    uDen: { value: new THREE.Vector4(field.full, field.fade, field.from ?? 0, field.far ? 1 : 0) },
    uSize: { value: new THREE.Vector2(LAWN.scale * opts.size[0], LAWN.scale * opts.size[1]) },
    uFlower: { value: opts.flower ? 1 : 0 } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, own);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
${LAWN_GLSL}
attribute vec4 aSeed; attribute vec3 aData;
uniform float uSpan; uniform vec2 uCentre; uniform vec4 uDen; uniform vec2 uSize; uniform float uFlower;
uniform vec4 uPush[${NP}]; uniform vec3 uEye;
varying vec3 vData; varying float vShade;
vec2 gPos; float gAng; float gSize; vec2 gLean; float gWind;
float easeBack(float k) { k = clamp(k, 0.0, 1.0) - 1.0; return 1.0 + 3.1 * k * k * k + 2.1 * k * k; }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
{
  // where this tuft stands: its spot in the field's square, in the copy of the square nearest the field's centre
  gPos = mod(aSeed.xy * uSpan - uCentre + uSpan * 0.5, uSpan) - uSpan * 0.5 + uCentre;
  float d = distance(vec3(gPos.x, 0.0, gPos.y), uEye);
  float den = uDen.w < 0.5 ? 1.0 - smoothstep(uDen.x, uDen.y, d)
                           : smoothstep(uDen.z, uDen.x, d) * (1.0 - smoothstep(uDen.x, uDen.y, d));
  gSize = 0.0; gWind = 0.0; gLean = vec2(0.0);
  gAng = aSeed.z * 6.28318;
  // (most tufts in the square are too far away to show: they stop here, before the costly parts)
  if (den > aSeed.w) {
    den *= lawnCover(gPos);
    float show = smoothstep(aSeed.w, aSeed.w + 0.07, den);
    // rolling out: tufts sprout up a little behind the front, with a small overshoot
    float sprout = uGrow.z > 1e4 ? 1.0 : easeBack(clamp((lawnGrown(gPos, 0.0) - 0.25) / 0.75, 0.0, 1.0));
    gSize = mix(uSize.x, uSize.y, fract(aSeed.z * 7.13 + aSeed.w * 3.7)) * show * sprout;
    if (gSize > 1e-4) {
      // the wind's lean, and the bodies walking through it (each pushes the blades away from its middle)
      gWind = windAt(gPos, uTime);
      gLean = WIND_DIR * gWind;
      vec2 push = vec2(0.0);
      for (int i = 0; i < ${NP}; i++) {
        vec4 q = uPush[i];
        if (q.z <= 0.0) continue;
        vec2 dd = gPos - q.xy;
        float dl = length(dd);
        float k = 1.0 - smoothstep(q.z * 0.35, q.z, dl);
        push += (dl > 1e-3 ? dd / dl : vec2(0.0, 1.0)) * k * q.w;
      }
      gLean += push * 1.9;
    }
  }
  float c = cos(gAng), s = sin(gAng);
  objectNormal = vec3(c * objectNormal.x + s * objectNormal.z, objectNormal.y, -s * objectNormal.x + c * objectNormal.z);
  objectNormal = normalize(objectNormal + vec3(gLean.x, 0.0, gLean.y) * 0.35 * aData.x);
}`)
      .replace('#include <begin_vertex>', `
vec3 transformed;
vData = aData;
if (gSize < 1e-4) {
  transformed = vec3(gPos.x, -30.0, gPos.y);             // not shown: every corner in one spot, below the plate
  vShade = 1.0;
} else {
  float c = cos(gAng), s = sin(gAng);
  vec3 q = position * gSize;
  q = vec3(c * q.x + s * q.z, q.y, -s * q.x + c * q.z);
  // a flutter of its own for each blade, on top of the wind's lean
  float ph = aData.y * 37.0 + gPos.x * 0.43 + gPos.y * 0.37;
  vec2 lean = gLean + vec2(sin(uTime * 3.3 + ph), cos(uTime * 2.6 + ph * 1.3)) * ${WIND.flutter.toFixed(3)} * (0.5 + gWind * 2.0);
  float w = aData.x * aData.x;
  float flat2 = dot(lean, lean) * w * w;
  q.xz += lean * w * q.y * 1.15;
  q.y *= inversesqrt(1.0 + flat2 * 1.2);                 // (a pushed-over blade gets lower: it keeps its length)
  transformed = vec3(gPos.x + q.x, q.y, gPos.y + q.z);
  vShade = 1.0;
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vData; varying float vShade;
uniform float uFlower; uniform vec3 uSunDir;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  // each blade its own green (G: a random number per blade), darker down at the root where the light does not reach
  vec3 tint = mix(vec3(0.84, 0.97, 0.8), vec3(1.1, 1.05, 0.84), vData.y);
  diffuseColor.rgb *= mix(tint, vec3(1.0), vData.z);
  // (a touch toward olive: a sunlit lawn, never a lime one)
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))) * vec3(1.04, 1.0, 0.82), 0.14 * (1.0 - vData.z));
  diffuseColor.rgb *= mix(mix(0.42, 1.0, smoothstep(0.0, 0.75, vData.x)), 1.0, vData.z * 0.7);
}`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
normal = normalize(vNormal);                             // both sides of a blade are lit the same way (no dark backs)`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  // the sun shining through the thin blades when it is behind them: a soft warm glow at the tips (never a neon one)
  vec3 V = normalize(vViewPosition);
  float back = pow(max(dot(-V, normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz)), 0.0), 3.0);
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.92, 0.7) * back * 0.32 * vData.x * (1.0 - vData.z * 0.5);
}`);
  };
  mat.customProgramCacheKey = () => `glikdev-tuft-${field.far ? 'far' : 'near'}`;
  return { mat, own };
}

/** a kind of tuft as an instanced geometry: its mesh from lawn.glb, plus the field's seeds */
function tuftGeometry(src, seeds) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = src.index;
  g.setAttribute('position', src.attributes.position);
  g.setAttribute('normal', src.attributes.normal);
  if (src.attributes.uv) g.setAttribute('uv', src.attributes.uv);
  // COLOR_0 is data (lawn.json): R = how far along the blade (0 root .. 1 tip), G = the blade's own random number,
  // B = 1 on a petal or a flower head
  const col = src.attributes.color;
  const n = src.attributes.position.count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    if (col) { data[i * 3] = col.getX(i); data[i * 3 + 1] = col.getY(i); data[i * 3 + 2] = col.getZ(i); }
    else {                                                 // (no colours: from the height alone)
      data[i * 3] = Math.min(1, src.attributes.position.getY(i) / 0.05); data[i * 3 + 1] = (i * 0.618) % 1; data[i * 3 + 2] = 0;
    }
  }
  g.setAttribute('aData', new THREE.BufferAttribute(data, 3));
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  g.instanceCount = seeds.length / 4;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return g;
}

function loadTexture(loader, url, srgb, aniso, repeat = true) {
  return loader.loadAsync(url).then((t) => {
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    else { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; }
    t.anisotropy = aniso;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  });
}

/**
 * @param {{world:object, renderer:THREE.WebGLRenderer, url:Function, phone:boolean}} o
 *   url(path): the stamped url of a file in the game folder
 */
export async function createLawn({ world, renderer, url, phone = false }) {
  const aniso = Math.min(phone ? 4 : 8, renderer.capabilities.getMaxAnisotropy());
  const k = phone ? '_1k' : '';
  const tl = new THREE.TextureLoader();
  const [info, gltf, lawnC, lawnN, lawnR, lawnAO, turfC, turfN, turfR] = await Promise.all([
    fetch(url('models/lawn.json')).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    new GLTFLoader().loadAsync(url('models/lawn.glb')),
    loadTexture(tl, url(`models/lawn/T_Lawn_BaseColor${k}.jpg`), true, aniso),
    loadTexture(tl, url(`models/lawn/T_Lawn_Normal${k}.png`), false, aniso),
    loadTexture(tl, url(`models/lawn/T_Lawn_Roughness${k}.png`), false, aniso),
    loadTexture(tl, url(`models/lawn/T_Lawn_AO${k}.png`), false, aniso),
    loadTexture(tl, url('models/lawn/T_Turf_BaseColor.jpg'), true, aniso, false),
    loadTexture(tl, url('models/lawn/T_Turf_Normal.png'), false, aniso, false),
    loadTexture(tl, url('models/lawn/T_Turf_Roughness.png'), false, aniso, false),
  ]);
  const shared = makeShared();
  shared.uSunDir.value.copy(world.sunDir);

  // the ground
  world.model.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) lawnGround(m, { lawnC, lawnN, lawnR, lawnAO, turfC, turfN, turfR }, shared);
  });
  // the sky light's floor and the bounce from below are green now
  const mean = info?.palette?.lawn?.linear;
  const ground = mean ? new THREE.Color(mean[0], mean[1], mean[2]) : new THREE.Color('#5c7a3a').convertSRGBToLinear();
  world.setGroundTone(ground.clone().lerp(PALETTE.plate, 0.35), new THREE.Color('#f2ecd0'));

  // the tufts: near (full detail), far (the lighter copies), and the flowers
  const meshes = {};
  gltf.scene.traverse((o) => { if (o.isMesh) meshes[o.name] = o; });
  const fields = phone ? FIELD.phone : FIELD.pc;
  const group = new THREE.Group();
  group.name = 'Lawn';
  const parts = [];
  const add = (kinds, field, salt, lod, flower) => {
    const seeds = fieldSeeds(fieldCount(field), kinds, salt);
    for (const kd of kinds) {
      const src = meshes[lod ? `${kd.name}_LOD1` : kd.name] || meshes[kd.name];
      if (!src || !seeds[kd.name].length) continue;
      const sc = field.scale ?? 1;
      const { mat, own } = tuftMaterial(src.material, shared, field, { aniso, size: [0.82 * sc, 1.2 * sc], flower });
      const mesh = new THREE.Mesh(tuftGeometry(src.geometry, seeds[kd.name]), mat);
      mesh.name = `Lawn${field.far ? 'Far' : 'Near'}${kd.name}`;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.renderOrder = -1;
      group.add(mesh);
      parts.push({ mesh, own, field, full: mesh.geometry.instanceCount });
    }
  };
  add(TUFTS, { ...fields.near }, 0, false, false);
  add(TUFTS, { ...fields.far, far: true }, 10, true, false);
  add(FLOWERS, { ...fields.bloom }, 20, false, true);
  world.model.add(group);                                  // (the blast throws the plate, and the lawn on it, about)

  const eye = new THREE.Vector3(), fwd = new THREE.Vector3(), inv = new THREE.Matrix4();
  let growAt = null, growFrom = [0, 0];
  let detail = 1;
  return {
    group,
    /** the bodies that part the grass: [{x, z, r, k?}] (world metres; k: how hard, 1 by default) */
    update(t, camera, bodies = []) {
      shared.uTime.value = t;
      // the camera in the plate's own frame (the plate itself moves only while the world is blown up)
      world.model.updateMatrixWorld();
      inv.copy(world.model.matrixWorld).invert();
      eye.copy(camera.position).applyMatrix4(inv);
      shared.uEye.value.copy(eye);
      camera.getWorldDirection(fwd);
      for (const p of parts) {
        const c = fieldCentre([eye.x, eye.y, eye.z], [fwd.x, fwd.z], p.field);
        p.own.uCentre.value.set(c[0], c[1]);
      }
      const pu = shared.uPush.value;
      for (let i = 0; i < NP; i++) {
        const b = bodies[i];
        if (b) pu[i].set(b.x, b.z, b.r, b.k ?? 1); else pu[i].set(0, 0, 0, 0);
      }
      if (growAt != null) {
        const a = t - growAt;
        const r = growRadius(a);
        shared.uGrow.value.set(growFrom[0], growFrom[1], r > 400 ? 1e5 : r, GROW.front);
        if (r > 400) growAt = null;
      }
    },
    /** roll the lawn out over the tiles from (x, z), starting at time t (the clock update() gets) */
    rollOut(t, x, z) { growAt = t; growFrom = [x, z]; shared.uGrow.value.set(x, z, 0, GROW.front); },
    /** the old tiles for now (a roll-out is coming): no lawn yet anywhere */
    hold(x, z) { growAt = null; growFrom = [x, z]; shared.uGrow.value.set(x, z, 0, GROW.front); },
    /** still rolling out? */
    rolling() { return shared.uGrow.value.z < 1e4; },
    /** fewer tufts for a slow device: 1 = all of them, 0.5 = half (every kind evenly: the seeds are random) */
    setDetail(f) {
      detail = Math.max(0.2, Math.min(1, f));
      for (const p of parts) p.mesh.geometry.instanceCount = Math.round(p.full * detail);
    },
    get detail() { return detail; },
    /** how many tufts are drawn, and their triangles (for the checks) */
    stats() {
      let n = 0, tris = 0;
      for (const p of parts) { const g = p.mesh.geometry; n += g.instanceCount; tris += g.instanceCount * (g.index ? g.index.count / 3 : g.attributes.position.count / 3); }
      return { tufts: n, tris, meshes: parts.length };
    },
  };
}
