// The player character and the crowd. Only the nearest people are fully animated;
// the rest are drawn in a few instanced batches (from the stress test).
import * as THREE from '../lib/three.bundle.js';
import { SkeletonUtils } from '../lib/three.bundle.js';
import { TILE, CHUNK, DIRS, SIDEWALK, settings } from './config.js';
import { MODELS, PEOPLE, PLAYER_MODEL, COP_MODEL } from './assets.js';
import { scene, inView, blob } from './gfx.js';
import { collideCircle } from './world.js';
import { Sfx } from '../core/audio.js';

const SCALE = 2.2;   // Kenney mini characters -> ~1.7 m tall

// ---------------------------------------------------------------- animated rig
function makeRig(key) {
  const src = MODELS[key];
  const obj = SkeletonUtils.clone(src.scene);
  obj.scale.setScalar(SCALE);
  obj.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = settings.q.shadows; } });
  const mixer = new THREE.AnimationMixer(obj);
  const actions = {};
  for (const clip of src.animations) actions[clip.name] = mixer.clipAction(clip);
  if (actions.die) { actions.die.setLoop(THREE.LoopOnce, 1); actions.die.clampWhenFinished = true; }
  if (actions.jump) { actions.jump.setLoop(THREE.LoopOnce, 1); }
  const rig = { obj, mixer, actions, current: null };
  return rig;
}

function playAnim(rig, name, fade = 0.18, timeScale = 1) {
  const next = rig.actions[name];
  if (!next || rig.current === next) { if (next) next.timeScale = timeScale; return; }
  next.reset().setEffectiveWeight(1).fadeIn(fade).play();
  next.timeScale = timeScale;
  if (rig.current) rig.current.fadeOut(fade);
  rig.current = next;
}

// ---------------------------------------------------------------- player
export const player = {
  x: 0, z: 0, h: 0, speed: 0, inCar: null, rig: null, stepT: 0, isPlayer: true,
  init(x, z) {
    this.x = x; this.z = z;
    this.rig = makeRig(PLAYER_MODEL);
    scene.add(this.rig.obj);
    playAnim(this.rig, 'idle', 0);
  },
  // move: world-space direction (unit or zero) and run flag
  punch() {
    if (this.punchT > 0 || this.downT > 0) return false;
    this.punchT = 0.45;
    const a = this.rig.actions['attack-melee-right'];
    if (a) { a.reset().setLoop(THREE.LoopOnce, 1).play(); a.weight = 1; a.fadeIn(0.05); a.timeScale = 1.6; this.punchAction = a; }
    return true;
  },
  knockDown(fromX, fromZ, force) {
    if (this.downT > 0) return;
    this.downT = 1.6;
    const a = Math.atan2(this.x - fromX, this.z - fromZ);
    this.kick = [Math.sin(a) * force, Math.cos(a) * force];
    playAnim(this.rig, 'fall', 0.08);
  },
  update(dt, mx, mz, run) {
    if (this.punchT > 0) {
      this.punchT -= dt;
      if (this.punchT <= 0 && this.punchAction) this.punchAction.fadeOut(0.15);
      mx *= 0.2; mz *= 0.2;
    }
    if (this.downT > 0) {
      this.downT -= dt;
      this.x += this.kick[0] * dt; this.z += this.kick[1] * dt;
      this.kick[0] *= 0.9; this.kick[1] *= 0.9;
      collideCircle(this, 0.35);
      this.rig.obj.position.set(this.x, 0, this.z);
      this.rig.mixer.update(dt);
      if (this.downT <= 0) playAnim(this.rig, 'idle', 0.2);
      blob(this.x, this.z, 1.2, 1.2);
      this.speed = 0;
      return;
    }
    const mag = Math.hypot(mx, mz);
    const target = mag > 0.05 ? (run ? 6.2 : 2.6 + 1.6 * Math.min(1, mag)) : 0;
    this.speed += (target - this.speed) * Math.min(1, dt * 10);
    if (mag > 0.05) {
      const want = Math.atan2(mx, mz);
      let d = want - this.h;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.h += d * Math.min(1, dt * 12);
      this.x += (mx / mag) * this.speed * dt;
      this.z += (mz / mag) * this.speed * dt;
    }
    collideCircle(this, 0.35);
    this.rig.obj.position.set(this.x, 0, this.z);
    this.rig.obj.rotation.y = this.h;
    if (this.speed > 4.5) playAnim(this.rig, 'sprint', 0.15, this.speed / 6.2);
    else if (this.speed > 0.4) playAnim(this.rig, 'walk', 0.15, this.speed / 2.6);
    else playAnim(this.rig, 'idle', 0.2);
    this.rig.mixer.update(dt);
    // footsteps
    if (this.speed > 0.6) {
      this.stepT -= dt * this.speed;
      if (this.stepT <= 0) { this.stepT = 1.15; Sfx.play(`step${1 + Math.floor(Math.random() * 3)}`, { vol: 0.25, rate: 0.9 + Math.random() * 0.2 }); }
    }
    blob(this.x, this.z, 1.1, 1.1);
  },
  setVisible(v) { this.rig.obj.visible = v; },
};

// ---------------------------------------------------------------- crowd
export const peds = [];
const free = new Map();
const pools = new Map();
let lodT = 0;

function acquire(p) {
  const list = free.get(p.key);
  p.rig = list?.pop() ?? makeRig(p.key);
  if (p.cop && !p.rig.tinted) {
    // cops wear blue
    p.rig.obj.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.color.set(0x8fb0ff); } });
    p.rig.tinted = true;
  }
  p.rig.obj.traverse((o) => { if (o.isMesh) o.castShadow = settings.q.shadows; });
  scene.add(p.rig.obj);
  p.rig.current = null;
  for (const a of Object.values(p.rig.actions)) a.stop();
  playAnim(p.rig, p.state === 'down' ? 'die' : (p.state === 'flee' || p.state === 'chase') ? 'sprint' : 'walk', 0);
  if (p.state === 'down' && p.rig.actions.die) p.rig.actions.die.time = 10;   // already lying down
  else if (p.rig.current) p.rig.current.time = Math.random();
}
function release(p) {
  if (!p.rig) return;
  scene.remove(p.rig.obj);
  if (!free.has(p.key)) free.set(p.key, []);
  free.get(p.key).push(p.rig);
  p.rig = null;
}

function sidewalkSpawn(ch) {
  const vertical = Math.random() < 0.5;
  const side = Math.random() < 0.5 ? -1 : 1;
  const p = {
    key: PEOPLE[Math.floor(Math.random() * PEOPLE.length)], isPed: true,
    d: vertical ? (Math.random() < 0.5 ? 0 : 2) : (Math.random() < 0.5 ? 1 : 3),
    speed: 1.1 + Math.random() * 0.7, phase: Math.random() * 10, state: 'walk', t: 0,
  };
  const edge = SIDEWALK;
  if (vertical) { p.x = ch.cx * CHUNK + TILE / 2 + side * edge; p.z = ch.cz * CHUNK + TILE + Math.random() * (CHUNK - TILE); }
  else { p.z = ch.cz * CHUNK + TILE / 2 + side * edge; p.x = ch.cx * CHUNK + TILE + Math.random() * (CHUNK - TILE); }
  p.h = Math.atan2(DIRS[p.d][0], DIRS[p.d][1]);
  return p;
}

export function syncPeds(live, bounds, px, pz) {
  const want = live.length * settings.q.peds;
  for (let i = peds.length - 1; i >= 0; i--) {
    const p = peds[i];
    const out = p.x < bounds.x0 - 5 || p.x > bounds.x1 + 5 || p.z < bounds.z0 - 5 || p.z > bounds.z1 + 5;
    if (out) { release(p); peds.splice(i, 1); }
  }
  let tries = 0;
  while (peds.length < want && tries++ < want * 3) {
    const p = sidewalkSpawn(live[Math.floor(Math.random() * live.length)]);
    const d = Math.hypot(p.x - px, p.z - pz);
    if (d < 25 || (d < 70 && inView(p.x, p.z, 2))) continue;
    peds.push(p);
  }
  lodT = 1e9;
}

export function spawnFleeing(x, z, fromX, fromZ) {
  const p = sidewalkSpawn({ cx: Math.floor(x / CHUNK), cz: Math.floor(z / CHUNK) });
  p.x = x; p.z = z;
  scare(p, fromX, fromZ);
  peds.push(p);
  lodT = 1e9;
  return p;
}

export function spawnCop(x, z) {
  const p = { key: COP_MODEL, isPed: true, cop: true, x, z, h: 0, d: 0, speed: 5.3 + Math.random() * 0.6, phase: Math.random() * 10, state: 'chase', t: 0 };
  peds.push(p);
  lodT = 1e9;
  return p;
}

// Punch whoever is right in front of the player
export function punchAt(x, z, h, ctx) {
  const fx = Math.sin(h), fz = Math.cos(h);
  let best = null, bd = 1.9;
  for (const p of peds) {
    if (p.state === 'down') continue;
    const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
    if (d < bd && (dx * fx + dz * fz) / Math.max(d, 0.01) > 0.2) { bd = d; best = p; }
  }
  if (best) knock(best, { x, z, speed: 3.5 }, ctx, true);
  return best;
}

function scare(p, fromX, fromZ) {
  if (p.state === 'down' || p.cop) return;
  p.state = 'flee';
  p.t = 5 + Math.random() * 3;
  p.h = Math.atan2(p.x - fromX, p.z - fromZ) + (Math.random() - 0.5) * 0.6;
  if (p.rig) playAnim(p.rig, 'sprint', 0.12);
}

// ctx: { px, pz, playerCar, onKnock(p, car) }
export function updatePeds(dt, ctx) {
  const car = ctx.playerCar;
  const carSpeed = car ? Math.abs(car.speed) : 0;
  for (const p of peds) {
    if (p.state === 'down') {
      p.t -= dt;
      if (p.kick) { p.x += p.kick[0] * dt; p.z += p.kick[1] * dt; p.kick[0] *= 0.9; p.kick[1] *= 0.9; collideCircle(p, 0.3); }
      continue;
    }
    // danger: a fast player car close by
    if (car && carSpeed > 6) {
      const d = Math.hypot(p.x - car.x, p.z - car.z);
      if (d < 9 && p.state !== 'flee') scare(p, car.x, car.z);
      // hit?
      const [fx, fz] = [Math.sin(car.h), Math.cos(car.h)];
      for (const off of [1.0, -1.0]) {
        if (Math.hypot(p.x - (car.x + fx * off), p.z - (car.z + fz * off)) < 1.25) {
          knock(p, car, ctx);
          break;
        }
      }
      if (p.state === 'down') continue;
    }
    if (p.state === 'chase') {
      const t = ctx.copTarget;
      if (!t) { p.state = 'walk'; p.cop = p.cop; continue; }
      const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz);
      p.h = Math.atan2(dx, dz);
      if (d > 1.1) {
        p.x += (dx / d) * p.speed * dt; p.z += (dz / d) * p.speed * dt;
        collideCircle(p, 0.3);
        if (p.rig) playAnim(p.rig, 'sprint', 0.12);
      } else if (p.rig) playAnim(p.rig, 'idle', 0.15);
      if (d < 1.5) ctx.onCopContact?.(p, dt);
      if (d > 90) p.t = -1;
      continue;
    }
    if (p.state === 'flee') {
      p.t -= dt;
      const sp = 4.8;
      p.x += Math.sin(p.h) * sp * dt; p.z += Math.cos(p.h) * sp * dt;
      const hit = collideCircle(p, 0.3);
      if (hit) p.h = Math.atan2(hit.nx, hit.nz) + (Math.random() - 0.5);
      if (p.t <= 0) {
        p.state = 'walk';
        // walk along whichever axis is closest to the current heading
        const hx = Math.sin(p.h), hz = Math.cos(p.h);
        p.d = [0, 1, 2, 3].reduce((best, d) => (DIRS[d][0] * hx + DIRS[d][1] * hz > DIRS[best][0] * hx + DIRS[best][1] * hz ? d : best), 0);
        if (p.rig) playAnim(p.rig, 'walk', 0.2);
      }
    } else {
      const [dx, dz] = DIRS[p.d];
      p.x += dx * p.speed * dt; p.z += dz * p.speed * dt;
      p.h = Math.atan2(dx, dz);
      if (collideCircle(p, 0.3)) p.d = (p.d + 2) % 4;
    }
  }

  // choose who gets full detail
  lodT += dt;
  const detail = settings.q.detail;
  if (lodT > 0.25) {
    lodT = 0;
    for (const p of peds) {
      p.d2 = (p.x - ctx.px) ** 2 + (p.z - ctx.pz) ** 2;
      if (p.state !== 'walk') p.d2 *= 0.3;   // drama gets priority
      if (p.cop) p.d2 *= 0.1;
    }
    const near = new Set([...peds].sort((a, b) => a.d2 - b.d2).slice(0, detail));
    for (const p of peds) {
      if (near.has(p) && !p.rig) acquire(p);
      else if (!near.has(p) && p.rig) release(p);
    }
  }
  for (const p of peds) {
    if (p.rig) {
      p.rig.obj.position.set(p.x, 0, p.z);
      p.rig.obj.rotation.y = p.h;
      p.rig.mixer.update(dt);
      p.vis = true;
    } else p.vis = inView(p.x, p.z, 1.5);
    if (p.vis) blob(p.x, p.z, p.state === 'down' ? 1.6 : 1.0, p.state === 'down' ? 1.6 : 1.0);
  }
  // cops leave when the chase is over
  for (let i = peds.length - 1; i >= 0; i--) {
    const p = peds[i];
    if (p.cop && p.state !== 'down' && (!ctx.copTarget || p.t < 0) && !inView(p.x, p.z, 1)) { release(p); peds.splice(i, 1); }
  }
  // fallen people get cleared away after a while
  for (let i = peds.length - 1; i >= 0; i--) {
    if (peds[i].state === 'down' && peds[i].t <= 0 && !inView(peds[i].x, peds[i].z, 1)) { release(peds[i]); peds.splice(i, 1); }
  }
  drawFar();
}

function knock(p, car, ctx, punched = false) {
  p.state = 'down';
  p.t = 25;
  const s = punched ? 3.5 : Math.max(4, Math.abs(car.speed)) * 0.7;
  const a = Math.atan2(p.x - car.x, p.z - car.z);
  p.kick = [Math.sin(a) * s, Math.cos(a) * s];
  p.h = a + Math.PI;
  if (p.rig) playAnim(p.rig, 'die', 0.08);
  else lodT = 1e9;
  Sfx.play(punched ? (Math.random() < 0.5 ? 'punch' : 'punch2') : 'hit', { vol: 0.9, rate: 0.9 + Math.random() * 0.2 });
  ctx.onKnock?.(p, car, punched);
  // others nearby panic
  for (const o of peds) if (o !== p && Math.hypot(o.x - p.x, o.z - p.z) < 14) scare(o, p.x, p.z);
}

// far people: a few instanced batches with a walking bob
function drawFar() {
  const byKey = new Map();
  for (const p of peds) if (!p.rig && p.vis && p.state !== 'down') { if (!byKey.has(p.key)) byKey.set(p.key, []); byKey.get(p.key).push(p); }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(SCALE, SCALE, SCALE), tmp = new THREE.Matrix4(), Y = new THREE.Vector3(0, 1, 0);
  const now = performance.now();
  for (const key of PEOPLE) {
    const list = byKey.get(key) ?? [];
    let pool = pools.get(key);
    if (!pool || pool[0].instanceMatrix.count < list.length) {
      if (pool) for (const im of pool) { scene.remove(im); im.dispose(); }
      const meshes = [];
      MODELS[key].scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
      pool = meshes.map((o) => {
        const im = new THREE.InstancedMesh(o.geometry, new THREE.MeshStandardMaterial({ map: o.material.map, roughness: 1 }), Math.max(64, list.length * 2));
        im.userData.local = o.matrixWorld.clone();
        im.castShadow = false; im.frustumCulled = false;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        scene.add(im);
        return im;
      });
      pools.set(key, pool);
    }
    list.forEach((p, j) => {
      const bobT = now / (p.state === 'flee' ? 110 : 180) + p.phase;
      v.set(p.x, Math.abs(Math.sin(bobT)) * 0.15, p.z);
      q.setFromAxisAngle(Y, p.h + Math.sin(bobT) * 0.08);
      m.compose(v, q, s);
      for (const im of pool) im.setMatrixAt(j, tmp.multiplyMatrices(m, im.userData.local));
    });
    for (const im of pool) { im.count = list.length; im.instanceMatrix.needsUpdate = true; }
  }
}

export function scareNear(x, z, r = 12) {
  for (const p of peds) if (Math.hypot(p.x - x, p.z - z) < r) scare(p, x, z);
}
