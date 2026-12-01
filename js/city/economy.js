// Money-making and spending: places on the map, the dealership, the garage, properties.
import { WORLD, CHUNK, TILE, LOT, LANE, SIDEWALK } from './config.js';
import { roadCentre } from './world.js';
import { CAR_STATS } from './assets.js';
import { Save } from '../core/save.js';

const C = WORLD / 2;
// A spot on a block's west road: kind 'road' (drive into it) or 'walk' (sidewalk)
const roadSpot = (cx, cz, along = 12) => ({ x: roadCentre(cx) + LANE, z: cz * CHUNK + along });
const walkSpot = (cx, cz, along = 12) => ({ x: roadCentre(cx) + SIDEWALK + 0.2, z: cz * CHUNK + along });

export const PLACES = [
  { id: 'garage', kind: 'garage', label: 'G', name: 'Garage', color: 0x4fa3ff, radius: 4, ...roadSpot(C + 1, C + 1) },
  { id: 'dealer', kind: 'dealer', label: '$', name: 'Car Dealership', color: 0xffc23d, radius: 4, ...roadSpot(C - 3, C + 2) },
  { id: 'race1', kind: 'race', label: '🏁', name: 'Downtown Sprint', color: 0xff5ad1, radius: 4, reward: 400, steps: 7, ...roadSpot(C + 4, C - 4) },
  { id: 'race2', kind: 'race', label: '🏁', name: 'Suburb Circuit', color: 0xff5ad1, radius: 4, reward: 700, steps: 10, ...roadSpot(C - 7, C - 2) },
  { id: 'race3', kind: 'race', label: '🏁', name: 'Cross-Town Run', color: 0xff5ad1, radius: 4, reward: 1200, steps: 14, ...roadSpot(C + 2, C + 7) },
  { id: 'prop1', kind: 'property', label: '🏪', name: 'Corner Store', price: 1500, income: 25, color: 0x6be38f, radius: 1.8, ...walkSpot(C + 2, C - 1) },
  { id: 'prop2', kind: 'property', label: '🧽', name: 'Car Wash', price: 4000, income: 60, color: 0x6be38f, radius: 1.8, ...walkSpot(C - 2, C + 4) },
  { id: 'prop3', kind: 'property', label: '🎶', name: 'Night Club', price: 9000, income: 130, color: 0x6be38f, radius: 1.8, ...walkSpot(C + 1, C - 3) },
  { id: 'prop4', kind: 'property', label: '🏢', name: 'Apartments', price: 18000, income: 250, color: 0x6be38f, radius: 1.8, ...walkSpot(C - 5, C + 6) },
  { id: 'prop5', kind: 'property', label: '🏙️', name: 'Downtown Tower', price: 40000, income: 500, color: 0x6be38f, radius: 1.8, ...walkSpot(C, C - 6) },
];

export const DEALER_STOCK = [
  ['cars/sedan', 800], ['cars/van', 1800], ['cars/taxi', 1500], ['cars/delivery', 2000], ['cars/truck', 2200],
  ['cars/hatchback-sports', 2500], ['cars/suv', 3000], ['cars/suv-luxury', 6000], ['cars/sedan-sports', 8000],
  ['cars/race', 15000], ['cars/race-future', 25000],
].map(([key, price]) => ({ key, price, ...CAR_STATS[key] }));

export const GARAGE_SLOTS = 4;

const data = Save.get('econ') ?? {};
data.garage ??= [];          // car keys
data.owned ??= [];           // property ids
data.best ??= {};            // race id -> best time
data.lastIncome ??= Date.now();
const save = () => Save.set('econ', data);

export const econ = {
  get garage() { return data.garage; },
  get owned() { return data.owned; },
  best(id) { return data.best[id]; },
  setBest(id, t) { if (!data.best[id] || t < data.best[id]) { data.best[id] = t; save(); return true; } return false; },
  storeCar(key) {
    if (data.garage.length >= GARAGE_SLOTS) return false;
    data.garage.push(key); save(); return true;
  },
  takeCar(i) { const k = data.garage.splice(i, 1)[0]; save(); return k; },
  buyProperty(id) { if (!data.owned.includes(id)) { data.owned.push(id); save(); } },
  incomePerMin() { return PLACES.filter((p) => data.owned.includes(p.id)).reduce((a, p) => a + p.income, 0); },
  // Pays out whole minutes since last time; away time pays half, capped at 8 hours.
  collectIncome(away = false) {
    const now = Date.now();
    const mins = Math.floor((now - data.lastIncome) / 60000);
    if (mins < 1) return 0;
    const counted = away ? Math.min(mins, 480) * 0.5 : mins;
    data.lastIncome += mins * 60000;
    save();
    return Math.round(counted * this.incomePerMin());
  },
};

// A random curbside spot dist..dist2 metres away (for taxi and delivery stops)
export function randomStop(px, pz, d0, d1) {
  for (let i = 0; i < 60; i++) {
    const cx = 1 + Math.floor(Math.random() * (WORLD - 2)), cz = 1 + Math.floor(Math.random() * (WORLD - 2));
    const side = Math.random() < 0.5 ? 1 : -1;
    const along = TILE + 3 + Math.random() * (LOT - 6);
    const p = { x: roadCentre(cx) + side * (SIDEWALK - 0.2), z: cz * CHUNK + along };
    const d = Math.hypot(p.x - px, p.z - pz);
    if (d >= d0 && d <= d1) return { ...p, dist: d };
  }
  return { x: px + d0, z: pz, dist: d0 };
}

// A street race route: a walk through intersections, no doubling back
export function raceRoute(sx, sz, steps) {
  let ix = Math.round((sx - TILE / 2) / CHUNK), iz = Math.round((sz - TILE / 2) / CHUNK);
  const pts = [];
  const seen = new Set([`${ix},${iz}`]);
  let dir = Math.floor(Math.random() * 4);
  const D = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  for (let s = 0; s < steps; s++) {
    let placed = false;
    for (let tries = 0; tries < 12 && !placed; tries++) {
      const nd = tries < 2 ? dir : (dir + [1, 3, 1, 3, 0, 2][tries % 6]) % 4;
      const len = 1 + Math.floor(Math.random() * 3);
      const nx = ix + D[nd][0] * len, nz = iz + D[nd][1] * len;
      if (nx < 1 || nz < 1 || nx > WORLD - 2 || nz > WORLD - 2 || seen.has(`${nx},${nz}`)) continue;
      ix = nx; iz = nz; dir = nd; placed = true;
      seen.add(`${ix},${iz}`);
      pts.push({ x: roadCentre(ix), z: roadCentre(iz) });
    }
    if (!placed) break;
  }
  return pts;
}
