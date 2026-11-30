// City stress test: how much living city can this phone draw at 60 fps?
// The world is a grid of blocks (chunks). Only blocks within the "live radius" of the
// player are drawn and simulated; the rest exist as data until you drive near them.
import * as THREE from '../lib/three.bundle.js';
import { GLTFLoader, SkeletonUtils } from '../lib/three.bundle.js';

const $ = (id) => document.getElementById(id);
const TILE = 4;              // metres per road tile (Kenney city kit x4)
const CHUNK = 4 * TILE;      // one block: road row/column + 3x3 lot = 16 m
const WORLD = 40;            // world is WORLD x WORLD blocks (640 m square)

// ---------------------------------------------------------------- settings
const S = {
  radius: 3, cars: 6, peds: 10, cam: 34, res: 100, detail: 32,
  shadow: 1,            // 0 off, 1 near the player, 2 full
  anim: true, inst: true, fog: true, cull: true,
};

// ---------------------------------------------------------------- renderer
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
const SKY = new THREE.Color(0x9fc3dd);
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 60, 120);
const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 600);
scene.add(new THREE.HemisphereLight(0xeef4ff, 0x6b7a5a, 1.7));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 200 });
sun.shadow.bias = -0.0006;
scene.add(sun, sun.target);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(WORLD * CHUNK * 1.5, WORLD * CHUNK * 1.5),
  new THREE.MeshStandardMaterial({ color: 0x7d8a6a, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.position.set(WORLD * CHUNK / 2, -0.02, WORLD * CHUNK / 2);
ground.receiveShadow = true;
scene.add(ground);

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 3) * (S.res / 100);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ---------------------------------------------------------------- models
const loader = new GLTFLoader();
const MODELS = {};   // key -> { scene, parts: [{geometry, material, matrix, wheel}], animations }

const BUILDINGS_DOWNTOWN = ['a', 'b', 'c', 'd', 'f', 'g', 'h', 'skyscraper-a', 'skyscraper-b', 'skyscraper-c', 'skyscraper-d', 'skyscraper-e']
  .map((n) => `commercial/building-${n}`);
const BUILDINGS_SUBURB = ['a', 'c', 'e', 'h', 'i', 'k', 'l', 'o', 'p', 'q', 'r'].map((n) => `suburban/building-type-${n}`);
const PROPS = ['suburban/tree-large', 'suburban/tree-small', 'roads/light-square'];
const ROADS = ['roads/road-straight', 'roads/road-crossroad', 'roads/tile-low'];
const CARS = ['sedan', 'taxi', 'police', 'suv', 'van', 'hatchback-sports', 'truck', 'delivery'].map((n) => `cars/${n}`);
const PEOPLE = ['male-a', 'male-b', 'male-c', 'female-a', 'female-b', 'female-c'].map((n) => `characters/character-${n}`);

async function loadAll() {
  const all = [...BUILDINGS_DOWNTOWN, ...BUILDINGS_SUBURB, ...PROPS, ...ROADS, ...CARS, ...PEOPLE, 'cars/sedan-sports'];
  let done = 0;
  await Promise.all(all.map(async (key) => {
    const gltf = await loader.loadAsync(`assets/city/${key}.glb`);
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const parts = [];
    root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true;
        if (o.material) { o.material.metalness = 0; o.material.roughness = 1; }
        if (!o.isSkinnedMesh) parts.push({ geometry: o.geometry, material: o.material, matrix: o.matrixWorld.clone(), wheel: /wheel/i.test(o.name) });
      }
    });
    const box = new THREE.Box3().setFromObject(root);
    MODELS[key] = { scene: root, parts, animations: gltf.animations, box };
    $('loading').textContent = `Loading city… ${++done}/${all.length}`;
  }));
}

// ---------------------------------------------------------------- city data (generated, deterministic)
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

const chunks = new Map();  // "cx,cz" -> { statics: [{key, m}], group? }
function chunkData(cx, cz) {
  const k = `${cx},${cz}`;
  if (chunks.has(k)) return chunks.get(k);
  const r = rng(cx * 73856093 ^ cz * 19349663);
  const statics = [];
  const ox = cx * CHUNK, oz = cz * CHUNK;
  const place = (key, x, z, rotY = 0, scale = TILE) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), new THREE.Vector3(scale, scale, scale));
    statics.push({ key, m });
  };
  // roads: column at local tile x=0, row at local tile z=0, crossroad at (0,0)
  place('roads/road-crossroad', ox + TILE / 2, oz + TILE / 2);
  for (let i = 1; i < 4; i++) {
    place('roads/road-straight', ox + TILE / 2, oz + i * TILE + TILE / 2, 0);
    place('roads/road-straight', ox + i * TILE + TILE / 2, oz + TILE / 2, Math.PI / 2);
  }
  // lot: pavement + buildings
  const dist = Math.hypot(cx - WORLD / 2, cz - WORLD / 2);
  const downtown = dist < WORLD * 0.22 + r() * 3;
  for (let i = 1; i < 4; i++) for (let j = 1; j < 4; j++) place('roads/tile-low', ox + i * TILE + TILE / 2, oz + j * TILE + TILE / 2);
  if (downtown) {
    for (let i = 1; i < 4; i++) for (let j = 1; j < 4; j++) {
      const key = BUILDINGS_DOWNTOWN[Math.floor(r() * BUILDINGS_DOWNTOWN.length)];
      place(key, ox + i * TILE + TILE / 2, oz + j * TILE + TILE / 2, Math.floor(r() * 4) * Math.PI / 2, TILE * 0.92);
    }
  } else {
    for (const [i, j] of [[1.75, 1.75], [3.25, 1.75], [1.75, 3.25], [3.25, 3.25]]) {
      if (r() < 0.12) { place(PROPS[0], ox + i * TILE, oz + j * TILE, r() * 6, TILE * 1.6); continue; }
      const key = BUILDINGS_SUBURB[Math.floor(r() * BUILDINGS_SUBURB.length)];
      place(key, ox + i * TILE, oz + j * TILE, Math.floor(r() * 4) * Math.PI / 2, TILE * 0.85);
    }
    place(PROPS[Math.floor(r() * 2)], ox + 2.5 * TILE, oz + 2.5 * TILE, r() * 6, TILE * 1.5);
  }
  place('roads/light-square', ox + TILE * 1.1, oz + TILE * 1.1, 0, TILE);
  const data = { cx, cz, statics };
  chunks.set(k, data);
  return data;
}

// ---------------------------------------------------------------- static rendering: instanced or plain meshes
class StaticLayer {
  constructor() { this.pools = new Map(); this.groups = new Map(); }

  clear() {
    for (const p of this.pools.values()) for (const im of p) { scene.remove(im); im.dispose(); }
    this.pools.clear();
    for (const g of this.groups.values()) scene.remove(g);
  }

  // Rebuild instance buffers for the live chunks
  setChunks(list) {
    if (S.inst) {
      for (const g of this.groups.values()) scene.remove(g);
      const byKey = new Map();
      for (const ch of list) for (const s of ch.statics) { if (!byKey.has(s.key)) byKey.set(s.key, []); byKey.get(s.key).push(s.m); }
      const tmp = new THREE.Matrix4();
      for (const [key, mats] of byKey) {
        let pool = this.pools.get(key);
        const model = MODELS[key];
        if (!pool || pool[0].instanceMatrix.count < mats.length) {
          if (pool) for (const im of pool) { scene.remove(im); im.dispose(); }
          const cap = Math.max(16, Math.ceil(mats.length * 1.5));
          pool = model.parts.map((p) => {
            const im = new THREE.InstancedMesh(p.geometry, p.material, cap);
            im.castShadow = !key.startsWith('roads/road') && key !== 'roads/tile-low';
            im.receiveShadow = true;
            im.frustumCulled = false;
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
    } else {
      for (const p of this.pools.values()) for (const im of p) im.count = 0;
      const live = new Set(list.map((c) => `${c.cx},${c.cz}`));
      for (const [k, g] of this.groups) if (!live.has(k)) scene.remove(g);
      for (const ch of list) {
        const k = `${ch.cx},${ch.cz}`;
        let g = this.groups.get(k);
        if (!g) {
          g = new THREE.Group();
          for (const s of ch.statics) {
            const o = MODELS[s.key].scene.clone(true);
            o.applyMatrix4(s.m);
            g.add(o);
          }
          this.groups.set(k, g);
        }
        if (!g.parent) scene.add(g);
      }
    }
  }
}

// ---------------------------------------------------------------- traffic (instanced, moves every frame)
const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]];   // +z, +x, -z, -x
class Traffic {
  constructor() { this.cars = []; this.pools = new Map(); }

  // Keep car count matched to the live area
  sync(live, center) {
    const want = live.length * S.cars;
    const r = Math.random;
    const bounds = this.bounds = liveBounds(live);
    while (this.cars.length > want) this.cars.pop();
    while (this.cars.length < want) {
      const ch = live[Math.floor(r() * live.length)];
      const vertical = r() < 0.5;
      const dir = vertical ? (r() < 0.5 ? 0 : 2) : (r() < 0.5 ? 1 : 3);
      const along = r() * CHUNK;
      const car = { key: CARS[Math.floor(r() * CARS.length)], dir, speed: 7 + r() * 6, wheel: 0 };
      if (vertical) { car.x = ch.cx * CHUNK + TILE / 2; car.z = ch.cz * CHUNK + along; }
      else { car.z = ch.cz * CHUNK + TILE / 2; car.x = ch.cx * CHUNK + along; }
      this.cars.push(car);
    }
  }

  update(dt) {
    const b = this.bounds;
    if (!b) return;
    for (const c of this.cars) moveOnRoads(c, dt, b);
    this.draw();
  }

  draw() {
    const byKey = new Map();
    for (const c of this.cars) {
      if (!inView(c.x, c.z, 3)) continue;
      if (!byKey.has(c.key)) byKey.set(c.key, []);
      byKey.get(c.key).push(c);
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const wheelRot = new THREE.Matrix4(), tmp = new THREE.Matrix4();
    for (const key of CARS) {
      const list = byKey.get(key) ?? [];
      let pool = this.pools.get(key);
      if (!pool || pool[0].instanceMatrix.count < list.length) {
        if (pool) for (const im of pool) { scene.remove(im); im.dispose(); }
        const cap = Math.max(32, list.length * 2);
        pool = MODELS[key].parts.map((p) => {
          const im = new THREE.InstancedMesh(p.geometry, p.material, cap);
          im.castShadow = false; im.frustumCulled = false;   // traffic uses blob shadows
          im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          scene.add(im);
          return im;
        });
        this.pools.set(key, pool);
      }
      list.forEach((c, j) => {
        const lane = laneOffset(c);
        v.set(c.x + lane[0], 0, c.z + lane[1]);
        const rot = Math.atan2(DIRS[c.dir][0], DIRS[c.dir][1]);
        blob(v.x, v.z, 2.2, 4.0, rot);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot);
        m.compose(v, q, one);
        MODELS[key].parts.forEach((p, i) => {
          if (p.wheel) {
            // spin wheels around their own axle
            const pos = new THREE.Vector3().setFromMatrixPosition(p.matrix);
            wheelRot.makeTranslation(pos.x, pos.y, pos.z).multiply(new THREE.Matrix4().makeRotationX(c.wheel)).multiply(new THREE.Matrix4().makeTranslation(-pos.x, -pos.y, -pos.z));
            tmp.multiplyMatrices(m, wheelRot).multiply(p.matrix);
          } else tmp.multiplyMatrices(m, p.matrix);
          pool[i].setMatrixAt(j, tmp);
        });
      });
      for (const im of pool) { im.count = list.length; im.instanceMatrix.needsUpdate = true; }
    }
  }
}

// drive on the right: offset from the road centre line
function laneOffset(c) {
  const [dx, dz] = DIRS[c.dir];
  return [-dz * 1.0, dx * 1.0];
}

// Move along a road; at intersections maybe turn; wrap around inside the live area.
function moveOnRoads(c, dt, b) {
  const [dx, dz] = DIRS[c.dir];
  const step = c.speed * dt;
  const before = dx ? c.x : c.z;
  c.x += dx * step; c.z += dz * step;
  c.wheel += step * 2.2;
  const after = dx ? c.x : c.z;
  // crossed an intersection centre?
  const centre = (p) => Math.floor((p - TILE / 2) / CHUNK);
  if (centre(before) !== centre(after)) {
    const roll = Math.random();
    if (roll < 0.35) {
      const ix = Math.round((c.x - TILE / 2) / CHUNK) * CHUNK + TILE / 2;
      const iz = Math.round((c.z - TILE / 2) / CHUNK) * CHUNK + TILE / 2;
      c.x = ix; c.z = iz;
      c.dir = (c.dir + (roll < 0.17 ? 1 : 3)) % 4;
    }
  }
  // wrap inside the live area so density stays constant
  if (c.x < b.x0) c.x += b.x1 - b.x0; else if (c.x > b.x1) c.x -= b.x1 - b.x0;
  if (c.z < b.z0) c.z += b.z1 - b.z0; else if (c.z > b.z1) c.z -= b.z1 - b.z0;
}

function liveBounds(live) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const ch of live) { x0 = Math.min(x0, ch.cx); x1 = Math.max(x1, ch.cx + 1); z0 = Math.min(z0, ch.cz); z1 = Math.max(z1, ch.cz + 1); }
  return { x0: x0 * CHUNK, x1: x1 * CHUNK, z0: z0 * CHUNK, z1: z1 * CHUNK };
}

// ---------------------------------------------------------------- view culling
const frustum = new THREE.Frustum();
const _pm = new THREE.Matrix4();
const _sphere = new THREE.Sphere();
const _box = new THREE.Box3();
function updateFrustum() {
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(_pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
}
const inView = (x, z, r = 2, y = 1) => !S.cull || frustum.intersectsSphere(_sphere.set(_bv2.set(x, y, z), r));
const _bv2 = new THREE.Vector3();
function chunkInView(ch) {
  if (!S.cull) return true;
  _box.min.set(ch.cx * CHUNK, 0, ch.cz * CHUNK);
  _box.max.set(ch.cx * CHUNK + CHUNK, 24, ch.cz * CHUNK + CHUNK);
  return frustum.intersectsBox(_box);
}

// ---------------------------------------------------------------- blob shadows (one draw call for everything)
const blobTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const blobs = new THREE.InstancedMesh(
  new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }), 4000);
blobs.frustumCulled = false;
blobs.renderOrder = 1;
blobs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
scene.add(blobs);
let blobN = 0;
const _bm = new THREE.Matrix4(), _bq = new THREE.Quaternion(), _bv = new THREE.Vector3(), _bs = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
function blob(x, z, w, d, rot) {
  if (blobN >= 4000) return;
  _bm.compose(_bv.set(x, 0.03, z), _bq.setFromAxisAngle(_up, rot), _bs.set(w, 1, d));
  blobs.setMatrixAt(blobN++, _bm);
}

// ---------------------------------------------------------------- pedestrians (level of detail)
// The nearest S.detail people are fully animated; everyone else is drawn in a few
// instanced batches with a simple walking bob. Crowd size then barely affects speed.
class Crowd {
  constructor() { this.people = []; this.pools = new Map(); this.free = new Map(); this.lodT = 0; }

  clearAll() {
    for (const p of this.people) this.release(p);
    this.people = [];
  }

  sync(live) {
    const want = live.length * S.peds;
    this.bounds = liveBounds(live);
    while (this.people.length > want) this.release(this.people.pop());
    while (this.people.length < want) {
      const ch = live[Math.floor(Math.random() * live.length)];
      const vertical = Math.random() < 0.5;
      const side = Math.random() < 0.5 ? -1 : 1;
      const p = {
        key: PEOPLE[Math.floor(Math.random() * PEOPLE.length)],
        dir: vertical ? (Math.random() < 0.5 ? 0 : 2) : (Math.random() < 0.5 ? 1 : 3),
        speed: 1.2 + Math.random() * 0.8, phase: Math.random() * 10,
      };
      if (vertical) { p.x = ch.cx * CHUNK + TILE / 2 + side * (TILE / 2 + 0.6); p.z = ch.cz * CHUNK + Math.random() * CHUNK; }
      else { p.z = ch.cz * CHUNK + TILE / 2 + side * (TILE / 2 + 0.6); p.x = ch.cx * CHUNK + Math.random() * CHUNK; }
      this.people.push(p);
    }
    this.lodT = 1e9;
  }

  acquire(p) {
    const list = this.free.get(p.key);
    let rig = list?.pop();
    if (!rig) {
      const src = MODELS[p.key];
      const obj = SkeletonUtils.clone(src.scene);
      obj.scale.setScalar(2.2);
      obj.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
      const mixer = new THREE.AnimationMixer(obj);
      const clip = src.animations.find((a) => a.name === 'walk') ?? src.animations[0];
      if (clip) { const a = mixer.clipAction(clip); a.time = Math.random() * clip.duration; a.play(); }
      rig = { obj, mixer };
    }
    rig.obj.traverse((o) => { if (o.isMesh) o.castShadow = S.shadow > 0; });
    scene.add(rig.obj);
    p.rig = rig;
  }

  release(p) {
    if (!p?.rig) return;
    scene.remove(p.rig.obj);
    if (!this.free.has(p.key)) this.free.set(p.key, []);
    this.free.get(p.key).push(p.rig);
    p.rig = null;
  }

  update(dt, focus) {
    const b = this.bounds;
    if (!b) return;
    const W = b.x1 - b.x0, D = b.z1 - b.z0;
    for (const p of this.people) {
      const [dx, dz] = DIRS[p.dir];
      p.x += dx * p.speed * dt; p.z += dz * p.speed * dt;
      if (p.x < b.x0) p.x += W; else if (p.x > b.x1) p.x -= W;
      if (p.z < b.z0) p.z += D; else if (p.z > b.z1) p.z -= D;
    }
    // re-pick the detailed set a few times a second
    this.lodT += dt;
    const detail = S.anim ? S.detail : 0;
    if (this.lodT > 0.25) {
      this.lodT = 0;
      for (const p of this.people) p.d2 = (p.x - focus.x) ** 2 + (p.z - focus.z) ** 2;
      const sorted = [...this.people].sort((a, c) => a.d2 - c.d2);
      const near = new Set(sorted.slice(0, detail));
      for (const p of this.people) {
        if (near.has(p) && !p.rig) this.acquire(p);
        else if (!near.has(p) && p.rig) this.release(p);
      }
    }
    for (const p of this.people) {
      const [dx, dz] = DIRS[p.dir];
      if (p.rig) {
        p.rig.obj.position.set(p.x, 0, p.z);
        p.rig.obj.rotation.y = Math.atan2(dx, dz);
        p.rig.mixer.update(dt);
      }
      p.vis = !!p.rig || inView(p.x, p.z, 1.5);
      if (p.vis) blob(p.x, p.z, 1.1, 1.1, 0);
    }
    this.drawFar();
  }

  drawFar() {
    const byKey = new Map();
    for (const p of this.people) if (!p.rig && p.vis) { if (!byKey.has(p.key)) byKey.set(p.key, []); byKey.get(p.key).push(p); }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(2.2, 2.2, 2.2), tmp = new THREE.Matrix4();
    const now = performance.now();
    for (const key of PEOPLE) {
      const list = byKey.get(key) ?? [];
      let pool = this.pools.get(key);
      if (!pool || pool[0].instanceMatrix.count < list.length) {
        if (pool) for (const im of pool) { scene.remove(im); im.dispose(); }
        const meshes = [];
        MODELS[key].scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
        pool = meshes.map((o) => {
          const im = new THREE.InstancedMesh(o.geometry, new THREE.MeshStandardMaterial({ map: o.material.map, roughness: 1 }), Math.max(64, list.length * 2));
          im.userData.local = o.matrixWorld.clone();
          im.castShadow = false; im.frustumCulled = false;
          im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          scene.add(im);
          return im;
        });
        this.pools.set(key, pool);
      }
      list.forEach((p, j) => {
        const [dx, dz] = DIRS[p.dir];
        v.set(p.x, Math.abs(Math.sin(now / 180 + p.phase)) * 0.15, p.z);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(dx, dz) + Math.sin(now / 180 + p.phase) * 0.08);
        m.compose(v, q, s);
        for (const im of pool) im.setMatrixAt(j, tmp.multiplyMatrices(m, im.userData.local));
      });
      for (const im of pool) { im.count = list.length; im.instanceMatrix.needsUpdate = true; }
    }
  }

  detailedCount() { return this.people.filter((p) => p.rig).length; }
}

// ---------------------------------------------------------------- player car (auto-drives around)
const player = { key: 'cars/sedan-sports', x: WORLD / 2 * CHUNK + TILE / 2, z: WORLD / 2 * CHUNK + 8, dir: 0, speed: 13, wheel: 0 };
let playerObj;
let heading = 0;

// ---------------------------------------------------------------- streaming
const statics = new StaticLayer();
const traffic = new Traffic();
const crowd = new Crowd();
let liveKey = '';
let live = [];
let visKey = '';
let visibleCount = 0;
function updateVisibleChunks() {
  const vis = live.filter(chunkInView);
  const key = vis.map((c) => `${c.cx},${c.cz}`).join('|') + S.inst;
  if (key === visKey) return;
  visKey = key;
  visibleCount = vis.length;
  statics.setChunks(vis);
}

function updateStreaming(force = false) {
  const pcx = Math.floor(player.x / CHUNK), pcz = Math.floor(player.z / CHUNK);
  const key = `${pcx},${pcz},${S.radius},${S.inst}`;
  if (key === liveKey && !force) return;
  liveKey = key;
  live = [];
  for (let dz = -S.radius; dz <= S.radius; dz++) for (let dx = -S.radius; dx <= S.radius; dx++) {
    const cx = pcx + dx, cz = pcz + dz;
    if (cx < 0 || cz < 0 || cx >= WORLD || cz >= WORLD) continue;
    live.push(chunkData(cx, cz));
  }
  visKey = '';
  traffic.sync(live);
  crowd.sync(live);
  updateFog();
}

function updateFog() {
  const reach = (S.radius + 0.5) * CHUNK;
  const camDist = S.cam * 1.25;
  scene.fog = S.fog ? new THREE.Fog(SKY, camDist + reach * 0.45, camDist + reach) : null;
  camera.far = camDist + reach + 40;
  camera.updateProjectionMatrix();
}

// ---------------------------------------------------------------- stats
const frames = [];
let lastT = performance.now();
function stats(dt) {
  frames.push(dt);
  if (frames.length > 240) frames.shift();
}
function fpsNow() {
  const recent = frames.slice(-60);
  const avg = recent.reduce((a, b) => a + b, 0) / Math.max(recent.length, 1);
  return 1000 / avg;
}
function low1(list) {
  const sorted = [...list].sort((a, b) => b - a);
  const worst = sorted.slice(0, Math.max(1, Math.floor(sorted.length * 0.05)));
  return 1000 / (worst.reduce((a, b) => a + b, 0) / worst.length);
}

let hudT = 0;
function drawHud() {
  const fps = fpsNow(), lo = low1(frames);
  const cls = (f) => (f >= 55 ? 'good' : f >= 40 ? 'ok' : 'bad');
  const info = renderer.info.render;
  $('hud').innerHTML = `<b class="${cls(fps)}">${fps.toFixed(0)}</b> fps &nbsp; <span class="${cls(lo)}">low ${lo.toFixed(0)}</span><br>
    blocks live ${live.length} · on screen ${visibleCount} / ${WORLD * WORLD}<br>
    cars ${traffic.cars.length} · people ${crowd.people.length} (${crowd.detailedCount()} detailed)<br>
    shadows ${['off', 'near', 'full'][S.shadow]}<br>
    draw calls ${info.calls} · tris ${(info.triangles / 1000).toFixed(0)}k<br>
    pixels ${renderer.getPixelRatio().toFixed(2)}x`;
}

// ---------------------------------------------------------------- main loop
function frame(now) {
  const dtMs = Math.min(now - lastT, 100);
  lastT = now;
  const dt = dtMs / 1000;
  stats(dtMs);

  // player drives itself around the grid
  moveOnRoads(player, dt, { x0: CHUNK, z0: CHUNK, x1: (WORLD - 1) * CHUNK, z1: (WORLD - 1) * CHUNK });
  const lane = laneOffset(player);
  playerObj.position.set(player.x + lane[0], 0, player.z + lane[1]);
  const targetHeading = Math.atan2(DIRS[player.dir][0], DIRS[player.dir][1]);
  let d = targetHeading - heading;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  heading += d * Math.min(1, dt * 6);
  playerObj.rotation.y = heading;
  updateStreaming();

  // chase camera, high and a little behind (GTA style)
  const behind = new THREE.Vector3(-Math.sin(heading), 0, -Math.cos(heading)).multiplyScalar(S.cam * 0.55);
  const want = playerObj.position.clone().add(behind).add(new THREE.Vector3(0, S.cam, 0));
  camera.position.lerp(want, Math.min(1, dt * 3));
  camera.lookAt(playerObj.position.x, 0, playerObj.position.z);

  updateFrustum();
  updateVisibleChunks();
  blobN = 0;
  traffic.update(dt);
  crowd.update(dt, playerObj.position);
  blob(playerObj.position.x, playerObj.position.z, 2.2, 4.0, heading);
  blobs.count = blobN;
  blobs.instanceMatrix.needsUpdate = true;

  sun.position.set(playerObj.position.x - 30, 60, playerObj.position.z + 20);
  sun.target.position.copy(playerObj.position);
  sun.target.updateMatrixWorld();

  renderer.render(scene, camera);
  if ((hudT += dtMs) > 250) { hudT = 0; drawHud(); }
  bench.tick(dtMs);
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- controls
function bindSlider(id, key, fmt = (v) => v, onChange) {
  const el = $(id);
  el.value = S[key];
  const show = () => { $(`${id}-v`).textContent = fmt(+el.value); };
  el.addEventListener('input', () => { S[key] = +el.value; show(); onChange?.(); });
  show();
}
function bindToggle(id, key, onChange) {
  const el = $(id);
  el.classList.toggle('on', S[key]);
  el.addEventListener('click', () => { S[key] = !S[key]; el.classList.toggle('on', S[key]); onChange?.(); });
}
function applySettings({ restream = false, people = false } = {}) {
  renderer.shadowMap.enabled = S.shadow > 0;
  sun.castShadow = S.shadow > 0;
  const r = S.shadow === 2 ? 70 : 22;
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r });
  sun.shadow.camera.updateProjectionMatrix();
  const size = S.shadow === 2 ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  playerObj?.traverse((o) => { if (o.isMesh) o.castShadow = S.shadow > 0; });
  scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  if (people) { crowd.clearAll(); }
  if (restream) { statics.clear(); statics.groups.clear(); liveKey = ''; }
  updateStreaming(true);
  resize();
}

function setupUI() {
  bindSlider('radius', 'radius', (v) => `${(v * 2 + 1)}×${(v * 2 + 1)}`, () => updateStreaming(true));
  bindSlider('cars', 'cars', (v) => v, () => updateStreaming(true));
  bindSlider('peds', 'peds', (v) => v, () => updateStreaming(true));
  bindSlider('cam', 'cam', (v) => `${v}m`, updateFog);
  bindSlider('res', 'res', (v) => `${v}%`, resize);
  const shBtn = $('tg-shadows');
  const shShow = () => { shBtn.textContent = `Shadows: ${['Off', 'Near', 'Full'][S.shadow]}`; shBtn.classList.toggle('on', S.shadow > 0); };
  shBtn.addEventListener('click', () => { S.shadow = (S.shadow + 1) % 3; shShow(); applySettings({ people: true }); });
  shShow();
  bindSlider('detail', 'detail', (v) => v, () => { crowd.lodT = 1e9; });
  bindToggle('tg-anim', 'anim', () => applySettings({ people: true }));
  bindToggle('tg-inst', 'inst', () => applySettings({ restream: true }));
  bindToggle('tg-fog', 'fog', updateFog);
  bindToggle('tg-cull', 'cull', () => { visKey = ''; });
  $('btn-min').addEventListener('click', () => {
    $('panel').classList.toggle('min');
    $('btn-min').textContent = $('panel').classList.contains('min') ? 'Settings' : 'Hide';
  });
  $('btn-bench').addEventListener('click', () => bench.start());
}

// ---------------------------------------------------------------- automatic benchmark
const bench = {
  running: false,
  plan: [],
  start() {
    this.saved = { ...S };
    this.plan = [];
    for (const shadow of [0, 1]) {
      for (const radius of [2, 3, 4, 5]) {
        for (const [cars, peds, label] of [[3, 4, 'light'], [6, 10, 'busy'], [12, 20, 'packed']]) {
          this.plan.push({ radius, cars, peds, shadow, anim: true, inst: true, label, detail: 32 });
        }
      }
    }
    this.results = [];
    this.i = -1;
    this.running = true;
    $('panel').classList.add('min');
    $('bench').style.display = 'block';
    this.next();
  },
  next() {
    this.i++;
    if (this.i >= this.plan.length) return this.finish();
    const p = this.plan[this.i];
    Object.assign(S, { radius: p.radius, cars: p.cars, peds: p.peds, shadow: p.shadow, anim: p.anim, inst: p.inst, detail: p.detail, res: 100 });
    applySettings({ people: true });
    this.t = 0; this.samples = [];
  },
  tick(dt) {
    if (!this.running) return;
    this.t += dt;
    const p = this.plan[this.i];
    $('bench').innerHTML = `Benchmark ${this.i + 1} / ${this.plan.length}<br><small>${p.radius * 2 + 1}×${p.radius * 2 + 1} blocks · ${p.label} · shadows ${p.shadow ? 'near' : 'off'}</small>`;
    if (this.t < 900) return;          // let it settle
    this.samples.push(dt);
    if (this.t > 3600) {
      const avg = 1000 / (this.samples.reduce((a, b) => a + b, 0) / this.samples.length);
      this.results.push({ ...p, fps: avg, low: low1(this.samples), calls: renderer.info.render.calls, tris: renderer.info.render.triangles });
      this.next();
    }
  },
  finish() {
    this.running = false;
    $('bench').style.display = 'none';
    Object.assign(S, this.saved);
    applySettings({ people: true });
    const rows = this.results.map((r) => {
      const pass = r.fps >= 55 && r.low >= 40;
      return `<tr><td>${r.radius * 2 + 1}×${r.radius * 2 + 1}</td><td>${r.label}</td><td>${r.shadow ? 'near' : 'off'}</td>
        <td class="${pass ? 'pass' : 'fail'}">${r.fps.toFixed(0)}</td><td>${r.low.toFixed(0)}</td><td>${r.calls}</td></tr>`;
    }).join('');
    const best = (sh) => this.results.filter((r) => r.shadow === sh && r.fps >= 55 && r.low >= 40)
      .sort((a, b) => b.radius * 100 + b.cars - (a.radius * 100 + a.cars))[0];
    const fmt = (r) => (r ? `${r.radius * 2 + 1}×${r.radius * 2 + 1} blocks, ${r.label} traffic` : 'nothing passed');
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
    const text = [
      `Device: ${navigator.userAgent}`,
      `Screen: ${screen.width}x${screen.height} @${devicePixelRatio}x  GPU: ${gpu}`,
      `Test v2 (detailed people near player only, blob shadows, view culling)`,
      `Best at 60fps, shadows off: ${fmt(best(0))}`,
      `Best at 60fps, shadows near: ${fmt(best(1))}`,
      ...this.results.map((r) => `${r.radius * 2 + 1}x${r.radius * 2 + 1} ${r.label} sh:${r.shadow} fps:${r.fps.toFixed(0)} low:${r.low.toFixed(0)} calls:${r.calls}`),
    ].join('\n');
    $('results').style.display = 'block';
    $('results').innerHTML = `<h2>Results</h2>
      <p>Smooth 60 fps with shadows <b>off</b>: <b>${fmt(best(0))}</b><br>with <b>near</b> shadows: <b>${fmt(best(1))}</b></p>
      <table><tr><th>Live area</th><th>Traffic</th><th>Shadows</th><th>FPS</th><th>Low</th><th>Draws</th></tr>${rows}</table>
      <p style="margin:8px 0">Copy this and paste it back to Claude:</p>
      <pre id="res-text">${text}</pre>
      <div style="display:flex; gap:10px; margin-top:12px">
        <button class="btn go" id="btn-copy">Copy results</button>
        <button class="btn" id="btn-close">Close</button>
      </div>`;
    $('btn-copy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(text); $('btn-copy').textContent = 'Copied!'; }
      catch (_) { $('btn-copy').textContent = 'Select the text above to copy'; }
    });
    $('btn-close').addEventListener('click', () => { $('results').style.display = 'none'; });
  },
};

// ---------------------------------------------------------------- boot
(async function boot() {
  try {
    resize();
    await loadAll();
    playerObj = MODELS[player.key].scene.clone(true);
    scene.add(playerObj);
    setupUI();
    applySettings();
    $('loading').style.display = 'none';
    window.__stress = { S, renderer, live: () => live, traffic, crowd, bench };
    requestAnimationFrame((t) => { lastT = t; frame(t); });
  } catch (e) {
    $('loading').textContent = `Failed to load: ${e.message}`;
    console.error(e);
  }
})();
