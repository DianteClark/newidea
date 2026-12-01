// Loads the Kenney city models once and prepares them for instanced drawing.
import * as THREE from '../lib/three.bundle.js';
import { GLTFLoader } from '../lib/three.bundle.js';

export const BUILDINGS_DOWNTOWN = ['a', 'b', 'c', 'd', 'f', 'g', 'h', 'skyscraper-a', 'skyscraper-b', 'skyscraper-c', 'skyscraper-d', 'skyscraper-e']
  .map((n) => `commercial/building-${n}`);
export const BUILDINGS_SUBURB = ['a', 'c', 'e', 'h', 'i', 'k', 'l', 'o', 'p', 'q', 'r'].map((n) => `suburban/building-type-${n}`);
export const TREES = ['suburban/tree-large', 'suburban/tree-small'];
export const ROAD = { straight: 'roads/road-straight', cross: 'roads/road-crossroad', pave: 'roads/tile-low', light: 'roads/light-square', signal: 'roads/traffic-light' };
export const CAR_TYPES = ['sedan', 'taxi', 'police', 'suv', 'van', 'hatchback-sports', 'truck', 'delivery', 'sedan-sports', 'suv-luxury', 'race', 'race-future'].map((n) => `cars/${n}`);
export const TRAFFIC_TYPES = CAR_TYPES.filter((k) => !k.endsWith('police') && !k.includes('race'));

// How each car drives: top speed (m/s), acceleration and grip multipliers
export const CAR_STATS = {
  'cars/sedan':            { top: 30, acc: 1.0,  grip: 1.0,  name: 'Sedan' },
  'cars/taxi':             { top: 30, acc: 1.0,  grip: 1.0,  name: 'Taxi' },
  'cars/police':           { top: 33, acc: 1.1,  grip: 1.05, name: 'Police Cruiser' },
  'cars/suv':              { top: 29, acc: 0.95, grip: 0.95, name: 'SUV' },
  'cars/van':              { top: 26, acc: 0.85, grip: 0.9,  name: 'Van' },
  'cars/truck':            { top: 25, acc: 0.8,  grip: 0.9,  name: 'Pickup Truck' },
  'cars/delivery':         { top: 24, acc: 0.75, grip: 0.85, name: 'Delivery Truck' },
  'cars/hatchback-sports': { top: 36, acc: 1.2,  grip: 1.1,  name: 'Hot Hatch' },
  'cars/suv-luxury':       { top: 34, acc: 1.15, grip: 1.0,  name: 'Luxury SUV' },
  'cars/sedan-sports':     { top: 39, acc: 1.3,  grip: 1.15, name: 'Sports Coupe' },
  'cars/race':             { top: 44, acc: 1.5,  grip: 1.3,  name: 'Race Car' },
  'cars/race-future':      { top: 50, acc: 1.7,  grip: 1.4,  name: 'Prototype' },
};
export const PEOPLE = ['male-a', 'male-b', 'male-c', 'male-d', 'female-a', 'female-b', 'female-c', 'female-d'].map((n) => `characters/character-${n}`);
export const PLAYER_MODEL = 'characters/character-male-e';
export const COP_MODEL = 'characters/character-male-f';
export const DEBRIS = ['cars/debris-tire', 'cars/debris-door', 'cars/debris-bumper', 'cars/debris-plate-a', 'cars/debris-spoiler-a'];

export const MODELS = {};   // key -> { scene, parts, animations, box }

export async function loadAll(onProgress = () => {}) {
  const loader = new GLTFLoader();
  const all = [...BUILDINGS_DOWNTOWN, ...BUILDINGS_SUBURB, ...TREES, ...Object.values(ROAD), ...CAR_TYPES, ...PEOPLE, PLAYER_MODEL, COP_MODEL, ...DEBRIS];
  let done = 0;
  await Promise.all(all.map(async (key) => {
    const gltf = await loader.loadAsync(`assets/city/${key}.glb`);
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const parts = [];
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      if (o.material) { o.material.metalness = 0; o.material.roughness = 1; }
      if (!o.isSkinnedMesh) parts.push({ geometry: o.geometry, material: o.material, matrix: o.matrixWorld.clone(), wheel: /wheel/i.test(o.name), front: /front/i.test(o.name) });
    });
    MODELS[key] = { scene: root, parts, animations: gltf.animations, box: new THREE.Box3().setFromObject(root) };
    onProgress(++done / all.length);
  }));
}
