// Renders a small isometric picture of each catalog item for the build menu.
// Uses its own tiny renderer so it never disturbs the main scene. Results are cached.
import * as THREE from '../lib/three.bundle.js';
import { buildItemMesh } from './models.js';

const SIZE = 152;
let renderer, scene, camera;
const cache = new Map();

function setup() {
  const canvas = document.createElement('canvas');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(SIZE, SIZE, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7a5a, 2.0));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-3, 6, 4);
  scene.add(sun);
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
}

export function thumbnail(item) {
  if (cache.has(item.id)) return cache.get(item.id);
  const url = renderObject(buildItemMesh(item)).toDataURL('image/png');
  cache.set(item.id, url);
  return url;
}

// Render any object to a canvas (copy), framed to fit. dir = camera direction.
export function renderObject(mesh, { size = SIZE, dir = [1, 0.85, 1], pad = 1.02 } = {}) {
  if (!renderer) setup();
  renderer.setSize(size, size, false);
  scene.add(mesh);

  const box = new THREE.Box3().setFromObject(mesh);
  const center = box.getCenter(new THREE.Vector3());
  const dims = box.getSize(new THREE.Vector3());
  const radius = Math.max(dims.length() / 2, 0.3);
  const d = new THREE.Vector3(...dir).normalize();
  camera.position.copy(center).addScaledVector(d, 20);
  camera.lookAt(center);
  const r = radius * pad;
  Object.assign(camera, { left: -r, right: r, top: r, bottom: -r });
  camera.updateProjectionMatrix();

  renderer.render(scene, camera);
  scene.remove(mesh);
  const out = document.createElement('canvas');
  out.width = out.height = size;
  out.getContext('2d').drawImage(renderer.domElement, 0, 0);
  return out;
}
