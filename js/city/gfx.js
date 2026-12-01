// Renderer, camera, lights, fog, instanced city, blob shadows, cash pickups, view culling.
import * as THREE from '../lib/three.bundle.js';
import { CHUNK, WORLD, settings } from './config.js';
import { MODELS } from './assets.js';

export const scene = new THREE.Scene();
export const SKY = new THREE.Color(0xa7c8e0);
scene.background = SKY;
export const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 600);
export let renderer;

const SHADOW_LAYER = 1;   // objects that only cast shadows (never drawn on screen)
export const sun = new THREE.DirectionalLight(0xfff1dc, 2.2);

export function initRenderer(canvas) {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  scene.add(new THREE.HemisphereLight(0xeef4ff, 0x6b7a5a, 1.75));
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 160 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  sun.shadow.camera.layers.enable(SHADOW_LAYER);
  scene.add(sun, sun.target);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(WORLD * CHUNK * 1.6, WORLD * CHUNK * 1.6),
    new THREE.MeshStandardMaterial({ color: 0x7d8a6a, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(WORLD * CHUNK / 2, -0.03, WORLD * CHUNK / 2);
  ground.receiveShadow = true;
  scene.add(ground);

  window.addEventListener('resize', resize);
  applyQuality();
}

export function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 3) * settings.q.res;
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}

export function applyQuality() {
  const q = settings.q;
  renderer.shadowMap.enabled = q.shadows;
  sun.castShadow = q.shadows;
  scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  const reach = (q.radius + 0.4) * CHUNK;
  scene.fog = new THREE.Fog(SKY, reach * 0.55, reach);
  camera.far = reach + 60;
  resize();
}

// ---------------------------------------------------------------- view culling
const frustum = new THREE.Frustum();
const _m = new THREE.Matrix4(), _s = new THREE.Sphere(), _v = new THREE.Vector3(), _b = new THREE.Box3();
export function updateFrustum() {
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
}
export const inView = (x, z, r = 2, y = 1) => frustum.intersectsSphere(_s.set(_v.set(x, y, z), r));
export function chunkInView(ch) {
  _b.min.set(ch.cx * CHUNK, 0, ch.cz * CHUNK);
  _b.max.set(ch.cx * CHUNK + CHUNK, 26, ch.cz * CHUNK + CHUNK);
  return frustum.intersectsBox(_b);
}

// ---------------------------------------------------------------- instanced static city
class InstancedSet {
  constructor({ shadowOnly = false } = {}) { this.pools = new Map(); this.shadowOnly = shadowOnly; }

  set(list) {
    const byKey = new Map();
    for (const ch of list) for (const s of ch.statics) {
      if (this.shadowOnly && (s.key.includes('road-') || s.key.includes('tile-low'))) continue;
      if (!byKey.has(s.key)) byKey.set(s.key, []);
      byKey.get(s.key).push(s.m);
    }
    const tmp = new THREE.Matrix4();
    for (const [key, mats] of byKey) {
      let pool = this.pools.get(key);
      const model = MODELS[key];
      if (!pool || pool[0].instanceMatrix.count < mats.length) {
        if (pool) for (const im of pool) { scene.remove(im); im.dispose(); }
        const cap = Math.max(16, Math.ceil(mats.length * 1.5));
        pool = model.parts.map((p) => {
          const im = new THREE.InstancedMesh(p.geometry, p.material, cap);
          im.frustumCulled = false;
          if (this.shadowOnly) { im.castShadow = true; im.receiveShadow = false; im.layers.set(SHADOW_LAYER); }
          else { im.castShadow = false; im.receiveShadow = true; }
          scene.add(im);
          return im;
        });
        this.pools.set(key, pool);
      }
      model.parts.forEach((p, i) => {
        const im = pool[i];
        mats.forEach((m, j) => im.setMatrixAt(j, tmp.multiplyMatrices(m, p.matrix)));
        im.count = mats.length;
        im.instanceMatrix.needsUpdate = true;
      });
    }
    for (const [key, pool] of this.pools) if (!byKey.has(key)) for (const im of pool) im.count = 0;
  }
}
export const cityLayer = new InstancedSet();
export const shadowLayer = new InstancedSet({ shadowOnly: true });

// ---------------------------------------------------------------- blob shadows (one draw call)
const blobTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(0,0,0,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }), 3000);
blobs.frustumCulled = false;
blobs.renderOrder = 1;
blobs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
scene.add(blobs);
let blobN = 0;
const _bm = new THREE.Matrix4(), _bq = new THREE.Quaternion(), _bv = new THREE.Vector3(), _bs = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
export function blob(x, z, w, d, rot = 0) {
  if (blobN >= 3000) return;
  _bm.compose(_bv.set(x, 0.04, z), _bq.setFromAxisAngle(UP, rot), _bs.set(w, 1, d));
  blobs.setMatrixAt(blobN++, _bm);
}
export function beginBlobs() { blobN = 0; }
export function endBlobs() { blobs.count = blobN; blobs.instanceMatrix.needsUpdate = true; }

// ---------------------------------------------------------------- cash pickups (spinning green bills)
const cashGeo = new THREE.BoxGeometry(0.7, 0.08, 0.4);
const cashMat = new THREE.MeshStandardMaterial({ color: 0x3fd16b, emissive: 0x1a7a3a, emissiveIntensity: 0.8, roughness: 0.6 });
const cash = new THREE.InstancedMesh(cashGeo, cashMat, 400);
cash.frustumCulled = false;
cash.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
scene.add(cash);
const _ce = new THREE.Euler();
export function drawCash(list, t) {
  let n = 0;
  for (const pk of list) {
    if (n >= 400) break;
    _ce.set(0.4, t * 2.5 + pk.x, 0);
    _bm.compose(_bv.set(pk.x, 0.9 + Math.sin(t * 3 + pk.z) * 0.15, pk.z), _bq.setFromEuler(_ce), _bs.set(1, 1, 1));
    cash.setMatrixAt(n++, _bm);
    blob(pk.x, pk.z, 0.8, 0.8);
  }
  cash.count = n;
  cash.instanceMatrix.needsUpdate = true;
}

// Keep the shadow area centred on the player
export function placeSun(x, z) {
  sun.position.set(x - 30, 60, z + 22);
  sun.target.position.set(x, 0, z);
  sun.target.updateMatrixWorld();
}

// ---------------------------------------------------------------- traffic light lamps (3 draw calls)
const lampGeo = new THREE.SphereGeometry(0.2, 10, 8);
const lampColors = { red: 0xff3030, amber: 0xffb020, green: 0x30ff70 };
const lamps = {};
for (const [k, col] of Object.entries(lampColors)) {
  lamps[k] = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ color: col }), 400);
  lamps[k].frustumCulled = false;
  lamps[k].instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(lamps[k]);
}
export function drawSignals(chunks, stateFn) {
  const n = { red: 0, amber: 0, green: 0 };
  for (const ch of chunks) for (const L of ch.lights ?? []) {
    const st = stateFn(L);
    if (n[st] >= 400) continue;
    // lamp sits on the signal head, nudged toward the crossing
    const ix = L.ix * CHUNK + 4, iz = L.iz * CHUNK + 4;
    const dx = ix - L.x, dz = iz - L.z, d = Math.hypot(dx, dz) || 1;
    _bm.compose(_bv.set(L.x + dx / d * 0.35, 3.35, L.z + dz / d * 0.35), _bq.identity(), _bs.set(1, 1, 1));
    lamps[st].setMatrixAt(n[st]++, _bm);
  }
  for (const k of Object.keys(lamps)) { lamps[k].count = n[k]; lamps[k].instanceMatrix.needsUpdate = true; }
}
