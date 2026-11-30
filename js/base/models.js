// Loads GLB models once, normalises them, and builds placeable item meshes.
import * as THREE from '../lib/three.bundle.js';
import { GLTFLoader } from '../lib/three.bundle.js';
import { allModelPaths } from './catalog.js';

const loader = new GLTFLoader();
const models = new Map();   // path -> { scene, center: Vector3, minY }
const boxMats = new Map();

export async function preloadModels(onProgress = () => {}, extra = []) {
  const paths = [...new Set([...allModelPaths(), ...extra])];
  let done = 0;
  await Promise.all(paths.map(async (path) => {
    try {
      const gltf = await loader.loadAsync(`assets/models/${path}.glb`);
      const scene = gltf.scene;
      scene.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          if (o.material) {
            o.material.metalness = 0;  // Kenney colormaps look best fully matte
            o.material.roughness = 1;
          }
        }
      });
      const box = new THREE.Box3().setFromObject(scene);
      const center = box.getCenter(new THREE.Vector3());
      models.set(path, { scene, center, minY: box.min.y });
    } catch (e) {
      console.warn('Model failed', path, e);
    }
    onProgress(++done / paths.length);
  }));
}

function boxMaterial(color) {
  if (!boxMats.has(color)) boxMats.set(color, new THREE.MeshStandardMaterial({ color, roughness: 1 }));
  return boxMats.get(color);
}

// Build the visual for a catalog item. Origin = centre of footprint at ground level.
export function buildItemMesh(item) {
  return buildParts(item.parts);
}

export function buildParts(parts) {
  const group = new THREE.Group();
  for (const part of parts) {
    let obj;
    if (part.box) {
      const [w, h, d] = part.box;
      obj = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), boxMaterial(part.color));
      obj.position.y = h / 2;
      obj.receiveShadow = true;
      const holder = new THREE.Group();
      holder.add(obj);
      obj = holder;
    } else {
      const src = models.get(part.m);
      if (!src) continue;
      const inner = src.scene.clone(true);
      const s = part.s ?? 1;
      if (!part.raw) inner.position.set(-src.center.x * s, -src.minY * s, -src.center.z * s);
      inner.scale.setScalar(s);
      obj = new THREE.Group();
      obj.add(inner);
    }
    if (part.p) obj.position.set(part.p[0], part.p[1], part.p[2]);
    if (part.r) obj.rotation.y = THREE.MathUtils.degToRad(part.r);
    group.add(obj);
  }
  return group;
}

// A see-through copy for placement previews.
export function makeGhost(mesh) {
  const ghost = mesh.clone(true);
  const matCache = new Map();
  ghost.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = false;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const out = mats.map((m) => {
      if (!matCache.has(m)) {
        const c = m.clone();
        c.transparent = true;
        c.opacity = 0.72;
        c.depthWrite = true;
        matCache.set(m, c);
      }
      return matCache.get(m);
    });
    o.material = Array.isArray(o.material) ? out : out[0];
  });
  return ghost;
}

// Walls hug tile edges. layout = { edges: ['n','e',...], curve: bool, post: 'tl'|'tr'|'br'|'bl'|null }
// Edge pieces are authored on the north edge; rotating -90° moves N -> E -> S -> W.
const SIDE_ROT = { n: 0, e: -Math.PI / 2, s: Math.PI, w: Math.PI / 2 };
const ORDER = ['n', 'e', 's', 'w'];
const CORNER_POS = { tl: [-0.5, -0.5], tr: [0.5, -0.5], br: [0.5, 0.5], bl: [-0.5, 0.5] };

export function buildWallMesh(item, layout) {
  const group = new THREE.Group();
  const wall = item.wall;
  if (layout.curve && wall.curve) {
    // rotate the curve so its two edges match the corner we need
    const want = [...layout.edges].sort().join();
    for (let k = 0; k < 4; k++) {
      const got = wall.curve.edges.map((e) => ORDER[(ORDER.indexOf(e) + k) % 4]).sort().join();
      if (got === want) {
        const c = buildParts(wall.curve.parts);
        c.rotation.y = -k * Math.PI / 2;
        group.add(c);
        return group;
      }
    }
  }
  for (const e of layout.edges) {
    const piece = buildParts(wall.edge);
    piece.rotation.y = SIDE_ROT[e];
    group.add(piece);
  }
  if (layout.post && wall.post) {
    const post = buildParts(wall.post);
    const [px, pz] = CORNER_POS[layout.post];
    post.position.set(px * 0.86, 0, pz * 0.86);
    group.add(post);
  }
  return group;
}
