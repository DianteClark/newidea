// Every vehicle in the city: AI traffic, the player's car and abandoned cars.
// Drawn in instanced batches; AI follows lanes and turns with smooth curves.
import * as THREE from '../lib/three.bundle.js';
import { TILE, CHUNK, WORLD, LANE, DIRS, ROAD_HALF, settings } from './config.js';
import { MODELS, CAR_TYPES, TRAFFIC_TYPES, CAR_STATS } from './assets.js';
import { scene, inView, blob } from './gfx.js';
import { collideCircle, roadCentre, lightState } from './world.js';
import { Sfx, haptic } from '../core/audio.js';
import { emitSmoke, emitFire, explosion } from './fx.js';

let nextId = 1;
export const cars = [];

const fwd = (h) => [Math.sin(h), Math.cos(h)];
const right = (h) => [-Math.cos(h), Math.sin(h)];
const laneOff = (d) => [-DIRS[d][1] * LANE, DIRS[d][0] * LANE];   // drive on the right
const dirHeading = (d) => Math.atan2(DIRS[d][0], DIRS[d][1]);
const wrapAngle = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

// ---------------------------------------------------------------- spawning
export function spawnAICar(cx, cz, { key, along } = {}) {
  const vertical = Math.random() < 0.5;
  const d = vertical ? (Math.random() < 0.5 ? 0 : 2) : (Math.random() < 0.5 ? 1 : 3);
  const [ox, oz] = laneOff(d);
  const t = along ?? (TILE + 2 + Math.random() * (CHUNK - TILE - 9));
  const x = vertical ? roadCentre(cx) + ox : cx * CHUNK + t;
  const z = vertical ? cz * CHUNK + t : roadCentre(cz) + oz;
  const car = {
    id: nextId++, key: key ?? TRAFFIC_TYPES[Math.floor(Math.random() * TRAFFIC_TYPES.length)],
    x, z, h: dirHeading(d), speed: 0, vx: 0, vz: 0, wheel: 0, steer: 0,
    mode: 'ai', maxSpeed: 8 + Math.random() * 5, ai: { d, state: 'drive' }, hp: 100,
  };
  cars.push(car);
  return car;
}

export function removeCar(car) {
  const i = cars.indexOf(car);
  if (i >= 0) cars.splice(i, 1);
}

// Keep the right number of cars around the player; new ones appear out of sight
export function syncTraffic(live, bounds, px, pz) {
  const want = live.length * settings.q.cars;
  for (let i = cars.length - 1; i >= 0; i--) {
    const c = cars[i];
    if (c.mode === 'player') continue;
    if (c.owned && Math.hypot(c.x - px, c.z - pz) < 260) continue;
    const out = c.x < bounds.x0 - 10 || c.x > bounds.x1 + 10 || c.z < bounds.z0 - 10 || c.z > bounds.z1 + 10;
    const stale = c.mode === 'ai' && (c.stallT ?? 0) > 20 && !inView(c.x, c.z, 3);
    if (out || stale) cars.splice(i, 1);
  }
  let tries = 0;
  while (cars.filter((c) => c.mode === 'ai').length < want && tries++ < want * 3) {
    const ch = live[Math.floor(Math.random() * live.length)];
    const c = spawnAICar(ch.cx, ch.cz);
    const d = Math.hypot(c.x - px, c.z - pz);
    if (d < 30 || (d < 75 && inView(c.x, c.z, 3)) || hitsCar(c)) removeCar(c);
  }
}

function hitsCar(c) {
  return cars.some((o) => o !== c && Math.abs(o.x - c.x) < 7 && Math.abs(o.z - c.z) < 7);
}

// ---------------------------------------------------------------- spatial hash for nearby checks
const CELL = 10;
let grid = new Map();
function buildGrid(extra) {
  grid = new Map();
  const add = (o) => {
    const k = `${Math.floor(o.x / CELL)},${Math.floor(o.z / CELL)}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(o);
  };
  for (const c of cars) add(c);
  for (const o of extra) add(o);
}
export function nearby(x, z, r) {
  const out = [];
  const c0x = Math.floor((x - r) / CELL), c1x = Math.floor((x + r) / CELL);
  const c0z = Math.floor((z - r) / CELL), c1z = Math.floor((z + r) / CELL);
  for (let i = c0x; i <= c1x; i++) for (let j = c0z; j <= c1z; j++) {
    const l = grid.get(`${i},${j}`);
    if (l) out.push(...l);
  }
  return out;
}

// ---------------------------------------------------------------- AI driving
function nextIntersection(c) {
  const d = c.ai.d;
  const ix = Math.round((c.x - TILE / 2) / CHUNK), iz = Math.round((c.z - TILE / 2) / CHUNK);
  let nx = ix, nz = iz;
  if (d === 0) nz = Math.floor((c.z - TILE / 2) / CHUNK) + 1;
  if (d === 2) nz = Math.ceil((c.z - TILE / 2) / CHUNK) - 1;
  if (d === 1) nx = Math.floor((c.x - TILE / 2) / CHUNK) + 1;
  if (d === 3) nx = Math.ceil((c.x - TILE / 2) / CHUNK) - 1;
  return { ix: nx, iz: nz, x: roadCentre(nx), z: roadCentre(nz) };
}

function chooseTurn(c, I) {
  const d = c.ai.d;
  const ok = (nd) => {
    const [dx, dz] = DIRS[nd];
    const tx = I.ix + dx, tz = I.iz + dz;
    return tx >= 0 && tz >= 0 && tx < WORLD && tz < WORLD;
  };
  const options = [];
  if (ok(d)) options.push(d, d);                 // straight is twice as likely
  if (ok((d + 1) % 4)) options.push((d + 1) % 4);
  if (ok((d + 3) % 4)) options.push((d + 3) % 4);
  if (!options.length) options.push((d + 2) % 4);
  return options[Math.floor(Math.random() * options.length)];
}

function bez(a, c, b, t) {
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
}

const APPROACH = ROAD_HALF + 1.6;     // stop line distance from the intersection centre
const axisOf = (d) => (d % 2 === 0 ? 'ns' : 'ew');
const isLeft = (d, nd) => nd === (d + 1) % 4;   // driving on the right: +z facing, left is +x

// Is anything in my lane (or on my path) within `range` ahead? Returns distance or Infinity.
function blockedAhead(c, range, ignore) {
  const [fx, fz] = fwd(c.h);
  let best = Infinity;
  for (const o of nearby(c.x + fx * range / 2, c.z + fz * range / 2, range)) {
    if (o === c || o.down || o === ignore || o.state === 'down') continue;
    const dx = o.x - c.x, dz = o.z - c.z;
    const ahead = dx * fx + dz * fz;
    if (ahead < 0.3 || ahead > range) continue;
    const side = Math.abs(dx * fz - dz * fx);
    const width = o.isPed ? 1.1 : (c.ai.state === 'turn' ? 1.5 : 1.25);
    if (side > width) continue;
    // ignore cars driving the other way that are side by side (oncoming lane)
    if (!o.isPed && !o.isPlayer && o.h !== undefined && Math.cos(o.h - c.h) < -0.5 && side > 0.8) continue;
    if (ahead < best) { best = ahead; c.blocker = o; }
  }
  return best;
}

// Before turning left, wait for oncoming cars close to the crossing
function oncomingNear(c, I) {
  const od = (c.ai.d + 2) % 4;
  for (const o of nearby(I.x, I.z, 16)) {
    if (o === c || o.mode !== 'ai' || o.ai.d !== od || o.ai.state !== 'drive' || o.speed < 1) continue;
    const dist = Math.hypot(o.x - I.x, o.z - I.z);
    if (dist < 15) return true;
  }
  return false;
}

// Is there room on the far side of the crossing? (don't block the box)
function exitClear(I, nd) {
  const [nx, nz] = DIRS[nd];
  const [ox, oz] = laneOff(nd);
  const ex = I.x + nx * (APPROACH + 3) + ox, ez = I.z + nz * (APPROACH + 3) + oz;
  for (const o of nearby(ex, ez, 5)) {
    if (o.isPed || o.isPlayer) continue;
    if (Math.hypot(o.x - ex, o.z - ez) < 4.2 && (o.speed ?? 0) < 2) return false;
  }
  return true;
}

function driveAI(c, dt, sim, ctx) {
  const ai = c.ai;
  let desired = ai.state === 'turn' ? Math.min(c.maxSpeed, ai.nd === ai.d ? c.maxSpeed : 6) : c.maxSpeed;
  if (c.bumped > 0) { c.bumped -= dt; desired = 0; }
  const I = ai.I ?? (ai.I = nextIntersection(c));
  const [dx, dz] = DIRS[ai.d];
  const [ox, oz] = laneOff(ai.d);
  const A = [I.x - dx * APPROACH + ox, I.z - dz * APPROACH + oz];
  const remain = ai.state === 'drive' ? (A[0] - c.x) * dx + (A[1] - c.z) * dz : 0;

  if (sim) {
    // keep a gap to whatever is ahead in my lane
    c.blocker = null;
    const gap = blockedAhead(c, 11, c.bypassT > 0 ? c.bypassOf : null);
    if (gap < Infinity) desired = Math.min(desired, Math.max(0, (gap - 4.2) * 1.6));
    // traffic lights + yielding at the stop line
    if (ai.state === 'drive' && remain < 14) {
      if (!ai.nd) ai.nd = chooseTurn(c, I);
      const light = lightState(I.ix, I.iz, axisOf(ai.d), ctx.time ?? 0);
      const committed = remain < 1.2 && c.speed > 4;   // too close to stop safely
      let stop = false;
      if (light !== 'green' && !committed) stop = true;
      if (!stop && remain < 3 && !exitClear(I, ai.nd)) stop = true;
      if (!stop && remain < 3 && isLeft(ai.d, ai.nd) && oncomingNear(c, I)) stop = true;
      if (stop) desired = Math.min(desired, Math.max(0, (remain - 0.3) * 1.4));
    }
    // stuck behind something that isn't going anywhere: pass it using the other lane
    const b = c.blocker;
    if (b && !b.isPed && (b.speed ?? 0) < 0.5 && b.mode !== 'ai' && c.speed < 0.5) {
      c.waitT = (c.waitT ?? 0) + dt;
      if (c.waitT > 2.5 && ai.state === 'drive') { c.bypassT = 3.2; c.bypassOf = b; c.waitT = 0; }
    } else c.waitT = 0;
  } else if (ai.state === 'drive' && remain < 1 && lightState(I.ix, I.iz, axisOf(ai.d), ctx.time ?? 0) !== 'green') {
    desired = 0;
  }
  // long stalls far from the player get cleaned up by the spawner
  if (c.speed < 0.2) c.stallT = (c.stallT ?? 0) + dt; else c.stallT = 0;

  const acc = desired > c.speed ? 5 : 12;
  c.speed += Math.sign(desired - c.speed) * Math.min(Math.abs(desired - c.speed), acc * dt);
  const step = c.speed * dt;
  if (c.bypassT > 0) c.bypassT -= dt;
  if (step <= 0) return;

  if (ai.state === 'drive') {
    // stay on the lane line (shifted into the other lane while passing)
    const shift = c.bypassT > 0 ? Math.min(1, c.bypassT, 3.2 - c.bypassT) * 2 * LANE : 0;
    const lx = A[0] - ox / LANE * shift, lz = A[1] - oz / LANE * shift;
    if (dx) c.z += (lz - c.z) * Math.min(1, dt * 6); else c.x += (lx - c.x) * Math.min(1, dt * 6);
    if (remain > step) {
      c.x += dx * step; c.z += dz * step;
      c.h = dirHeading(ai.d);
      c.steer *= 0.8;
    } else {
      c.x = A[0]; c.z = A[1];
      const nd = ai.nd ?? chooseTurn(c, I);
      const [nx, nz] = DIRS[nd];
      const [nox, noz] = laneOff(nd);
      const B = [I.x + nx * APPROACH + nox, I.z + nz * APPROACH + noz];
      let C;
      if (nd === ai.d) C = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
      else if (nd === (ai.d + 2) % 4) C = [I.x + dx * 3, I.z + dz * 3];
      else C = dx ? [B[0], A[1]] : [A[0], B[1]];
      const len = Math.hypot(C[0] - A[0], C[1] - A[1]) + Math.hypot(B[0] - C[0], B[1] - C[1]);
      Object.assign(ai, { state: 'turn', A, B, C, t: 0, len: len * 0.9, nd });
    }
  } else if (ai.state === 'turn') {
    ai.t = Math.min(1, ai.t + step / ai.len);
    const p = bez(ai.A, ai.C, ai.B, ai.t);
    const q = bez(ai.A, ai.C, ai.B, Math.min(1, ai.t + 0.02));
    const nh = Math.atan2(q[0] - p[0], q[1] - p[1]);
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-4) {
      c.steer = THREE.MathUtils.clamp(wrapAngle(nh - c.h) * 8, -0.6, 0.6);
      c.h = nh;
    }
    c.x = p[0]; c.z = p[1];
    if (ai.t >= 1) { ai.d = ai.nd; ai.state = 'drive'; ai.I = null; ai.nd = null; }
  }
  c.wheel += step * 2.4;
}

// ---------------------------------------------------------------- driving physics (player + police)
export function drivePlayer(c, dt, input, ctx) { return driveCar(c, dt, input, ctx); }
export function driveCar(c, dt, input, ctx) {
  if (c.burnT !== undefined) input = { throttle: 0, steer: 0, handbrake: true };
  const [fx, fz] = fwd(c.h), [rx, rz] = right(c.h);
  let vF = c.vx * fx + c.vz * fz;
  let vR = c.vx * rx + c.vz * rz;
  const st = CAR_STATS[c.key] ?? CAR_STATS['cars/sedan'];
  const MAXF = c.mode === 'police' ? 31 : st.top, MAXR = 10;
  const t = input.throttle;
  if (t > 0) vF += 17 * st.acc * t * Math.max(0.15, 1 - vF / MAXF) * dt;
  else if (t < 0) {
    if (vF > 0.5) vF -= 30 * -t * dt;                        // brake
    else vF = Math.max(-MAXR, vF - 10 * -t * dt);            // reverse
  }
  vF -= vF * 0.22 * dt + Math.sign(vF) * Math.min(Math.abs(vF), (t === 0 ? 2.2 : 0.4) * dt);
  const grip = input.handbrake ? 1.4 : 8.5 * st.grip;
  vR *= Math.exp(-grip * dt);
  if (input.handbrake) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 6 * dt);

  const speedFactor = THREE.MathUtils.clamp(vF / 5, -1, 1);
  const rate = 2.5 * (1 - 0.42 * Math.min(Math.abs(vF) / 30, 1)) * (input.handbrake ? 1.45 : 1);
  c.steer += (input.steer - c.steer) * Math.min(1, dt * 10);
  c.h -= c.steer * rate * speedFactor * dt;

  const [nfx, nfz] = fwd(c.h), [nrx, nrz] = right(c.h);
  c.vx = nfx * vF + nrx * vR;
  c.vz = nfz * vF + nrz * vR;
  c.x += c.vx * dt; c.z += c.vz * dt;
  c.speed = vF;
  c.wheel += vF * dt * 2.4;
  c.drift = Math.abs(vR);

  // buildings: test a front and back circle
  for (const off of [1.0, -1.0]) {
    const p = { x: c.x + nfx * off, z: c.z + nfz * off };
    const hit = collideCircle(p, 0.85);
    if (!hit) continue;
    c.x += p.x - (c.x + nfx * off); c.z += p.z - (c.z + nfz * off);
    const vn = c.vx * hit.nx + c.vz * hit.nz;
    if (vn < 0) {
      c.vx -= 1.35 * vn * hit.nx; c.vz -= 1.35 * vn * hit.nz;
      c.vx *= 0.8; c.vz *= 0.8;
      ctx.impact(-vn, c, null);
    }
  }
  // other cars
  for (const o of nearby(c.x, c.z, 5)) {
    if (o === c || o.isPed || o.isPlayer || o.wreckOnly) continue;
    for (const a of [1.0, -1.0]) for (const b of [1.0, -1.0]) {
      const [ofx, ofz] = fwd(o.h);
      const ax = c.x + nfx * a, az = c.z + nfz * a, bx = o.x + ofx * b, bz = o.z + ofz * b;
      const dx = ax - bx, dz = az - bz, d = Math.hypot(dx, dz);
      if (d > 1.65 || d < 1e-4) continue;
      const nx = dx / d, nz = dz / d, push = (1.65 - d) / 2;
      c.x += nx * push; c.z += nz * push;
      o.x -= nx * push; o.z -= nz * push;
      const vn = c.vx * nx + c.vz * nz;
      if (vn < 0) {
        c.vx -= 1.4 * vn * nx; c.vz -= 1.4 * vn * nz;
        c.vx *= 0.85; c.vz *= 0.85;
        if (o.mode === 'ai') { o.bumped = 2.5; o.speed = 0; if (-vn > 6) { o.ai.state = 'drive'; o.ai.I = null; } }
        if (o.mode === 'parked' || o.mode === 'wreck' || o.mode === 'police' || o.mode === 'player') { o.vx = (o.vx ?? 0) - vn * nx * 0.5; o.vz = (o.vz ?? 0) - vn * nz * 0.5; }
        ctx.impact(-vn, c, o);
      }
    }
  }
}

// ---------------------------------------------------------------- damage
export function damageCar(c, amount, ctx) {
  if (c.mode === 'wreck' || amount <= 0) return;
  c.hp -= amount;
  if (c.hp <= 0 && c.burnT === undefined) {
    c.hp = 0;
    c.burnT = c.mode === 'player' ? 4 : 2.5 + Math.random() * 2;   // burns, then blows
    ctx.onBurning?.(c);
  }
}

function explode(c, ctx) {
  c.mode = 'wreck';
  c.wreck = true;
  c.burnT = undefined;
  c.speed = 0;
  c.wreckT = 40;
  explosion(c.x, c.z);
  Sfx.play('explode', { vol: 1 });
  Sfx.play('explode_low', { vol: 1 });
  ctx.onExplode?.(c);
  // the blast hurts nearby cars too (chain reactions)
  for (const o of cars) {
    if (o === c || o.mode === 'wreck') continue;
    const d = Math.hypot(o.x - c.x, o.z - c.z);
    if (d < 7) {
      damageCar(o, (7 - d) * 14, ctx);
      const k = (7 - d) * 1.6 / Math.max(d, 0.5);
      o.vx = (o.vx ?? 0) + (o.x - c.x) * k; o.vz = (o.vz ?? 0) + (o.z - c.z) * k;
      if (o.mode === 'ai') { o.mode = 'parked'; o.vx = (o.x - c.x) * k; o.vz = (o.z - c.z) * k; }
    }
  }
}

function burnAndSmoke(c, dt, ctx) {
  if (c.mode === 'wreck') {
    c.wreckT -= dt;
    if (Math.random() < dt * 4 && inView(c.x, c.z, 3)) emitSmoke(c.x, 1.2, c.z, true);
    return;
  }
  if (c.burnT !== undefined) {
    c.burnT -= dt;
    if (inView(c.x, c.z, 3)) {
      for (let i = 0; i < 3; i++) emitFire(c.x + Math.sin(c.h) * 1.1, 1, c.z + Math.cos(c.h) * 1.1);
      if (Math.random() < dt * 14) emitSmoke(c.x, 1.6, c.z, true);
    }
    if (Math.random() < dt * 2) Sfx.play('fire', { vol: 0.35, minGap: 400 });
    if (c.burnT <= 0) explode(c, ctx);
    return;
  }
  if (c.hp < 45 && inView(c.x, c.z, 3) && Math.random() < dt * (c.hp < 20 ? 14 : 6)) {
    emitSmoke(c.x + Math.sin(c.h) * 1.2, 1.1, c.z + Math.cos(c.h) * 1.2, c.hp < 20);
  }
}

// ---------------------------------------------------------------- police pursuit
function drivePolice(c, dt, ctx) {
  const t = ctx.target;
  if (!t) { driveCar(c, dt, { throttle: -0.3, steer: 0, handbrake: false }, ctx); return; }
  // aim slightly ahead of a moving target
  const tx = t.x + (t.vx ?? 0) * 0.6, tz = t.z + (t.vz ?? 0) * 0.6;
  const dx = tx - c.x, dz = tz - c.z, dist = Math.hypot(dx, dz);
  const diff = wrapAngle(Math.atan2(dx, dz) - c.h);
  let steer = THREE.MathUtils.clamp(-diff * 2.4, -1, 1);
  let throttle = dist > 14 ? 1 : dist > 6 ? 0.55 : (t.onFoot ? -0.6 : 0.35);
  if (Math.abs(diff) > 2.2 && dist < 18) { throttle = -0.8; steer = -steer; }   // back up and turn round
  // unstick: if pushing but not moving, reverse for a moment
  c.stuck = (c.stuck ?? 0);
  if (throttle > 0.3 && Math.abs(c.speed) < 1.2) c.stuck += dt; else c.stuck = Math.max(0, c.stuck - dt * 2);
  if (c.reverseT > 0) { c.reverseT -= dt; throttle = -1; steer = -steer; }
  else if (c.stuck > 1.1) { c.reverseT = 0.9; c.stuck = 0; }
  driveCar(c, dt, { throttle, steer, handbrake: Math.abs(diff) > 1.2 && Math.abs(c.speed) > 12 }, ctx);
}

export function spawnPolice(x, z, h) {
  const car = {
    id: nextId++, key: 'cars/police', x, z, h, speed: 0, vx: 0, vz: 0, wheel: 0, steer: 0,
    mode: 'police', maxSpeed: 30, hp: 100,
  };
  cars.push(car);
  return car;
}

// Abandoned cars roll to a stop
function coast(c, dt) {
  const s = Math.hypot(c.vx, c.vz);
  if (s < 0.05) { c.vx = c.vz = 0; c.speed = 0; return; }
  const k = Math.max(0, 1 - dt * 1.8);
  c.vx *= k; c.vz *= k;
  c.x += c.vx * dt; c.z += c.vz * dt;
  collideCircle(c, 1.2);
  c.wheel += s * dt * 2.4;
}

// ---------------------------------------------------------------- update + draw
export function updateCars(dt, ctx) {
  buildGrid(ctx.extra);
  for (const c of [...cars]) {
    if (c.mode === 'ai') {
      const sim = Math.abs(c.x - ctx.px) + Math.abs(c.z - ctx.pz) < 80;
      driveAI(c, dt, sim, ctx);
    } else if (c.mode === 'police') drivePolice(c, dt, ctx);
    else if (c.mode === 'parked' || c.mode === 'wreck') coast(c, dt);
    burnAndSmoke(c, dt, ctx);
  }
  // old wrecks get towed (out of sight)
  for (let i = cars.length - 1; i >= 0; i--) if (cars[i].mode === 'wreck' && cars[i].wreckT < 0 && !inView(cars[i].x, cars[i].z, 3)) cars.splice(i, 1);
  drawCars(ctx.time ?? 0);
}

const pools = new Map();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
const _w = new THREE.Matrix4(), _t = new THREE.Matrix4(), _r = new THREE.Matrix4(), _p = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
const lightGeo = new THREE.BoxGeometry(0.32, 0.14, 0.22);
const lightRed = new THREE.InstancedMesh(lightGeo, new THREE.MeshBasicMaterial({ color: 0xff2a2a }), 32);
const lightBlue = new THREE.InstancedMesh(lightGeo, new THREE.MeshBasicMaterial({ color: 0x2a7bff }), 32);
for (const l of [lightRed, lightBlue]) { l.frustumCulled = false; l.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(l); }

function drawCars(time) {
  const byKey = new Map();
  let nr = 0, nb = 0;
  for (const c of cars) {
    if (!inView(c.x, c.z, 3)) continue;
    blob(c.x, c.z, 2.3, 4.1, c.h);
    const k = c.wreck ? `${c.key}#wreck` : c.key;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(c);
    // flashing light bar on police cars
    if (c.key === 'cars/police' && !c.wreck && (c.mode === 'police' || c.sirenOn)) {
      const flip = Math.floor(time * 6 + c.id) % 2 === 0;
      const [fx, fz] = fwd(c.h), [rx, rz] = right(c.h);
      for (const side of [-1, 1]) {
        const red = (side < 0) === flip;
        const bright = 1.0;
        _m.compose(_v.set(c.x + rx * 0.28 * side - fx * 0.05, 1.42, c.z + rz * 0.28 * side - fz * 0.05), _q.setFromAxisAngle(Y, c.h), _p.set(bright, red ? 1.4 : 1, 1));
        if (red) { if (nr < 32) lightRed.setMatrixAt(nr++, _m); } else if (nb < 32) lightBlue.setMatrixAt(nb++, _m);
      }
    }
  }
  lightRed.count = nr; lightBlue.count = nb;
  lightRed.instanceMatrix.needsUpdate = lightBlue.instanceMatrix.needsUpdate = true;
  for (const key of [...CAR_TYPES, ...CAR_TYPES.map((k) => `${k}#wreck`)]) {
    const list = byKey.get(key) ?? [];
    let pool = pools.get(key);
    if (!pool && !list.length) continue;
    const base = key.split('#')[0], wreck = key.endsWith('#wreck');
    if (!pool || pool[0].instanceMatrix.count < list.length) {
      if (pool) for (const im of pool) { scene.remove(im); im.dispose(); }
      pool = MODELS[base].parts.map((p) => {
        let mat = p.material;
        if (wreck) { mat = p.material.clone(); mat.color.multiplyScalar(0.22); }
        const im = new THREE.InstancedMesh(p.geometry, mat, Math.max(wreck ? 8 : 24, list.length * 2));
        im.castShadow = false; im.receiveShadow = true; im.frustumCulled = false;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        scene.add(im);
        return im;
      });
      pools.set(key, pool);
    }
    list.forEach((c, j) => {
      _m.compose(_v.set(c.x, 0, c.z), _q.setFromAxisAngle(Y, c.h + (c.lean ?? 0) * 0), ONE);
      MODELS[base].parts.forEach((p, i) => {
        if (p.wheel) {
          _p.setFromMatrixPosition(p.matrix);
          _w.makeTranslation(_p.x, _p.y, _p.z);
          if (p.front) _w.multiply(_r.makeRotationY(-c.steer * 0.55));
          _w.multiply(_r.makeRotationX(c.wheel)).multiply(_t.makeTranslation(-_p.x, -_p.y, -_p.z));
          pool[i].setMatrixAt(j, _t.multiplyMatrices(_m, _w).multiply(p.matrix));
        } else pool[i].setMatrixAt(j, _t.multiplyMatrices(_m, p.matrix));
      });
    });
    for (const im of pool) { im.count = list.length; im.instanceMatrix.needsUpdate = true; }
  }
}

export function nearestCar(x, z, maxD = 3.6) {
  let best = null, bd = maxD;
  for (const c of cars) {
    const d = Math.hypot(c.x - x, c.z - z);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}

export { fwd, right, wrapAngle };
