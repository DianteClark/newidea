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
  if (!renderer) setup();
  const mesh = buildItemMesh(item);
  scene.add(mesh);

  const box = new THREE.Box3().setFromObject(mesh);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(size.length() / 2, 0.3);
  const dir = new THREE.Vector3(1, 0.85, 1).normalize();
  camera.position.copy(center).addScaledVector(dir, 20);
  camera.lookAt(center);
  const r = radius * 1.02;
  Object.assign(camera, { left: -r, right: r, top: r, bottom: -r });
  camera.updateProjectionMatrix();

  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  scene.remove(mesh);
  cache.set(item.id, url);
  return url;
}
