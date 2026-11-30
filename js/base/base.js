// Owns the world data and keeps the 3D scene in sync with it.
import * as THREE from '../lib/three.bundle.js';
import { ITEM_BY_ID, footprint } from './catalog.js';
import { buildItemMesh, buildWallMesh } from './models.js';
import { World, starterLayout, GRID } from './world.js';
import { Save } from '../core/save.js';

export class Base {
  constructor(view, terrain) {
    this.view = view;
    this.terrain = terrain;
    this.world = new World();
    this.meshes = new Map();   // uid -> Object3D
    this.storage = {};         // id -> count
  }

  load() {
    const saved = Save.get('base');
    this.world.load(saved?.world ?? starterLayout());
    this.storage = saved?.storage ?? {};
    const cam = saved?.cam;
    this.terrain.build(this.world);
    this.computeInside();
    for (const rec of this.world.items.values()) this.spawnMesh(rec);
    if (cam) {
      this.view.target.set(cam.tx, 0, cam.tz);
      this.view.zoom = cam.zoom;
      this.view.yawStep = cam.yawStep;
      this.view.yaw = Math.PI / 4 + cam.yawStep * Math.PI / 2;
      this.view.updateCamera();
    } else {
      this.view.setTargetTile(20, 20);
      this.view.setZoom(window.innerWidth < 500 ? 0.8 : 1.1);
    }
  }

  save() {
    const v = this.view;
    Save.set('base', {
      world: this.world.serialize(),
      storage: this.storage,
      cam: { tx: +v.target.x.toFixed(2), tz: +v.target.z.toFixed(2), zoom: +v.zoom.toFixed(3), yawStep: v.yawStep },
    });
  }

  // Place a mesh in the world for a record
  spawnMesh(rec) {
    const item = ITEM_BY_ID[rec.id];
    let mesh;
    if (item.wall) {
      const layout = this.wallLayout(rec);
      (this.wallKeys ??= new Map()).set(rec.uid, JSON.stringify(layout));
      mesh = buildWallMesh(item, layout);
      this.positionMesh(mesh, rec.id, rec.x, rec.z, 0);
    } else {
      mesh = buildItemMesh(item);
      this.positionMesh(mesh, rec.id, rec.x, rec.z, rec.r);
    }
    mesh.userData.uid = rec.uid;
    this.view.root.add(mesh);
    this.meshes.set(rec.uid, mesh);
    this.view.requestRender();
    return mesh;
  }

  positionMesh(mesh, id, x, z, r) {
    const [w, d] = footprint(ITEM_BY_ID[id], r);
    const c = this.view.footprintCenter(x, z, w, d);
    mesh.position.set(c.x, 0, c.z);
    mesh.rotation.y = -r * Math.PI / 2;
  }

  wallAt(x, z) {
    const uid = this.world.occ.object.get(this.world.key(x, z));
    if (uid == null) return null;
    const rec = this.world.items.get(uid);
    return ITEM_BY_ID[rec.id].wall ? rec : null;
  }

  // Which squares are enclosed by walls: flood-fill from the map border through non-wall squares.
  computeInside() {
    const N = GRID;
    const reached = new Uint8Array(N * N);
    const stack = [];
    for (let i = 0; i < N; i++) stack.push([i, 0], [i, N - 1], [0, i], [N - 1, i]);
    while (stack.length) {
      const [x, z] = stack.pop();
      if (x < 0 || z < 0 || x >= N || z >= N) continue;
      const k = z * N + x;
      if (reached[k] || this.wallAt(x, z)) continue;
      reached[k] = 1;
      stack.push([x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]);
    }
    this.insideMap = (x, z) => x >= 0 && z >= 0 && x < N && z < N && !reached[z * N + x] && !this.wallAt(x, z);
  }

  // Which edges of a wall square get a wall piece.
  //  - Around an enclosure: only the edges that face outside, so the outline traces the shape exactly.
  //  - Loose lines / dividers: one side (the player's choice, else facing away from camp).
  //  - Squares with no outside edge (inner steps): a post where the outline turns.
  // r >= 4 means the player picked the side by hand.
  wallLayout(rec) {
    const item = ITEM_BY_ID[rec.id];
    const SIDES = ['n', 'e', 's', 'w'];
    const OFF = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
    const isWall = (dx, dz) => !!this.wallAt(rec.x + dx, rec.z + dz);
    const inside = this.insideMap ?? (() => false);
    const nb = Object.fromEntries(SIDES.map((d) => [d, isWall(...OFF[d])]));
    const open = (d) => !nb[d];
    const outside = (d) => open(d) && !inside(rec.x + OFF[d][0], rec.z + OFF[d][1]);
    const stored = rec.r % 4;
    if (rec.r >= 4) return { edges: [SIDES[stored]] };

    const hasH = nb.e || nb.w, hasV = nb.n || nb.s;
    if (!hasH && !hasV) return { edges: [SIDES[stored]] };
    const perimeter = SIDES.some(outside);
    const prefNS = stored === 0 || stored === 2 ? SIDES[stored] : SIDES[this.outwardSide(rec.x, rec.z, true)];
    const prefEW = stored === 1 || stored === 3 ? SIDES[stored] : SIDES[this.outwardSide(rec.x, rec.z, false)];
    const edges = [];
    const axis = (a, b, pref) => {
      const cand = [a, b].filter(open);
      if (perimeter) {
        const outs = cand.filter(outside);
        if (outs.length === 1) edges.push(outs[0]);
        else if (outs.length === 2) edges.push(pref);
      } else if (cand.length === 2) edges.push(pref);
    };
    if (hasH) axis('n', 's', prefNS);
    if (hasV) axis('e', 'w', prefEW);

    if (item.wall.gate) return { edges: [edges[0] ?? SIDES[stored]] };
    if (!edges.length) {
      const diag = { tl: [-1, -1], tr: [1, -1], br: [1, 1], bl: [-1, 1] };
      for (const [corner, [dx, dz]] of Object.entries(diag)) {
        if (!isWall(dx, dz) && !inside(rec.x + dx, rec.z + dz)) return { edges: [], post: corner };
      }
      return { edges: [], post: 'tr' };
    }
    // Rounded corner: exactly two perpendicular neighbours and we draw the two sides away from them
    const nbList = SIDES.filter((d) => nb[d]);
    const opposite = { n: 's', s: 'n', e: 'w', w: 'e' };
    const curve = !!item.wall.curve && edges.length === 2 && nbList.length === 2 && hasH && hasV
      && nbList.every((d) => edges.includes(opposite[d]));
    return { edges, curve };
  }

  // Which way a new wall should face: away from the middle of the camp.
  outwardSide(x, z, horizontal = null) {
    const u = this.world.unlocked;
    const cx = (u.x0 + u.x1) / 2 - 0.5, cz = (u.z0 + u.z1) / 2 - 0.5;
    const dx = x - cx, dz = z - cz;
    if (horizontal === true || (horizontal === null && Math.abs(dz) >= Math.abs(dx))) return dz < 0 ? 0 : 2;
    return dx < 0 ? 3 : 1;
  }

  // Rebuild any wall whose look changed (corners, enclosures). Cheap: walls are few.
  refreshWalls() {
    this.computeInside();
    this.wallKeys ??= new Map();
    for (const rec of this.world.items.values()) {
      if (!ITEM_BY_ID[rec.id].wall) continue;
      const key = JSON.stringify(this.wallLayout(rec));
      if (this.wallKeys.get(rec.uid) === key && this.meshes.has(rec.uid)) continue;
      const old = this.meshes.get(rec.uid);
      const visible = old ? old.visible : true;
      this.removeMesh(rec.uid);
      this.spawnMesh(rec).visible = visible;
    }
  }

  removeMesh(uid) {
    const m = this.meshes.get(uid);
    if (m) { this.view.root.remove(m); this.meshes.delete(uid); this.view.requestRender(); }
  }

  bounds() { return this.world.unlocked; }

  pickables() { return [...this.meshes.values()]; }
}
