// Ground, grid lines, and the wild forest around the unlocked clearing.
import * as THREE from '../lib/three.bundle.js';
import { GRID } from './world.js';
import { ITEM_BY_ID } from './catalog.js';
import { buildItemMesh } from './models.js';

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

export class Terrain {
  constructor(view) {
    this.view = view;
    this.group = new THREE.Group();
    view.scene.add(this.group);
  }

  build(world) {
    const v = this.view;
    this.group.clear();
    const u = world.unlocked;

    // Far ground so zooming out never shows a void
    const far = new THREE.Mesh(
      new THREE.PlaneGeometry(GRID * 4, GRID * 4),
      new THREE.MeshStandardMaterial({ color: 0x4f6b3a, roughness: 1 }),
    );
    far.rotation.x = -Math.PI / 2;
    far.position.y = -0.02;
    far.receiveShadow = true;
    this.group.add(far);

    // Unlocked clearing: lighter grass with a subtle checker
    const w = u.x1 - u.x0, d = u.z1 - u.z0;
    const tex = this.checkerTexture(w, d);
    const clearing = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }),
    );
    clearing.rotation.x = -Math.PI / 2;
    const c = v.footprintCenter(u.x0, u.z0, w, d);
    clearing.position.set(c.x, 0, c.z);
    clearing.receiveShadow = true;
    this.group.add(clearing);

    // Grid lines (brighter while building)
    const pts = [];
    const ox = u.x0 - GRID / 2, oz = u.z0 - GRID / 2;
    for (let i = 0; i <= w; i++) pts.push(ox + i, 0.012, oz, ox + i, 0.012, oz + d);
    for (let j = 0; j <= d; j++) pts.push(ox, 0.012, oz + j, ox + w, 0.012, oz + j);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.gridMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.07 });
    this.group.add(new THREE.LineSegments(g, this.gridMat));

    this.scatterForest(world);
  }

  setBuildMode(on) {
    if (!this.gridMat) return;
    this.gridMat.opacity = on ? 0.28 : 0.07;
    this.view.requestRender();
  }

  checkerTexture(w, d) {
    const px = 16;
    const cv = document.createElement('canvas');
    cv.width = w * px; cv.height = d * px;
    const ctx = cv.getContext('2d');
    for (let i = 0; i < w; i++) {
      for (let j = 0; j < d; j++) {
        ctx.fillStyle = (i + j) % 2 ? '#7fa65a' : '#79a055';
        ctx.fillRect(i * px, j * px, px, px);
      }
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    return t;
  }

  // Dense woods and rocks outside the clearing — later these become clearable plots.
  scatterForest(world) {
    const u = world.unlocked;
    const rand = rng(1337);
    const kinds = ['pine', 'pine', 'tree', 'tree_tall', 'tree_autumn', 'oak', 'rock', 'rocks', 'grass'];
    const ring = 9;
    const meshCache = {};
    for (let x = u.x0 - ring; x < u.x1 + ring; x++) {
      for (let z = u.z0 - ring; z < u.z1 + ring; z++) {
        if (world.isUnlocked(x, z)) continue;
        const distOut = Math.max(u.x0 - x, x - (u.x1 - 1), u.z0 - z, z - (u.z1 - 1));
        const density = distOut <= 1 ? 0.35 : 0.6;
        if (rand() > density) continue;
        const kind = kinds[Math.floor(rand() * kinds.length)];
        if (distOut <= 1 && kind.startsWith('tree') === false && kind !== 'pine' && kind !== 'oak' && rand() < 0.5) continue;
        meshCache[kind] ??= buildItemMesh(ITEM_BY_ID[kind]);
        const m = meshCache[kind].clone(true);
        const p = this.view.tileToWorld(x, z);
        m.position.set(p.x + (rand() - 0.5) * 0.4, 0, p.z + (rand() - 0.5) * 0.4);
        m.rotation.y = rand() * Math.PI * 2;
        const s = 0.85 + rand() * 0.35;
        m.scale.setScalar(s);
        this.group.add(m);
      }
    }
  }
}
