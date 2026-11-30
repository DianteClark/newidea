// Renderer, camera, lights, ground. Renders on demand to save battery.
import * as THREE from '../lib/three.bundle.js';
import { GRID } from './world.js';

const YAW0 = Math.PI / 4;           // classic 45° isometric
const PITCH = THREE.MathUtils.degToRad(38);
const BASE_VIEW = 14;               // world units visible vertically at zoom 1

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    this.target = new THREE.Vector3(0, 0, 0);
    this.zoom = 1;
    this.yawStep = 0;            // 0..3, quarter turns
    this.yaw = YAW0;             // animated toward YAW0 + yawStep * 90°
    this.dirty = true;
    this.animating = 0;          // >0 = render continuously

    this.root = new THREE.Group();     // placed items live here
    this.fxRoot = new THREE.Group();   // ghosts, highlights
    this.scene.add(this.root, this.fxRoot);

    this.setupLights();
    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  setupLights() {
    const hemi = new THREE.HemisphereLight(0xe8f1ff, 0x5a6b45, 1.6);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const s = 16;
    Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 80 });
    sun.shadow.bias = -0.0005;
    sun.shadow.radius = 3;
    sun.shadow.normalBias = 0.03;
    this.sun = sun;
    this.sunOffset = new THREE.Vector3(-10, 22, 8);
    this.scene.add(sun, sun.target);
  }

  // Tile (x,z) centre -> world position
  tileToWorld(x, z) { return new THREE.Vector3(x - GRID / 2 + 0.5, 0, z - GRID / 2 + 0.5); }
  // Footprint origin tile + size -> world centre of footprint
  footprintCenter(x, z, w, d) { return new THREE.Vector3(x - GRID / 2 + w / 2, 0, z - GRID / 2 + d / 2); }
  worldToTile(p) { return [Math.floor(p.x + GRID / 2), Math.floor(p.z + GRID / 2)]; }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.aspect = w / h;
    this.updateCamera();
  }

  setTargetTile(x, z) {
    const p = this.tileToWorld(x, z);
    this.target.set(p.x - 0.5, 0, p.z - 0.5);
    this.updateCamera();
  }

  clampTarget(bounds) {
    // bounds in tiles {x0,z0,x1,z1}; allow a margin so edges can be centred
    const m = 3;
    const minX = bounds.x0 - GRID / 2 - m, maxX = bounds.x1 - GRID / 2 + m;
    const minZ = bounds.z0 - GRID / 2 - m, maxZ = bounds.z1 - GRID / 2 + m;
    this.target.x = THREE.MathUtils.clamp(this.target.x, minX, maxX);
    this.target.z = THREE.MathUtils.clamp(this.target.z, minZ, maxZ);
  }

  updateCamera() {
    const half = (BASE_VIEW / this.zoom) / 2;
    Object.assign(this.camera, { left: -half * this.aspect, right: half * this.aspect, top: half, bottom: -half });
    const dist = 60;
    const off = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(PITCH),
      Math.sin(PITCH),
      Math.cos(this.yaw) * Math.cos(PITCH),
    ).multiplyScalar(dist);
    this.camera.position.copy(this.target).add(off);
    this.camera.lookAt(this.target);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();

    // Keep the shadow area centred on what we're looking at
    this.sun.position.copy(this.target).add(this.sunOffset);
    this.sun.target.position.copy(this.target);
    this.sun.target.updateMatrixWorld();
    this.dirty = true;
  }

  rotateStep(dir = 1) {
    this.yawStep = (this.yawStep + dir + 4) % 4;
    const from = this.yaw;
    let to = YAW0 + this.yawStep * Math.PI / 2;
    // take the short way round
    while (to - from > Math.PI) to -= Math.PI * 2;
    while (to - from < -Math.PI) to += Math.PI * 2;
    this.tween({ ms: 320, fn: (t) => { this.yaw = from + (to - from) * t; this.updateCamera(); } });
  }

  setZoom(z) {
    this.zoom = THREE.MathUtils.clamp(z, 0.55, 2.6);
    this.updateCamera();
  }

  tween({ ms, fn, done }) {
    this.animating++;
    const start = performance.now();
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    const step = () => {
      const t = Math.min((performance.now() - start) / ms, 1);
      fn(ease(t));
      if (t < 1) requestAnimationFrame(step);
      else { this.animating--; done?.(); }
    };
    requestAnimationFrame(step);
  }

  // Screen px -> NDC
  ndc(sx, sy) {
    const r = this.canvas.getBoundingClientRect();
    return new THREE.Vector2(((sx - r.left) / r.width) * 2 - 1, -((sy - r.top) / r.height) * 2 + 1);
  }

  // Screen px -> point on ground plane
  groundPoint(sx, sy) {
    this.raycaster.setFromCamera(this.ndc(sx, sy), this.camera);
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.groundPlane, p) ? p : null;
  }

  // Screen px -> first placed item hit (by mesh)
  pickItem(sx, sy, objects) {
    this.raycaster.setFromCamera(this.ndc(sx, sy), this.camera);
    const hits = this.raycaster.intersectObjects(objects, true);
    for (const h of hits) {
      let o = h.object;
      while (o && o.userData.uid == null) o = o.parent;
      if (o) return o.userData.uid;
    }
    return null;
  }

  // Screen-space centre -> tile
  centerTile() {
    const r = this.canvas.getBoundingClientRect();
    const p = this.groundPoint(r.left + r.width / 2, r.top + r.height * 0.45);
    return p ? this.worldToTile(p) : [GRID / 2, GRID / 2];
  }

  requestRender() { this.dirty = true; }

  start() {
    const loop = () => {
      if (!this.paused && (this.dirty || this.animating > 0)) {
        this.dirty = false;
        this.renderer.render(this.scene, this.camera);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}
