// The city as data: blocks are generated on demand (same result every time),
// with building placements, collision boxes and cash pickups.
import * as THREE from '../lib/three.bundle.js';
import { TILE, LOT, CHUNK, WORLD } from './config.js';
import { MODELS, BUILDINGS_DOWNTOWN, BUILDINGS_SUBURB, TREES, ROAD } from './assets.js';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

const chunks = new Map();
const UP = new THREE.Vector3(0, 1, 0);
const collected = new Map();     // pickup id -> time collected (respawn later)

export function inWorld(cx, cz) { return cx >= 0 && cz >= 0 && cx < WORLD && cz < WORLD; }
export function chunkOf(x, z) { return [Math.floor(x / CHUNK), Math.floor(z / CHUNK)]; }

export function getChunk(cx, cz) {
  const k = `${cx},${cz}`;
  if (chunks.has(k)) return chunks.get(k);
  const r = rng((cx * 73856093) ^ (cz * 19349663));
  const statics = [];
  const boxes = [];
  const ox = cx * CHUNK, oz = cz * CHUNK;

  const place = (key, x, z, rotY = 0, scale = TILE, solid = false, shrink = 0.15) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(UP, rotY), new THREE.Vector3(scale, scale, scale));
    statics.push({ key, m });
    if (solid) {
      const b = MODELS[key].box.clone().applyMatrix4(m);
      boxes.push({ x0: b.min.x + shrink, z0: b.min.z + shrink, x1: b.max.x - shrink, z1: b.max.z - shrink, h: b.max.y });
    }
  };

  // Roads: a column along the block's west edge and a row along its north edge (8 m wide)
  place(ROAD.cross, ox + TILE / 2, oz + TILE / 2, 0, TILE);
  for (let i = 0; i < LOT / TILE; i++) {
    place(ROAD.straight, ox + TILE / 2, oz + TILE + i * TILE + TILE / 2, 0, TILE);
    place(ROAD.straight, ox + TILE + i * TILE + TILE / 2, oz + TILE / 2, Math.PI / 2, TILE);
  }
  // Pavement over the whole lot
  for (let i = 0; i < LOT / TILE; i++) for (let j = 0; j < LOT / TILE; j++) {
    place(ROAD.pave, ox + TILE + i * TILE + TILE / 2, oz + TILE + j * TILE + TILE / 2, 0, TILE);
  }

  // The lot: downtown towers near the middle of the map, houses further out
  const dist = Math.hypot(cx - WORLD / 2, cz - WORLD / 2);
  const downtown = dist < WORLD * 0.22 + r() * 3;
  // Buildings are scaled to leave a ~1.5 m sidewalk between them and every road
  const fit = (key, maxW) => {
    const sz = MODELS[key].box.getSize(new THREE.Vector3());
    return Math.min(TILE * 0.6, maxW / Math.max(sz.x, sz.z));
  };
  const mid = { x: ox + TILE + LOT / 2, z: oz + TILE + LOT / 2 };   // centre of the lot
  if (downtown) {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      if (i === 0 && j === 0 && r() < 0.25) continue;          // the odd courtyard
      const key = BUILDINGS_DOWNTOWN[Math.floor(r() * BUILDINGS_DOWNTOWN.length)];
      place(key, mid.x + i * 4.2, mid.z + j * 4.2, Math.floor(r() * 4) * Math.PI / 2, fit(key, 4.0), true, 0.05);
    }
  } else {
    for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      if (r() < 0.15) { place(TREES[0], mid.x + i * 3.3, mid.z + j * 3.3, r() * 6, 8, true, 0.9); continue; }
      const key = BUILDINGS_SUBURB[Math.floor(r() * BUILDINGS_SUBURB.length)];
      place(key, mid.x + i * 3.3, mid.z + j * 3.3, Math.floor(r() * 4) * Math.PI / 2, fit(key, 5.8), true, 0.05);
    }
    place(TREES[Math.floor(r() * 2)], mid.x, mid.z, r() * 6, 7, true, 0.9);
  }
  // Street lamp + two traffic lights at the corners next to this block's intersection
  place(ROAD.light, ox + TILE + LOT / 2, oz + TILE + 0.35, Math.PI / 2, 6, true, 0.05);
  const lights = [];
  const sig1 = { x: ox + TILE + 0.5, z: oz + TILE + 0.5 };          // SE corner of intersection (cx, cz)
  const sig2 = { x: ox + CHUNK - 0.5, z: oz + TILE + 0.5 };         // SW corner of intersection (cx+1, cz)
  place(ROAD.signal, sig1.x, sig1.z, Math.PI, 7, true, 0.02);
  place(ROAD.signal, sig2.x, sig2.z, -Math.PI / 2, 7, true, 0.02);
  lights.push({ x: sig1.x, z: sig1.z, ix: cx, iz: cz, axis: 'ns' });
  lights.push({ x: sig2.x, z: sig2.z, ix: cx + 1, iz: cz, axis: 'ew' });

  // Cash lying around on the sidewalk
  const pickups = [];
  if (r() < 0.18) {
    const side = r() < 0.5;
    const t = TILE + 2 + r() * (LOT - 4);
    pickups.push({ id: `${k}:0`, x: side ? ox + TILE + 0.9 : ox + t, z: side ? oz + t : oz + TILE + 0.9, value: 25 + Math.floor(r() * 4) * 25 });
  }

  const data = { cx, cz, k, statics, boxes, pickups, downtown, lights };
  chunks.set(k, data);
  return data;
}

// All collision boxes near a point
export function boxesNear(x, z, reach = 6) {
  const out = [];
  const [c0x, c0z] = chunkOf(x - reach, z - reach), [c1x, c1z] = chunkOf(x + reach, z + reach);
  for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) {
    if (!inWorld(cx, cz)) continue;
    out.push(...getChunk(cx, cz).boxes);
  }
  return out;
}

// Push a circle out of any building it overlaps. Returns the push normal if it hit.
export function collideCircle(p, r) {
  let hit = null;
  // the world edge is a wall
  const max = WORLD * CHUNK;
  if (p.x < r) { p.x = r; hit = { nx: 1, nz: 0 }; }
  if (p.z < r) { p.z = r; hit = { nx: 0, nz: 1 }; }
  if (p.x > max - r) { p.x = max - r; hit = { nx: -1, nz: 0 }; }
  if (p.z > max - r) { p.z = max - r; hit = { nx: 0, nz: -1 }; }
  for (const b of boxesNear(p.x, p.z, r + 2)) {
    const cx = Math.max(b.x0, Math.min(p.x, b.x1));
    const cz = Math.max(b.z0, Math.min(p.z, b.z1));
    const dx = p.x - cx, dz = p.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-6) {
      const d = Math.sqrt(d2);
      p.x = cx + (dx / d) * r; p.z = cz + (dz / d) * r;
      hit = { nx: dx / d, nz: dz / d };
    } else {
      // centre inside the box: push out the shortest way
      const opts = [[p.x - b.x0, -1, 0], [b.x1 - p.x, 1, 0], [p.z - b.z0, 0, -1], [b.z1 - p.z, 0, 1]].sort((a, c) => a[0] - c[0]);
      const [d, nx, nz] = opts[0];
      p.x += nx * (d + r); p.z += nz * (d + r);
      hit = { nx, nz };
    }
  }
  return hit;
}

export function pickupActive(pk) {
  const t = collected.get(pk.id);
  return !t || performance.now() - t > 120000;   // respawns after 2 minutes
}
export function collectPickup(pk) { collected.set(pk.id, performance.now()); }

// Nearest road intersection centre & lane helpers
export const roadCentre = (i) => i * CHUNK + TILE / 2;
export function nearestRoadPoint(x, z) {
  const cx = Math.round((x - TILE / 2) / CHUNK), cz = Math.round((z - TILE / 2) / CHUNK);
  const rx = roadCentre(cx), rz = roadCentre(cz);
  return Math.abs(x - rx) < Math.abs(z - rz) ? { x: rx, z, vertical: true } : { x, z: rz, vertical: false };
}

// Traffic lights: each intersection alternates north-south / east-west green, offset per crossing.
const CYCLE = 11;
export function lightState(ix, iz, axis, t) {
  const off = ((ix * 3.7 + iz * 5.3) % CYCLE + CYCLE) % CYCLE;
  const p = (t + off) % CYCLE;
  const ns = p < 4.6 ? 'green' : p < 5.5 ? 'amber' : 'red';
  const ew = p >= 5.5 && p < 10.1 ? 'green' : p >= 10.1 ? 'amber' : 'red';
  return axis === 'ns' ? ns : ew;
}
