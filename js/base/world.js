// Grid state: what's placed where. Pure data, no rendering.
import { ITEM_BY_ID, footprint } from './catalog.js';

export const GRID = 40;               // full world is GRID x GRID tiles
export const START_UNLOCKED = { x0: 14, z0: 14, x1: 26, z1: 26 }; // [x0, x1) — 12x12 clearing

export class World {
  constructor() {
    this.items = new Map();   // uid -> { uid, id, x, z, r }
    this.occ = { object: new Map(), ground: new Map() }; // "x,z" -> uid
    this.unlocked = { ...START_UNLOCKED };
    this.nextUid = 1;
  }

  key(x, z) { return `${x},${z}`; }

  isUnlocked(x, z) {
    const u = this.unlocked;
    return x >= u.x0 && x < u.x1 && z >= u.z0 && z < u.z1;
  }

  tilesOf(id, x, z, r) {
    const [w, d] = footprint(ITEM_BY_ID[id], r);
    const out = [];
    for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) out.push([x + i, z + j]);
    return out;
  }

  layerOf(id) { return ITEM_BY_ID[id].layer === 'ground' ? 'ground' : 'object'; }

  canPlace(id, x, z, r, ignoreUid = null, extraBlocked = null) {
    const occ = this.occ[this.layerOf(id)];
    for (const [tx, tz] of this.tilesOf(id, x, z, r)) {
      if (!this.isUnlocked(tx, tz)) return false;
      const k = this.key(tx, tz);
      const who = occ.get(k);
      if (who != null && who !== ignoreUid) return false;
      if (extraBlocked && extraBlocked.has(k)) return false;
    }
    return true;
  }

  add(id, x, z, r, uid = null) {
    uid = uid ?? this.nextUid++;
    this.nextUid = Math.max(this.nextUid, uid + 1);
    const rec = { uid, id, x, z, r };
    this.items.set(uid, rec);
    const occ = this.occ[this.layerOf(id)];
    for (const [tx, tz] of this.tilesOf(id, x, z, r)) occ.set(this.key(tx, tz), uid);
    return rec;
  }

  remove(uid) {
    const rec = this.items.get(uid);
    if (!rec) return null;
    const occ = this.occ[this.layerOf(rec.id)];
    for (const [tx, tz] of this.tilesOf(rec.id, rec.x, rec.z, rec.r)) {
      const k = this.key(tx, tz);
      if (occ.get(k) === uid) occ.delete(k);
    }
    this.items.delete(uid);
    return rec;
  }

  // Object layer first so tapping a tent on a floor selects the tent.
  itemAt(x, z) {
    const k = this.key(x, z);
    const uid = this.occ.object.get(k) ?? this.occ.ground.get(k);
    return uid != null ? this.items.get(uid) : null;
  }

  // Nearest free spot to (cx, cz) for a new item, searching outward in rings.
  findFreeSpot(id, cx, cz, r) {
    for (let rad = 0; rad < GRID; rad++) {
      for (let dx = -rad; dx <= rad; dx++) {
        for (let dz = -rad; dz <= rad; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== rad) continue;
          if (this.canPlace(id, cx + dx, cz + dz, r)) return [cx + dx, cz + dz];
        }
      }
    }
    return null;
  }

  serialize() {
    return {
      v: 1,
      unlocked: this.unlocked,
      items: [...this.items.values()].map(({ id, x, z, r }) => [id, x, z, r]),
    };
  }

  load(data) {
    this.items.clear();
    this.occ.object.clear();
    this.occ.ground.clear();
    this.nextUid = 1;
    if (data?.unlocked) this.unlocked = { ...data.unlocked };
    for (const [id, x, z, r] of data?.items ?? []) {
      if (ITEM_BY_ID[id] && this.canPlace(id, x, z, r)) this.add(id, x, z, r);
    }
  }
}

// What a brand-new player starts with.
export function starterLayout() {
  const c = 20;
  return {
    v: 1,
    unlocked: { ...START_UNLOCKED },
    items: [
      ['campfire', c - 1, c - 1, 0],
      ['tent', c + 1, c - 3, 0],
      ['bedroll', c - 3, c - 2, 1],
      ['workbench', c - 3, c + 1, 0],
      ['crates', c + 2, c + 1, 0],
      ['rain_barrel', c + 3, c + 1, 0],
      ['woodpile', c - 2, c + 2, 0],
      ['tree', c - 5, c - 5, 0],
      ['tree_autumn', c + 4, c - 5, 0],
      ['pine', c - 6, c + 3, 0],
      ['rock', c + 4, c + 4, 0],
      ['grass', c - 4, c + 4, 0],
      ['grass', c + 1, c + 4, 0],
      ['path_dirt', c - 1, c, 0],
      ['path_dirt', c - 1, c + 1, 0],
      ['path_dirt', c - 1, c + 2, 0],
      ['path_dirt', c - 1, c + 3, 0],
      ['path_dirt', c - 1, c + 4, 0],
      ['path_dirt', c - 1, c + 5, 0],
      ['fence_wood', c - 3, c + 5, 2],
      ['fence_wood', c - 2, c + 5, 2],
      ['gate_wood', c - 1, c + 5, 2],
      ['fence_wood', c, c + 5, 2],
      ['fence_wood', c + 1, c + 5, 2],
    ],
  };
}
