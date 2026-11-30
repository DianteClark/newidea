// Owns the world data and keeps the 3D scene in sync with it.
import * as THREE from '../lib/three.bundle.js';
import { ITEM_BY_ID, footprint } from './catalog.js';
import { buildItemMesh } from './models.js';
import { World, starterLayout } from './world.js';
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
    const mesh = buildItemMesh(item);
    mesh.userData.uid = rec.uid;
    this.positionMesh(mesh, rec.id, rec.x, rec.z, rec.r);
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

  removeMesh(uid) {
    const m = this.meshes.get(uid);
    if (m) { this.view.root.remove(m); this.meshes.delete(uid); this.view.requestRender(); }
  }

  bounds() { return this.world.unlocked; }

  pickables() { return [...this.meshes.values()]; }
}
