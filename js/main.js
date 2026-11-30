// Open City: boot + main loop.
import * as THREE from './lib/three.bundle.js';
import { CHUNK, WORLD, TILE, settings } from './city/config.js';
import { loadAll } from './city/assets.js';
import { getChunk, inWorld, chunkOf, pickupActive, collectPickup, collideCircle, roadCentre, boxesNear } from './city/world.js';
import { scene, camera, renderer, initRenderer, applyQuality, updateFrustum, chunkInView, cityLayer, shadowLayer,
  beginBlobs, endBlobs, drawCash, placeSun } from './city/gfx.js';
import { cars, syncTraffic, updateCars, drivePlayer, nearestCar, spawnAICar, fwd, wrapAngle } from './city/cars.js';
import { player, peds, syncPeds, updatePeds, spawnFleeing, scareNear } from './city/people.js';
import { initInput, readInput } from './city/input.js';
import { Sfx, haptic } from './core/audio.js';
import { Save } from './core/save.js';
import { onTap, reportError } from './core/tap.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- state
const state = {
  cash: Save.get('cash', 0),
  car: null,               // car the player is driving
  camYaw: 0,
  camDist: 9,
  shake: 0,
  liveKey: '', visKey: '', shadowKey: '',
  live: [], bounds: null,
  dropped: [],             // cash dropped by people
};

// ---------------------------------------------------------------- browser hygiene
['gesturestart', 'gesturechange', 'gestureend'].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
document.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------------------------------------------------------- streaming
function liveBounds(live) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const ch of live) { x0 = Math.min(x0, ch.cx); x1 = Math.max(x1, ch.cx + 1); z0 = Math.min(z0, ch.cz); z1 = Math.max(z1, ch.cz + 1); }
  return { x0: x0 * CHUNK, x1: x1 * CHUNK, z0: z0 * CHUNK, z1: z1 * CHUNK };
}

function stream(px, pz, force = false) {
  const [pcx, pcz] = chunkOf(px, pz);
  const R = settings.q.radius;
  const key = `${pcx},${pcz},${R}`;
  state.syncT = (state.syncT ?? 0) + 1;
  if (key !== state.liveKey || force || state.syncT > 60) {
    state.syncT = 0;
    state.liveKey = key;
    state.live = [];
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      if (inWorld(pcx + dx, pcz + dz)) state.live.push(getChunk(pcx + dx, pcz + dz));
    }
    state.bounds = liveBounds(state.live);
    syncTraffic(state.live, state.bounds, px, pz);
    syncPeds(state.live, state.bounds, px, pz);
    state.visKey = '';
  }
  // shadow casters: only the blocks right around the player
  const skey = `${pcx},${pcz},${settings.q.shadows}`;
  if (skey !== state.shadowKey) {
    state.shadowKey = skey;
    shadowLayer.set(settings.q.shadows ? state.live.filter((c) => Math.abs(c.cx - pcx) <= 1 && Math.abs(c.cz - pcz) <= 1) : []);
  }
  // drawn blocks: only the ones the camera can see
  const vis = state.live.filter(chunkInView);
  const vkey = vis.map((c) => c.k).join('|');
  if (vkey !== state.visKey) { state.visKey = vkey; cityLayer.set(vis); }
}

// ---------------------------------------------------------------- feedback
function toast(msg, ms = 1600) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), ms);
}

function addCash(n) {
  state.cash += n;
  Save.set('cash', state.cash);
  const el = $('cash');
  el.textContent = `$${state.cash.toLocaleString()}`;
  el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
}

const ctx = {
  px: 0, pz: 0, extra: [],
  impact(strength, car) {
    if (strength < 2) return;
    if (strength > 9) { Sfx.play('crash', { vol: 1, rate: 0.9 + Math.random() * 0.2, minGap: 150 }); haptic(40); state.shake = Math.max(state.shake, 0.5); scareNear(car.x, car.z, 18); }
    else if (strength > 4.5) { Sfx.play('crash2', { vol: 0.8, minGap: 150 }); haptic(20); state.shake = Math.max(state.shake, 0.25); }
    else Sfx.play('bump', { vol: 0.6, minGap: 150 });
  },
  honk() {},
  onKnock(p) {
    state.shake = Math.max(state.shake, 0.2);
    if (Math.random() < 0.5) state.dropped.push({ id: `drop${Math.random()}`, x: p.x, z: p.z, value: 5 + Math.floor(Math.random() * 5) * 5, t: 60 });
  },
};

// ---------------------------------------------------------------- enter / exit cars
function enterCar(car) {
  if (car.mode === 'ai') {
    // carjack: the driver jumps out and runs
    const [fx, fz] = fwd(car.h);
    spawnFleeing(car.x - fz * 1.6, car.z + fx * 1.6, player.x, player.z);
    toast('Car stolen!');
  }
  car.mode = 'player';
  car.vx = Math.sin(car.h) * car.speed; car.vz = Math.cos(car.h) * car.speed;
  state.car = car;
  player.setVisible(false);
  document.body.classList.add('in-car');
  Sfx.play('door', { vol: 0.8 });
  haptic(15);
}

function exitCar() {
  const car = state.car;
  if (Math.abs(car.speed) > 9) { toast('Slow down to get out'); return; }
  const [fx, fz] = fwd(car.h);
  // step out on the driver's side, or the other side if blocked
  for (const side of [1, -1]) {
    const p = { x: car.x + fz * 1.6 * side, z: car.z - fx * 1.6 * side };
    collideCircle(p, 0.35);
    if (Math.hypot(p.x - car.x, p.z - car.z) > 1.2) { player.x = p.x; player.z = p.z; break; }
  }
  player.h = car.h;
  car.mode = 'parked';
  state.car = null;
  player.setVisible(true);
  document.body.classList.remove('in-car');
  Sfx.play('doorclose', { vol: 0.8 });
  haptic(15);
}

// ---------------------------------------------------------------- camera
const camPos = new THREE.Vector3();
const lookAt = new THREE.Vector3();
const want = new THREE.Vector3();
let firstFrame = true;

function updateCamera(dt, look) {
  const car = state.car;
  const tx = car ? car.x : player.x, tz = car ? car.z : player.z;
  state.camYaw += look;
  if (car) {
    // swing round behind the car (a finger drag lets you peek)
    const speed = Math.abs(car.speed);
    const behindYaw = car.speed < -1 ? car.h + Math.PI : car.h;
    if (Math.abs(look) < 1e-4) state.camYaw += wrapAngle(behindYaw - state.camYaw) * Math.min(1, dt * (speed > 2 ? 2.6 : 0.8));
    state.camDist += ((11 + speed * 0.22) - state.camDist) * Math.min(1, dt * 2);
  } else {
    state.camDist += (8 - state.camDist) * Math.min(1, dt * 2);
  }
  let dist = state.camDist;
  const height = car ? 6.5 + dist * 0.38 : 7.2;
  // don't let a building get between the camera and the player
  const sx = -Math.sin(state.camYaw), sz = -Math.cos(state.camYaw);
  const boxes = boxesNear(tx + sx * dist / 2, tz + sz * dist / 2, dist);
  for (let t = 1.2; t <= dist; t += 0.4) {
    const x = tx + sx * t, z = tz + sz * t, y = 1.4 + (height - 1.4) * (t / dist);
    if (boxes.some((b) => x > b.x0 - 0.3 && x < b.x1 + 0.3 && z > b.z0 - 0.3 && z < b.z1 + 0.3 && b.h > y)) { dist = Math.max(2.2, t - 0.6); break; }
  }
  want.set(tx + sx * dist, height, tz + sz * dist);
  if (firstFrame) { camPos.copy(want); firstFrame = false; }
  camPos.lerp(want, Math.min(1, dt * 6));
  const lead = car ? Math.min(Math.abs(car.speed) * 0.35, 8) * Math.sign(car.speed) : 0;
  const [fx, fz] = car ? fwd(car.h) : [0, 0];
  lookAt.set(tx + fx * lead, car ? 1 : 1.3, tz + fz * lead);
  camera.position.copy(camPos);
  if (state.shake > 0) {
    camera.position.x += (Math.random() - 0.5) * state.shake;
    camera.position.y += (Math.random() - 0.5) * state.shake;
    state.shake = Math.max(0, state.shake - dt * 1.8);
  }
  camera.lookAt(lookAt);
}

// ---------------------------------------------------------------- minimap
const mm = $('minimap');
const mmx = mm.getContext('2d');
let visiblePickups = [];
function drawMinimap() {
  const W = mm.width, R = W / 2;
  const scale = 1.1;   // px per metre
  const cx = player.x, cz = player.z;
  mmx.save();
  mmx.clearRect(0, 0, W, W);
  mmx.beginPath(); mmx.arc(R, R, R, 0, Math.PI * 2); mmx.clip();
  mmx.fillStyle = '#4b5a46'; mmx.fillRect(0, 0, W, W);
  mmx.translate(R, R);
  mmx.rotate(state.camYaw + Math.PI);          // the map turns with the camera
  mmx.scale(-scale, scale);
  mmx.translate(-cx, -cz);
  const reach = R / scale + CHUNK;
  const [c0x, c0z] = chunkOf(cx - reach, cz - reach), [c1x, c1z] = chunkOf(cx + reach, cz + reach);
  for (let i = c0x; i <= c1x; i++) for (let j = c0z; j <= c1z; j++) {
    if (!inWorld(i, j)) continue;
    mmx.fillStyle = '#9aa3b2';
    mmx.fillRect(i * CHUNK, j * CHUNK, CHUNK, TILE);
    mmx.fillRect(i * CHUNK, j * CHUNK, TILE, CHUNK);
    mmx.fillStyle = getChunk(i, j).downtown ? '#5d6675' : '#6f8a5e';
    mmx.fillRect(i * CHUNK + TILE + 1, j * CHUNK + TILE + 1, CHUNK - TILE - 2, CHUNK - TILE - 2);
  }
  mmx.fillStyle = '#6be38f';
  for (const pk of visiblePickups) { mmx.beginPath(); mmx.arc(pk.x, pk.z, 3.5, 0, Math.PI * 2); mmx.fill(); }
  mmx.restore();
  // player arrow
  const h = state.car ? state.car.h : player.h;
  mmx.save();
  mmx.translate(R, R);
  mmx.rotate(-(h - state.camYaw));
  mmx.fillStyle = '#fff'; mmx.strokeStyle = '#1b2230'; mmx.lineWidth = 3;
  mmx.beginPath(); mmx.moveTo(0, -14); mmx.lineTo(10, 10); mmx.lineTo(0, 5); mmx.lineTo(-10, 10); mmx.closePath();
  mmx.stroke(); mmx.fill();
  mmx.restore();
}

// ---------------------------------------------------------------- pickups
function updatePickups(dt, t) {
  const list = [];
  for (const ch of state.live) for (const pk of ch.pickups) if (pickupActive(pk)) list.push(pk);
  for (let i = state.dropped.length - 1; i >= 0; i--) {
    const d = state.dropped[i];
    d.t -= dt;
    if (d.t <= 0) state.dropped.splice(i, 1); else list.push(d);
  }
  const reach = state.car ? 2.4 : 1.3;
  const got = [];
  for (const pk of list) if (Math.hypot(pk.x - player.x, pk.z - player.z) < reach) got.push(pk);
  for (const pk of got) {
    if (pk.id.startsWith('drop')) state.dropped.splice(state.dropped.indexOf(pk), 1);
    else collectPickup(pk);
    addCash(pk.value);
    Sfx.play('coin', { vol: 0.8, rate: 1 + Math.random() * 0.2 });
    haptic(12);
    toast(`+$${pk.value}`, 900);
  }
  visiblePickups = list.filter((pk) => !got.includes(pk));
  drawCash(visiblePickups, t);
}

// ---------------------------------------------------------------- main loop
let last = performance.now(), hudT = 0, saveT = 0;
function frame(now) {
  try { step(now); } catch (e) { reportError(e); }
  requestAnimationFrame(frame);
}

function step(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const inp = readInput();

  if (state.car) {
    const throttle = inp.gas ? 1 : inp.brake ? -1 : (Math.abs(inp.jy) > 0.25 ? inp.jy : 0);
    drivePlayer(state.car, dt, { throttle, steer: inp.jx, handbrake: inp.hand }, ctx);
    player.x = state.car.x; player.z = state.car.z;
    Sfx.engine(true, Math.min(Math.abs(state.car.speed) / 30, 1), Math.max(0, throttle));
  } else {
    // the stick is relative to the camera
    const fx = Math.sin(state.camYaw), fz = Math.cos(state.camYaw);
    const rx = -Math.cos(state.camYaw), rz = Math.sin(state.camYaw);
    player.update(dt, fx * inp.jy + rx * inp.jx, fz * inp.jy + rz * inp.jx, inp.run);
    // bump into cars instead of walking through them
    for (const c of cars) {
      if (Math.abs(c.x - player.x) > 4 || Math.abs(c.z - player.z) > 4) continue;
      const [cfx, cfz] = fwd(c.h);
      for (const off of [1, -1]) {
        const dx = player.x - (c.x + cfx * off), dz = player.z - (c.z + cfz * off), d = Math.hypot(dx, dz);
        if (d < 1.2 && d > 1e-3) { player.x += (dx / d) * (1.2 - d); player.z += (dz / d) * (1.2 - d); }
      }
    }
    Sfx.engine(false);
  }

  const near = state.car ? null : nearestCar(player.x, player.z, 3.4);
  if (inp.tapped.has('action')) {
    if (state.car) exitCar();
    else if (near) enterCar(near);
  }
  const btn = $('btn-action');
  const label = state.car ? 'Exit' : 'Enter';
  if (btn.textContent !== label) btn.textContent = label;
  btn.classList.toggle('off', !state.car && !near);
  const hint = !state.car && near ? (near.mode === 'ai' ? 'Tap Enter to steal this car' : 'Tap Enter to drive') : '';
  if ($('hint').textContent !== hint) $('hint').textContent = hint;

  ctx.px = player.x; ctx.pz = player.z;
  ctx.extra = state.car ? peds : [...peds, player];

  updateCamera(dt, inp.look);
  updateFrustum();
  stream(player.x, player.z);
  beginBlobs();
  updateCars(dt, ctx);
  updatePeds(dt, { px: player.x, pz: player.z, playerCar: state.car, onKnock: ctx.onKnock });
  updatePickups(dt, now / 1000);
  endBlobs();
  placeSun(player.x, player.z);
  renderer.render(scene, camera);

  hudT += dt;
  if (hudT > 0.1) {
    hudT = 0;
    if (state.car) $('speed').textContent = Math.round(Math.abs(state.car.speed) * 3.6);
    drawMinimap();
  }
  saveT += dt;
  if (saveT > 5) { saveT = 0; Save.set('pos', [Math.round(player.x), Math.round(player.z)]); }
}

// ---------------------------------------------------------------- settings
function setupSettings() {
  const show = () => {
    for (const b of document.querySelectorAll('#seg-quality button')) b.classList.toggle('on', b.dataset.q === settings.quality);
    for (const b of document.querySelectorAll('#seg-sound button')) b.classList.toggle('on', (b.dataset.s === 'off') === Sfx.muted);
  };
  onTap($('btn-settings'), () => { show(); $('settings').classList.remove('hidden'); });
  onTap($('btn-settings-close'), () => $('settings').classList.add('hidden'));
  for (const b of document.querySelectorAll('#seg-quality button')) onTap(b, () => {
    settings.set(b.dataset.q);
    applyQuality();
    state.liveKey = ''; state.shadowKey = '';
    show();
  });
  for (const b of document.querySelectorAll('#seg-sound button')) onTap(b, () => { Sfx.setMuted(b.dataset.s === 'off'); show(); });
}

// ---------------------------------------------------------------- boot
async function boot() {
  initRenderer($('scene'));
  await loadAll((p) => { $('load-fill').style.width = `${Math.round(p * 100)}%`; });

  // start on a sidewalk near downtown (or where you left off), next to a car
  const saved = Save.get('pos');
  let sx = roadCentre(WORLD / 2) + TILE / 2 + 0.9, sz = roadCentre(WORLD / 2) + 8;
  if (saved && saved[0] > 0 && saved[1] > 0 && saved[0] < WORLD * CHUNK && saved[1] < WORLD * CHUNK) { sx = saved[0]; sz = saved[1]; }
  player.init(sx, sz);
  collideCircle(player, 0.35);
  player.h = Math.PI;
  state.camYaw = player.h;
  // a car waiting at the kerb right next to you
  const [pcx, pcz] = chunkOf(player.x, player.z);
  const starter = spawnAICar(pcx, pcz, { key: 'cars/sedan-sports' });
  const road = Math.abs(player.x - roadCentre(Math.round((player.x - TILE / 2) / CHUNK))) < Math.abs(player.z - roadCentre(Math.round((player.z - TILE / 2) / CHUNK)));
  if (road) { starter.x = roadCentre(Math.round((player.x - TILE / 2) / CHUNK)) + 1.25 * Math.sign(player.x - roadCentre(Math.round((player.x - TILE / 2) / CHUNK)) || 1); starter.z = player.z - 2; starter.h = 0; }
  else { starter.z = roadCentre(Math.round((player.z - TILE / 2) / CHUNK)) + 1.25; starter.x = player.x - 2; starter.h = Math.PI / 2; }
  starter.mode = 'parked';
  starter.speed = 0;
  updateCamera(0.016, 0);
  updateFrustum();
  stream(player.x, player.z, true);

  initInput();
  setupSettings();
  $('cash').textContent = `$${state.cash.toLocaleString()}`;
  window.__city = { state, player, cars, peds, settings };

  $('loading').classList.add('fade');
  setTimeout(() => $('loading').classList.add('hidden'), 400);
  toast('Find a car and tap Enter', 2600);
  requestAnimationFrame((t) => { last = t; frame(t); });
}

boot().catch((e) => { reportError(e); $('load-text').textContent = `Couldn't load: ${e.message}`; });

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
