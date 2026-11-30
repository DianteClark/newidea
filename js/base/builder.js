// Placement + selection. Modes: idle -> place (ghost) -> idle, idle -> select -> (move = place) -> idle.
import * as THREE from '../lib/three.bundle.js';
import { ITEM_BY_ID, footprint } from './catalog.js';
import { buildItemMesh, buildWallMesh, makeGhost } from './models.js';

const OK = 0x47d16c, BAD = 0xe0524a, SEL = 0xf0932b;
const markerGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const markerMats = {
  ok: new THREE.MeshBasicMaterial({ color: OK, transparent: true, opacity: 0.45, depthWrite: false }),
  bad: new THREE.MeshBasicMaterial({ color: BAD, transparent: true, opacity: 0.5, depthWrite: false }),
  sel: new THREE.MeshBasicMaterial({ color: SEL, transparent: true, opacity: 0.5, depthWrite: false }),
};

export class Builder {
  constructor(base, view, terrain, ui) {
    this.base = base;
    this.view = view;
    this.terrain = terrain;
    this.ui = ui;
    this.world = base.world;
    this.mode = 'idle';
    this.place = null;
    this.selected = null;
    this.fx = new THREE.Group();
    view.fxRoot.add(this.fx);
  }

  // ---------------------------------------------------------------- helpers
  tileAt(sx, sy) {
    const p = this.view.groundPoint(sx, sy);
    return p ? this.view.worldToTile(p) : null;
  }

  inFootprint(tx, tz, id, x, z, r) {
    const [w, d] = footprint(ITEM_BY_ID[id], r);
    return tx >= x && tx < x + w && tz >= z && tz < z + d;
  }

  clearFx() {
    this.fx.clear();
    this.view.requestRender();
  }

  addMarker(x, z, w, d, mat) {
    const m = new THREE.Mesh(markerGeo, mat);
    const c = this.view.footprintCenter(x, z, w, d);
    m.position.set(c.x, 0.02, c.z);
    m.scale.set(w - 0.06, 1, d - 0.06);
    m.renderOrder = 2;
    this.fx.add(m);
    return m;
  }

  // ---------------------------------------------------------------- placing
  // source: 'catalog' | 'storage' | 'move'
  startPlace(id, source = 'catalog', move = null) {
    this.cancel(true);
    const item = ITEM_BY_ID[id];
    let x, z, r = 0;
    if (move) {
      ({ x, z, r } = move);
    } else {
      const [cx, cz] = this.view.centerTile();
      const spot = this.world.findFreeSpot(id, cx, cz, r);
      if (!spot) { this.ui.toast('No free space — clear some room first'); return; }
      [x, z] = spot;
    }
    if (item.wall && !move) r = this.base.outwardSide(x, z);
    const proto = makeGhost(item.wall ? buildWallMesh(item, { edges: ['n'] }) : buildItemMesh(item));
    this.place = { id, x, z, r, source, moveUid: move?.uid ?? null, proto, line: null, grab: null };
    if (move) this.base.meshes.get(move.uid).visible = false;
    this.mode = 'place';
    this.terrain.setBuildMode(true);
    this.ui.showPlaceBar(item, source);
    this.renderPlace();
  }

  // Tiles the current placement would fill (a painted line or a single item)
  placeTargets() {
    const p = this.place;
    if (p.line) return p.line.map(([x, z]) => ({ x, z, r: p.r }));
    return [{ x: p.x, z: p.z, r: p.r }];
  }

  validity() {
    const p = this.place;
    const seen = new Set();
    return this.placeTargets().map((t) => {
      const ok = this.world.canPlace(p.id, t.x, t.z, t.r, p.moveUid, seen);
      if (ok) for (const [tx, tz] of this.world.tilesOf(p.id, t.x, t.z, t.r)) seen.add(`${tx},${tz}`);
      return { ...t, ok };
    });
  }

  renderPlace() {
    const p = this.place;
    this.clearFx();
    const results = this.validity();
    let okCount = 0;
    for (const t of results) {
      const [w, d] = footprint(ITEM_BY_ID[p.id], t.r);
      this.addMarker(t.x, t.z, w, d, t.ok ? markerMats.ok : markerMats.bad);
      const ghost = p.proto.clone(true);
      this.base.positionMesh(ghost, p.id, t.x, t.z, t.r);
      ghost.position.y = 0.04;
      this.fx.add(ghost);
      if (t.ok) okCount++;
    }
    const limit = this.storageLimit();
    const placeable = Math.min(okCount, limit);
    this.ui.updatePlaceBar({ count: results.length, placeable, line: !!p.line });
    this.view.requestRender();
  }

  storageLimit() {
    const p = this.place;
    return p.source === 'storage' ? (this.base.storage[p.id] ?? 0) : Infinity;
  }

  rotate() {
    if (this.mode === 'place') {
      const isWall = !!ITEM_BY_ID[this.place.id].wall;
      this.place.r = isWall ? ((this.place.r % 4) + 1) % 4 + 4 : (this.place.r + 1) % 4;
      // keep footprint on the board if it grew in the other direction
      if (!this.place.line && !this.world.canPlace(this.place.id, this.place.x, this.place.z, this.place.r, this.place.moveUid)) {
        const spot = this.world.findFreeSpot(this.place.id, this.place.x, this.place.z, this.place.r);
        if (spot && Math.abs(spot[0] - this.place.x) + Math.abs(spot[1] - this.place.z) <= 2) [this.place.x, this.place.z] = spot;
      }
      this.renderPlace();
    } else if (this.mode === 'select') {
      this.rotateSelected();
    }
  }

  confirm() {
    const p = this.place;
    if (!p) return;
    let targets = this.validity().filter((t) => t.ok);
    targets = targets.slice(0, this.storageLimit());
    if (!targets.length) { this.ui.toast("Can't place there"); return; }

    if (p.source === 'move') {
      const rec = { ...this.world.remove(p.moveUid) };
      const t = targets[0];
      this.world.add(rec.id, t.x, t.z, t.r, rec.uid);
      const mesh = this.base.meshes.get(rec.uid);
      this.base.positionMesh(mesh, rec.id, t.x, t.z, t.r);
      mesh.visible = true;
      this.base.refreshWalls();
      this.bump(this.base.meshes.get(rec.uid));
    } else {
      const added = [];
      for (const t of targets) {
        const rec = this.world.add(p.id, t.x, t.z, t.r);
        added.push(rec);
        this.base.spawnMesh(rec);
      }
      this.base.refreshWalls();
      for (const rec of added) this.bump(this.base.meshes.get(rec.uid));
      if (p.source === 'storage') {
        this.base.storage[p.id] -= targets.length;
        if (this.base.storage[p.id] <= 0) delete this.base.storage[p.id];
      }
    }
    this.ui.haptic(12);
    this.base.save();
    this.endPlace();
  }

  cancel(silent = false) {
    if (this.mode === 'place') {
      if (this.place.moveUid != null) {
        const mesh = this.base.meshes.get(this.place.moveUid);
        if (mesh) mesh.visible = true;
      }
      this.endPlace(silent);
    } else if (this.mode === 'select') {
      this.deselect();
    }
  }

  endPlace() {
    this.place = null;
    this.mode = 'idle';
    this.clearFx();
    this.terrain.setBuildMode(false);
    this.ui.showIdle();
  }

  // Little squash-and-stretch when something lands
  bump(mesh) {
    const base = mesh.scale.clone();
    this.view.tween({
      ms: 260,
      fn: (t) => {
        const k = 1 + Math.sin(t * Math.PI) * 0.12;
        mesh.scale.set(base.x * (2 - k), base.y * k, base.z * (2 - k));
        this.view.requestRender();
      },
      done: () => mesh.scale.copy(base),
    });
  }

  // ---------------------------------------------------------------- selection
  select(uid) {
    const rec = this.world.items.get(uid);
    if (!rec) return;
    this.selected = uid;
    this.mode = 'select';
    this.renderSelect();
    this.ui.showSelectBar(ITEM_BY_ID[rec.id]);
    this.ui.haptic(8);
  }

  renderSelect() {
    this.clearFx();
    const rec = this.world.items.get(this.selected);
    if (!rec) return;
    const [w, d] = footprint(ITEM_BY_ID[rec.id], rec.r);
    this.addMarker(rec.x, rec.z, w, d, markerMats.sel);
    this.view.requestRender();
  }

  deselect() {
    this.selected = null;
    this.mode = 'idle';
    this.clearFx();
    this.ui.showIdle();
  }

  rotateSelected() {
    const rec = this.world.items.get(this.selected);
    if (!rec) return;
    if (ITEM_BY_ID[rec.id].wall) {
      // walls: flip to the next edge, and remember it was the player's choice
      const cur = ['n', 'e', 's', 'w'].indexOf(this.base.wallLayout(rec).edges[0] ?? 'n');
      const r = (cur + 1) % 4 + 4;
      this.world.remove(rec.uid);
      this.world.add(rec.id, rec.x, rec.z, r, rec.uid);
      this.base.refreshWalls();
      this.bump(this.base.meshes.get(rec.uid));
      this.base.save();
      this.renderSelect();
      return;
    }
    for (let k = 1; k <= 3; k++) {
      const r = (rec.r + k) % 4;
      if (this.world.canPlace(rec.id, rec.x, rec.z, r, rec.uid)) {
        this.world.remove(rec.uid);
        this.world.add(rec.id, rec.x, rec.z, r, rec.uid);
        this.base.positionMesh(this.base.meshes.get(rec.uid), rec.id, rec.x, rec.z, r);
        this.bump(this.base.meshes.get(rec.uid));
        this.base.save();
        this.renderSelect();
        return;
      }
    }
    this.ui.toast('No room to rotate here — move it first');
  }

  moveSelected() {
    const rec = this.world.items.get(this.selected);
    if (!rec) return;
    this.selected = null;
    this.startPlace(rec.id, 'move', rec);
  }

  storeSelected() {
    const rec = this.world.items.get(this.selected);
    if (!rec) return;
    this.world.remove(rec.uid);
    this.base.removeMesh(rec.uid);
    this.base.refreshWalls();
    this.base.storage[rec.id] = (this.base.storage[rec.id] ?? 0) + 1;
    this.base.save();
    this.ui.toast(`${ITEM_BY_ID[rec.id].name} put in storage`);
    this.deselect();
  }

  // ---------------------------------------------------------------- gestures
  onTap(sx, sy) {
    if (this.mode === 'place') {
      // Tap anywhere to move the ghost there
      const t = this.tileAt(sx, sy);
      if (!t) return;
      const [w, d] = footprint(ITEM_BY_ID[this.place.id], this.place.r);
      this.place.line = null;
      this.place.x = t[0] - Math.floor((w - 1) / 2);
      this.place.z = t[1] - Math.floor((d - 1) / 2);
      this.renderPlace();
      return;
    }
    const uid = this.view.pickItem(sx, sy, this.base.pickables()) ?? this.tileItemUid(sx, sy);
    if (uid != null && uid !== this.selected) this.select(uid);
    else if (this.mode === 'select') this.deselect();
  }

  tileItemUid(sx, sy) {
    const t = this.tileAt(sx, sy);
    return t ? this.world.itemAt(t[0], t[1])?.uid ?? null : null;
  }

  onDragStart(sx, sy) {
    const t = this.tileAt(sx, sy);
    if (!t) return false;
    if (this.mode === 'place') {
      const p = this.place;
      const onGhost = p.line
        ? p.line.some(([x, z]) => x === t[0] && z === t[1])
        : this.inFootprint(t[0], t[1], p.id, p.x, p.z, p.r);
      if (!onGhost) return false;
      const item = ITEM_BY_ID[p.id];
      if (item.paint && p.source !== 'move') {
        p.line = [[p.x, p.z]];
        p.anchor = [p.x, p.z];
        p.paintR = p.r;
        p.grab = 'paint';
      } else {
        p.grab = [t[0] - p.x, t[1] - p.z];
      }
      return true;
    }
    if (this.mode === 'select') {
      const rec = this.world.items.get(this.selected);
      const pickUid = this.view.pickItem(sx, sy, this.base.pickables());
      if (rec && (pickUid === rec.uid || this.inFootprint(t[0], t[1], rec.id, rec.x, rec.z, rec.r))) {
        this.moveSelected();
        this.place.grab = [t[0] - rec.x, t[1] - rec.z];
        return true;
      }
    }
    return false;
  }

  onDragMove(sx, sy) {
    const p = this.place;
    if (!p || !p.grab) return;
    const t = this.tileAt(sx, sy);
    if (!t) return;
    if (p.grab === 'paint') {
      const [ax, az] = p.anchor;
      const dx = t[0] - ax, dz = t[1] - az;
      const alongX = Math.abs(dx) >= Math.abs(dz);
      const n = alongX ? Math.abs(dx) : Math.abs(dz);
      const step = Math.sign(alongX ? dx : dz) || 1;
      const max = Math.min(n, 24);
      p.line = [];
      for (let i = 0; i <= max; i++) p.line.push(alongX ? [ax + i * step, az] : [ax, az + i * step]);
      // Walls hug the outward-facing edge of the line; other items keep their rotation
      if (n > 0 && ITEM_BY_ID[p.id].wall) p.r = this.base.outwardSide(ax, az, alongX);
      else if (n === 0 && ITEM_BY_ID[p.id].wall) p.r = p.paintR;
      const last = p.line[p.line.length - 1];
      p.x = last[0]; p.z = last[1];
      if (p.line.length === 1) { p.x = ax; p.z = az; }
      this.renderPlace();
      if (p.line.length !== this._lastLen) { this.ui.haptic(4); this._lastLen = p.line.length; }
    } else {
      const nx = t[0] - p.grab[0], nz = t[1] - p.grab[1];
      if (nx !== p.x || nz !== p.z) {
        p.x = nx; p.z = nz;
        this.renderPlace();
        this.ui.haptic(3);
      }
    }
  }

  onDragEnd() {
    const p = this.place;
    if (!p) return;
    if (p.grab === 'paint' && p.line && p.line.length <= 1) { p.line = null; this.renderPlace(); }
    if (p.grab === 'paint' && p.line) { p.x = p.anchor[0]; p.z = p.anchor[1]; }
    p.grab = null;
  }
}
