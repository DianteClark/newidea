// Smoke, fire, sparks, explosions and flying car parts.
// Particles are two point clouds (one blended, one additive) = two draw calls total.
import * as THREE from '../lib/three.bundle.js';
import { scene } from './gfx.js';
import { MODELS } from './assets.js';

const MAX = 1400;

function makeCloud(additive) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 4), size = new Float32Array(MAX);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { scale: { value: window.innerHeight / 2 } },
    vertexShader: `
      attribute vec4 color; attribute float size; varying vec4 vColor;
      uniform float scale;
      void main() {
        vColor = color;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * scale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec4 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.2, d);
        gl_FragColor = vec4(vColor.rgb, vColor.a * a);
      }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  scene.add(pts);
  return { pts, geo, pos, col, size, list: [] };
}

const smoke = makeCloud(false);
const glow = makeCloud(true);
window.addEventListener('resize', () => { smoke.pts.material.uniforms.scale.value = glow.pts.material.uniforms.scale.value = window.innerHeight / 2; });

function add(cloud, p) {
  if (cloud.list.length >= MAX) cloud.list.shift();
  cloud.list.push(p);
}

export function emitSmoke(x, y, z, dark = false) {
  const c = dark ? 0.12 + Math.random() * 0.08 : 0.45 + Math.random() * 0.15;
  add(smoke, { x: x + (Math.random() - 0.5) * 0.6, y, z: z + (Math.random() - 0.5) * 0.6,
    vx: (Math.random() - 0.5) * 0.6, vy: 1.6 + Math.random(), vz: (Math.random() - 0.5) * 0.6,
    r: c, g: c, b: c, a: dark ? 0.75 : 0.5, s0: 1.2, s1: 4.5, life: 0, max: 1.8 + Math.random(), drag: 0.4, grav: -0.3 });
}

export function emitFire(x, y, z) {
  add(glow, { x: x + (Math.random() - 0.5) * 0.9, y, z: z + (Math.random() - 0.5) * 0.9,
    vx: (Math.random() - 0.5) * 0.5, vy: 2 + Math.random() * 1.5, vz: (Math.random() - 0.5) * 0.5,
    r: 1, g: 0.45 + Math.random() * 0.3, b: 0.1, a: 0.9, s0: 1.8, s1: 0.4, life: 0, max: 0.45 + Math.random() * 0.35, drag: 1, grav: 0 });
}

export function sparks(x, y, z, n = 10) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 4 + Math.random() * 6;
    add(glow, { x, y, z, vx: Math.cos(a) * v, vy: 2 + Math.random() * 4, vz: Math.sin(a) * v,
      r: 1, g: 0.85, b: 0.4, a: 1, s0: 0.35, s1: 0.1, life: 0, max: 0.3 + Math.random() * 0.4, drag: 1.5, grav: 14 });
  }
}

// ---------------------------------------------------------------- flying car parts
const DEBRIS = ['cars/debris-tire', 'cars/debris-door', 'cars/debris-bumper', 'cars/debris-plate-a', 'cars/debris-spoiler-a'];
export const DEBRIS_MODELS = DEBRIS;
const debris = [];

function spawnDebris(x, z) {
  for (let i = 0; i < 4; i++) {
    const key = DEBRIS[Math.floor(Math.random() * DEBRIS.length)];
    if (!MODELS[key]) continue;
    const obj = MODELS[key].scene.clone(true);
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.material = o.material.clone(); o.material.color.multiplyScalar(0.35); } });
    obj.position.set(x, 1, z);
    scene.add(obj);
    const a = Math.random() * Math.PI * 2, v = 5 + Math.random() * 7;
    debris.push({ obj, vx: Math.cos(a) * v, vy: 7 + Math.random() * 6, vz: Math.sin(a) * v,
      sx: (Math.random() - 0.5) * 12, sy: (Math.random() - 0.5) * 12, life: 7 });
  }
}

export function explosion(x, z) {
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 7, up = Math.random() * 6;
    add(glow, { x, y: 1, z, vx: Math.cos(a) * v, vy: up, vz: Math.sin(a) * v,
      r: 1, g: 0.5 + Math.random() * 0.4, b: 0.12, a: 1, s0: 4 + Math.random() * 3, s1: 1, life: 0, max: 0.5 + Math.random() * 0.4, drag: 2.5, grav: -1 });
  }
  add(glow, { x, y: 1.5, z, vx: 0, vy: 0, vz: 0, r: 1, g: 0.95, b: 0.8, a: 1, s0: 18, s1: 4, life: 0, max: 0.25, drag: 0, grav: 0 });
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 4;
    add(smoke, { x, y: 1 + Math.random(), z, vx: Math.cos(a) * v, vy: 1 + Math.random() * 3, vz: Math.sin(a) * v,
      r: 0.1, g: 0.1, b: 0.1, a: 0.8, s0: 3, s1: 8, life: -Math.random() * 0.2, max: 2.5 + Math.random(), drag: 1.2, grav: -0.4 });
  }
  sparks(x, 1, z, 24);
  spawnDebris(x, z);
}

function updateCloud(c, dt) {
  const L = c.list;
  for (let i = L.length - 1; i >= 0; i--) {
    const p = L[i];
    p.life += dt;
    if (p.life >= p.max) { L.splice(i, 1); continue; }
    if (p.life < 0) continue;
    p.vy -= p.grav * dt;
    const k = Math.max(0, 1 - p.drag * dt);
    p.vx *= k; p.vy *= k; p.vz *= k;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (p.y < 0.05) { p.y = 0.05; p.vy *= -0.3; }
  }
  let n = 0;
  for (const p of L) {
    if (p.life < 0) continue;
    const t = p.life / p.max;
    c.pos[n * 3] = p.x; c.pos[n * 3 + 1] = p.y; c.pos[n * 3 + 2] = p.z;
    c.col[n * 4] = p.r; c.col[n * 4 + 1] = p.g; c.col[n * 4 + 2] = p.b; c.col[n * 4 + 3] = p.a * (1 - t) * Math.min(1, p.life * 8);
    c.size[n] = p.s0 + (p.s1 - p.s0) * t;
    n++;
  }
  c.geo.setDrawRange(0, n);
  c.geo.attributes.position.needsUpdate = true;
  c.geo.attributes.color.needsUpdate = true;
  c.geo.attributes.size.needsUpdate = true;
}

export function updateFx(dt) {
  updateCloud(smoke, dt);
  updateCloud(glow, dt);
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    d.life -= dt;
    d.vy -= 20 * dt;
    d.obj.position.x += d.vx * dt; d.obj.position.y += d.vy * dt; d.obj.position.z += d.vz * dt;
    d.obj.rotation.x += d.sx * dt; d.obj.rotation.y += d.sy * dt;
    if (d.obj.position.y < 0.15) { d.obj.position.y = 0.15; d.vy *= -0.35; d.vx *= 0.6; d.vz *= 0.6; d.sx *= 0.5; d.sy *= 0.5; }
    if (d.life <= 0) { scene.remove(d.obj); debris.splice(i, 1); }
  }
}
