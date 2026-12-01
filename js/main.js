// Open City: boot + main loop.
import * as THREE from './lib/three.bundle.js';
import { CHUNK, WORLD, TILE, LANE, SIDEWALK, settings } from './city/config.js';
import { loadAll } from './city/assets.js';
import { getChunk, inWorld, chunkOf, pickupActive, collectPickup, collideCircle, roadCentre, boxesNear, lightState } from './city/world.js';
import { scene, camera, renderer, initRenderer, applyQuality, updateFrustum, chunkInView, cityLayer, shadowLayer,
  beginBlobs, endBlobs, drawCash, placeSun, drawSignals } from './city/gfx.js';
import { cars, syncTraffic, updateCars, drivePlayer, nearestCar, spawnAICar, fwd, wrapAngle, damageCar } from './city/cars.js';
import { player, peds, syncPeds, updatePeds, spawnFleeing, scareNear, punchAt } from './city/people.js';
import { wanted } from './city/wanted.js';
import { updateFx, sparks } from './city/fx.js';
import { PLACES, DEALER_STOCK, GARAGE_SLOTS, econ } from './city/economy.js';
import { jobs, fmt } from './city/jobs.js';
import { showMarkers } from './city/markers.js';
import { CAR_STATS } from './city/assets.js';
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
  health: 100,
  hurtT: 0,                // time since last damage
  dead: false,
};

// Where you wake up after being wasted / busted
const HOSPITAL = { x: roadCentre(WORLD / 2 - 6) + SIDEWALK, z: roadCentre(WORLD / 2 + 5) + 12, label: 'H' };
const POLICE_HQ = { x: roadCentre(WORLD / 2 + 5) + SIDEWALK, z: roadCentre(WORLD / 2 - 5) + 12, label: 'P' };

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
  state.visible = vis;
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
  impact(strength, car, other) {
    if (strength < 2) return;
    const dmg = Math.max(0, strength - 3) * 4.5;
    damageCar(car, dmg, ctx);
    if (other) damageCar(other, dmg, ctx);
    const mine = car === state.car || other === state.car;
    if (mine && strength > 3) sparks(other ? (car.x + other.x) / 2 : car.x, 0.8, other ? (car.z + other.z) / 2 : car.z, Math.min(20, strength * 1.5));
    // ramming a police car is a crime
    if (mine && other && (other.key === 'cars/police' || car.key === 'cars/police') && strength > 4 && wanted.stars < 2 && (other === state.car ? car : other).mode !== 'police') {
      if (wanted.crime(1)) toast('Assaulting a police car!');
    }
    if (!mine) return;
    if (strength > 9) { Sfx.play('crash', { vol: 1, rate: 0.9 + Math.random() * 0.2, minGap: 150 }); haptic(40); state.shake = Math.max(state.shake, 0.5); scareNear(car.x, car.z, 18); }
    else if (strength > 4.5) { Sfx.play('crash2', { vol: 0.8, minGap: 150 }); haptic(20); state.shake = Math.max(state.shake, 0.25); }
    else Sfx.play('bump', { vol: 0.6, minGap: 150 });
  },
  honk() {},
  onKnock(p, car, punched) {
    state.shake = Math.max(state.shake, punched ? 0.12 : 0.2);
    if (Math.random() < (punched ? 0.35 : 0.5)) state.dropped.push({ id: `drop${Math.random()}`, x: p.x, z: p.z, value: 5 + Math.floor(Math.random() * 5) * 5, t: 60 });
    const amount = p.cop ? (punched ? 1.5 : 2) : (punched ? 0.4 : 1);
    if (wanted.crime(amount)) toast(p.cop ? 'Assaulting an officer!' : 'The police are after you!');
  },
  onBurning(car) {
    if (car === state.car) toast('Your car is on fire — get out!', 2200);
  },
  onExplode(car) {
    const d = Math.hypot(car.x - player.x, car.z - player.z);
    state.shake = Math.max(state.shake, d < 30 ? 1.2 - d / 30 : 0);
    haptic(d < 20 ? [50, 30, 80] : 20);
    scareNear(car.x, car.z, 25);
    if (car === state.car) { hurt(999, car.x, car.z); return; }
    if (!state.car && d < 7) hurt((7 - d) * 28, car.x, car.z, true);
    if (car.lastHitByPlayer || d < 12) if (wanted.crime(1)) toast('Explosion! Police incoming');
  },
  onCopContact(cop, dt) { if (!state.car && !state.dead) wanted.copContact(dt, player.speed); },
};

// ---------------------------------------------------------------- enter / exit cars
function enterCar(car) {
  if (car.mode === 'wreck') { toast('This car is wrecked'); return; }
  if (car.burnT !== undefined) { toast('Too hot — it\'s on fire!'); return; }
  if (car.mode === 'police') { toast('Not while it\'s chasing you'); return; }
  if (car.mode === 'ai') {
    // carjack: the driver jumps out and runs
    const [fx, fz] = fwd(car.h);
    spawnFleeing(car.x - fz * 1.6, car.z + fx * 1.6, player.x, player.z);
    toast('Car stolen!');
    wanted.crime(0.5);
  }
  car.mode = 'player';
  car.vx = Math.sin(car.h) * car.speed; car.vz = Math.cos(car.h) * car.speed;
  state.car = car;
  player.setVisible(false);
  document.body.classList.add('in-car');
  Sfx.play('door', { vol: 0.8 });
  haptic(15);
}

function exitCar(force = false) {
  const car = state.car;
  if (!force && Math.abs(car.speed) > 9 && car.burnT === undefined) { toast('Slow down to get out'); return; }
  if (jobs.active && jobs.active.type !== 'race') { jobs.cancel(); toast('Job cancelled', 1500); }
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

// ---------------------------------------------------------------- money places, jobs, menus
function spawnParked(key, x, z, h) {
  const [cx, cz] = chunkOf(x, z);
  const c = spawnAICar(cx, cz, { key });
  Object.assign(c, { x, z, h, mode: 'parked', speed: 0, vx: 0, vz: 0, owned: true });
  // nudge any car already sitting there out of the way
  for (const o of cars) if (o !== c && Math.hypot(o.x - x, o.z - z) < 4 && o.mode !== 'player') { o.x += 6; }
  return c;
}

function closeMenu() { $('menu').classList.add('hidden'); }
function openMenu(title, sub, rows) {
  $('menu-title').textContent = title;
  $('menu-sub').textContent = sub ?? '';
  const list = $('menu-list');
  list.innerHTML = '';
  for (const r of rows) {
    const row = document.createElement('div');
    row.className = 'mrow';
    row.innerHTML = `<div class="info"><b>${r.name}</b><small>${r.small ?? ''}</small></div>`;
    if (r.button) {
      const b = document.createElement('button');
      b.textContent = r.button;
      b.disabled = !!r.disabled;
      onTap(b, () => r.onClick());
      row.appendChild(b);
    }
    list.appendChild(row);
  }
  $('menu').classList.remove('hidden');
}

const bar = (v) => `<span class="statbar"><i style="width:${Math.round(v * 100)}%"></i></span>`;
function dealerMenu(place) {
  openMenu('Car Dealership', `You have $${state.cash.toLocaleString()}. Bought cars wait outside — store them in your garage (G) to keep them.`,
    DEALER_STOCK.map((car) => ({
      name: car.name,
      small: `$${car.price.toLocaleString()} · speed${bar((car.top - 20) / 30)} grip${bar((car.grip - 0.7) / 0.8)}`,
      button: state.cash >= car.price ? 'Buy' : 'Need $',
      disabled: state.cash < car.price,
      onClick() {
        addCash(-car.price);
        spawnParked(car.key, place.x, place.z + 6, Math.PI);
        Sfx.play('coin', { vol: 1, rate: 0.8 });
        toast(`Bought a ${car.name}! It's waiting outside`, 2200);
        closeMenu();
      },
    })));
}

function garageMenu(place) {
  const rows = econ.garage.map((key, i) => ({
    name: CAR_STATS[key]?.name ?? key,
    small: 'Stored',
    button: 'Take out',
    onClick() {
      const k = econ.takeCar(i);
      spawnParked(k, place.x, place.z + 6, Math.PI);
      toast(`Your ${CAR_STATS[k]?.name ?? 'car'} is ready`, 1800);
      closeMenu();
    },
  }));
  if (!rows.length) rows.push({ name: 'Garage is empty', small: 'Drive a car into the blue G marker to store it here.' });
  openMenu('Garage', `${econ.garage.length} of ${GARAGE_SLOTS} spaces used`, rows);
}

function propertyMenu(place) {
  const owned = econ.owned.includes(place.id);
  openMenu(place.name, owned ? 'You own this business.' : 'Businesses pay you every minute, and half rate while you are away (up to 8 hours).', [{
    name: owned ? 'Owned' : `$${place.price.toLocaleString()}`,
    small: `Earns $${place.income}/min`,
    button: owned ? null : (state.cash >= place.price ? 'Buy' : 'Need $'),
    disabled: state.cash < place.price,
    onClick() {
      addCash(-place.price);
      econ.buyProperty(place.id);
      Sfx.play('win', { vol: 0.8 });
      toast(`You bought ${place.name}! +$${place.income}/min`, 2400);
      closeMenu();
    },
  }]);
}

// What the context button should do right now
function contextAction() {
  const car = state.car;
  const p = car ?? player;
  const zone = PLACES.find((pl) => Math.hypot(pl.x - p.x, pl.z - p.z) < pl.radius + (car ? 2 : 0.5));
  if (jobs.active) return null;
  if (zone) {
    if (zone.kind === 'garage') {
      if (car) return car.key === 'cars/police' ? { label: 'Can\'t store police cars', disabled: true }
        : { label: econ.garage.length >= GARAGE_SLOTS ? 'Garage full' : 'Store car in garage', disabled: econ.garage.length >= GARAGE_SLOTS, run: () => {
          econ.storeCar(car.key);
          const c = car; exitCar(true); const i = cars.indexOf(c); if (i >= 0) cars.splice(i, 1);
          toast('Car stored', 1600);
        } };
      return { label: 'Open garage', run: () => garageMenu(zone) };
    }
    if (zone.kind === 'dealer') return { label: 'Browse cars', run: () => dealerMenu(zone) };
    if (zone.kind === 'race') {
      const best = econ.best(zone.id);
      if (!car) return { label: `${zone.name}: bring a car`, disabled: true };
      return { label: `Start race · $${zone.reward}${best ? ` · best ${fmt(best)}` : ''}`, run: () => { jobs.startRace(zone); toast('Hit every checkpoint before par time!', 2000); } };
    }
    if (zone.kind === 'property') {
      const owned = econ.owned.includes(zone.id);
      return { label: owned ? `${zone.name} · $${zone.income}/min` : `${zone.name} · $${zone.price.toLocaleString()}`, run: () => propertyMenu(zone) };
    }
  }
  if (car && jobs.canTaxi(car)) return { label: '🚕 Start taxi job', run: () => { jobs.startTaxi(car.x, car.z); toast('Pick up the passenger at the marker', 2000); } };
  if (car && jobs.canDeliver(car)) return { label: '📦 Start delivery job', run: () => { jobs.startDelivery(car.x, car.z); toast('Deliver 3 packages before time runs out', 2000); } };
  return null;
}
let ctxNow = null;

// ---------------------------------------------------------------- health, wasted, busted
function hurt(amount, fromX, fromZ, knock = false) {
  if (state.dead) return;
  state.health = Math.max(0, state.health - amount);
  state.hurtT = 0;
  state.shake = Math.max(state.shake, Math.min(0.6, amount / 60));
  haptic(30);
  if (knock && !state.car) player.knockDown(fromX, fromZ, 6);
  if (state.health <= 0) die('wasted');
}

function die(kind) {
  if (state.dead) return;
  state.dead = true;
  if (jobs.active) jobs.cancel();
  const lost = Math.round(state.cash * (kind === 'busted' ? 0.2 : 0.1));
  state.cash -= lost;
  Save.set('cash', state.cash);
  $('cash').textContent = `$${state.cash.toLocaleString()}`;
  $('death').classList.toggle('busted', kind === 'busted');
  $('death-text').textContent = kind === 'busted' ? 'BUSTED' : 'WASTED';
  $('death-sub').textContent = lost > 0 ? `-$${lost.toLocaleString()} ${kind === 'busted' ? 'fine' : 'hospital bill'}` : (kind === 'busted' ? 'Booked at the station' : 'Patched up at the hospital');
  $('death').classList.remove('hidden');
  Sfx.play('lose', { vol: 0.9 });
  Sfx.siren(0);
  setTimeout(() => respawn(kind), 3200);
}

function respawn(kind) {
  if (state.car) {
    state.car.mode = state.car.wreck ? 'wreck' : 'parked';
    state.car = null;
    document.body.classList.remove('in-car');
  }
  const spot = kind === 'busted' ? POLICE_HQ : HOSPITAL;
  player.x = spot.x; player.z = spot.z; player.h = Math.PI; player.downT = 0;
  player.setVisible(true);
  wanted.clear();
  for (let i = peds.length - 1; i >= 0; i--) if (peds[i].cop) peds.splice(i, 1);
  state.health = 100;
  state.dead = false;
  state.camYaw = player.h;
  firstFrame = true;
  state.liveKey = '';
  $('death').classList.add('hidden');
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
  let height = car ? 6.5 + dist * 0.38 : 7.2;
  if (window.__overhead) { dist = window.__overhead * 0.5; height = window.__overhead; }
  // don't let a building get between the camera and the player
  const sx = -Math.sin(state.camYaw), sz = -Math.cos(state.camYaw);
  const boxes = boxesNear(tx + sx * dist / 2, tz + sz * dist / 2, dist);
  for (let t = 1.2; t <= dist; t += 0.4) {
    const x = tx + sx * t, z = tz + sz * t, y = 1.4 + (height - 1.4) * (t / dist);
    if (boxes.some((b) => b.x1 - b.x0 > 2 && b.z1 - b.z0 > 2 && x > b.x0 - 0.3 && x < b.x1 + 0.3 && z > b.z0 - 0.3 && z < b.z1 + 0.3 && b.h > y)) { dist = Math.max(2.2, t - 0.6); break; }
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
  const blink = Math.floor(performance.now() / 250) % 2;
  for (const c of cars) {
    if (c.mode !== 'police') continue;
    mmx.fillStyle = blink ? '#ff3b3b' : '#3b7bff';
    mmx.beginPath(); mmx.arc(c.x, c.z, 6, 0, Math.PI * 2); mmx.fill();
  }
  for (const p of peds) if (p.cop && p.state === 'chase') { mmx.fillStyle = '#8fb0ff'; mmx.beginPath(); mmx.arc(p.x, p.z, 3.5, 0, Math.PI * 2); mmx.fill(); }
  for (const spot of [HOSPITAL, POLICE_HQ, ...PLACES]) {
    mmx.save();
    mmx.translate(spot.x, spot.z);
    mmx.scale(-1, 1);
    mmx.rotate(-(state.camYaw + Math.PI));
    const col = spot === HOSPITAL ? '#ff4d5a' : spot === POLICE_HQ ? '#3b6bff' : `#${(spot.kind === 'property' && econ.owned.includes(spot.id) ? 0x3fb56b : spot.color).toString(16).padStart(6, '0')}`;
    mmx.fillStyle = col;
    mmx.beginPath(); mmx.arc(0, 0, 10, 0, Math.PI * 2); mmx.fill();
    mmx.fillStyle = '#fff'; mmx.font = '900 12px sans-serif'; mmx.textAlign = 'center'; mmx.textBaseline = 'middle';
    mmx.fillText(spot.kind === 'property' ? '⌂' : spot.kind === 'race' ? '⚑' : spot.label, 0, 1);
    mmx.restore();
  }
  mmx.restore();
  // job target: a yellow dot, pinned to the rim when it's off the map
  const jt = jobs.active?.target;
  if (jt) {
    const dx = jt.x - cx, dz = jt.z - cz;
    const ang = state.camYaw + Math.PI;
    // same transform as the map: rotate, mirror x
    let sx = -scale * (dx * Math.cos(ang) + dz * Math.sin(ang)), sy = scale * (-dx * Math.sin(ang) + dz * Math.cos(ang));
    const d = Math.hypot(sx, sy), maxR = R - 12;
    if (d > maxR) { sx *= maxR / d; sy *= maxR / d; }
    mmx.fillStyle = jobs.active.type === 'race' ? '#ff5ad1' : '#ffd23f';
    mmx.strokeStyle = '#1b2230'; mmx.lineWidth = 3;
    mmx.beginPath(); mmx.arc(R + sx, R + sy, 9, 0, Math.PI * 2); mmx.stroke(); mmx.fill();
  }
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
  if (state.dead) { inp.jx = inp.jy = 0; inp.gas = inp.brake = inp.hand = inp.run = false; inp.tapped.clear(); }

  if (state.car) {
    const holding = jobs.active?.type === 'race' && jobs.active.countdown > 0;
    const throttle = holding ? 0 : inp.gas ? 1 : inp.brake ? -1 : (Math.abs(inp.jy) > 0.25 ? inp.jy : 0);
    drivePlayer(state.car, dt, { throttle, steer: inp.jx, handbrake: inp.hand || holding }, ctx);
    player.x = state.car.x; player.z = state.car.z;
    Sfx.engine(true, Math.min(Math.abs(state.car.speed) / 30, 1), Math.max(0, throttle));
  } else {
    // the stick is relative to the camera
    const fx = Math.sin(state.camYaw), fz = Math.cos(state.camYaw);
    const rx = -Math.cos(state.camYaw), rz = Math.sin(state.camYaw);
    if (inp.tapped.has('punch') && player.punch()) {
      setTimeout(() => {
        const hit = punchAt(player.x, player.z, player.h, ctx);
        if (!hit) Sfx.play('step2', { vol: 0.3, rate: 1.6 });
        else haptic(20);
      }, 140);
    }
    player.update(dt, fx * inp.jy + rx * inp.jx, fz * inp.jy + rz * inp.jx, inp.run);
    // getting hit by a car hurts
    for (const c of cars) {
      if (Math.abs(c.speed) < 4 || Math.abs(c.x - player.x) > 4 || Math.abs(c.z - player.z) > 4) continue;
      const [cfx, cfz] = fwd(c.h);
      for (const off of [1.1, -1.1]) {
        if (Math.hypot(player.x - (c.x + cfx * off), player.z - (c.z + cfz * off)) < 1.3 && !(player.downT > 0)) {
          hurt(Math.abs(c.speed) * 3.2, c.x, c.z, true);
          Sfx.play('hit', { vol: 1 });
          if (c.mode === 'ai') { c.bumped = 3; c.speed = 0; }
        }
      }
    }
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
  ctx.time = now / 1000;
  const tgt = state.dead ? null : state.car
    ? { x: state.car.x, z: state.car.z, vx: state.car.vx, vz: state.car.vz, onFoot: false }
    : { x: player.x, z: player.z, vx: 0, vz: 0, onFoot: true };
  ctx.target = wanted.stars > 0 ? tgt : null;
  const w = wanted.update(dt, tgt ?? { x: player.x, z: player.z, onFoot: true }, player.x, player.z, state.live, state.bounds);
  if (w.escaped) toast('You lost the police', 2000);
  Sfx.siren(wanted.stars > 0 && !state.dead ? Math.max(0, 1 - (w.nearest ?? 999) / 90) : 0);
  // health comes back slowly when you stay out of trouble
  state.hurtT += dt;
  if (state.hurtT > 7 && state.health < 100 && !state.dead) state.health = Math.min(100, state.health + dt * 4);

  updateCamera(dt, inp.look);
  updateFrustum();
  stream(player.x, player.z);
  beginBlobs();
  updateCars(dt, ctx);
  updatePeds(dt, { px: player.x, pz: player.z, playerCar: state.car, onKnock: ctx.onKnock,
    copTarget: wanted.stars > 0 && !state.dead ? (state.car ?? player) : null, onCopContact: ctx.onCopContact });
  updateFx(dt);
  // jobs
  const jt = state.car ?? player;
  const ev = jobs.update(dt, { x: jt.x, z: jt.z, speed: state.car ? state.car.speed : 0 });
  if (ev) {
    if (ev.pay) addCash(ev.pay);
    if (ev.done) { Sfx.play('win', { vol: 0.9 }); haptic([30, 40, 30]); }
    if (ev.fail) Sfx.play('lose', { vol: 0.6 });
    toast(ev.fail ? `${ev.fail}${ev.pay ? ` (+$${ev.pay})` : ''}` : `${ev.msg}${ev.pay ? `  +$${ev.pay}` : ''}`, 2600);
  }
  // markers: nearby places + the current job target
  const mk = [];
  for (const pl of PLACES) {
    if (Math.abs(pl.x - player.x) > 150 || Math.abs(pl.z - player.z) > 150) continue;
    const owned = pl.kind === 'property' && econ.owned.includes(pl.id);
    if (jobs.active?.type === 'race' && pl.kind === 'race') continue;
    mk.push({ id: pl.id, x: pl.x, z: pl.z, color: owned ? 0x3fb56b : pl.color, label: pl.label, radius: pl.radius });
  }
  const j = jobs.active;
  if (j) {
    mk.push({ id: `job-${j.type}-${j.target.x | 0}-${j.target.z | 0}`, x: j.target.x, z: j.target.z, color: j.type === 'race' ? 0xff5ad1 : 0xffd23f, label: j.type === 'race' ? `${j.i + 1}` : j.type === 'taxi' ? (j.stage === 'pickup' ? '🙋' : '📍') : '📦', radius: j.target.r });
    if (j.type === 'race' && j.next) mk.push({ id: `job-next-${j.next.x | 0}-${j.next.z | 0}`, x: j.next.x, z: j.next.z, color: 0xff5ad1, radius: 7, faint: true });
  }
  showMarkers(mk, now / 1000);
  drawSignals(state.visible ?? [], (L) => lightState(L.ix, L.iz, L.axis, ctx.time));
  if (wanted.busted >= 0.99 && !state.dead) die('busted');
  updatePickups(dt, now / 1000);
  endBlobs();
  placeSun(player.x, player.z);
  renderer.render(scene, camera);

  hudT += dt;
  if (hudT > 0.1) {
    hudT = 0;
    if (state.car) {
      $('speed').textContent = Math.round(Math.abs(state.car.speed) * 3.6);
      $('car-fill').style.width = `${Math.max(0, state.car.hp)}%`;
    }
    $('hp-fill').style.width = `${state.health}%`;
    const stars = wanted.stars;
    [...$('stars').children].forEach((el, i) => el.classList.toggle('on', i < stars));
    $('stars').classList.toggle('blink', wanted.evading);
    $('busted-meter').classList.toggle('hidden', wanted.busted <= 0.02);
    // job panel
    const jh = jobs.hud();
    $('job').classList.toggle('hidden', !jh);
    if (jh) {
      $('job-title').textContent = jh.title; $('job-line').textContent = jh.line;
      $('job').classList.toggle('warn', !!jh.warn); $('job').classList.toggle('big', !!jh.big);
    }
    // context button
    ctxNow = state.dead ? null : contextAction();
    const cb = $('ctx-btn');
    cb.classList.toggle('hidden', !ctxNow);
    if (ctxNow) {
      if (cb.textContent !== ctxNow.label) cb.textContent = ctxNow.label;
      cb.classList.toggle('disabled', !!ctxNow.disabled);
    }
    $('busted-fill').style.width = `${wanted.busted * 100}%`;
    drawMinimap();
  }
  saveT += dt;
  if (saveT > 5) { saveT = 0; Save.set('pos2', [Math.round(player.x), Math.round(player.z)]); }
}

// ---------------------------------------------------------------- settings
function setupEconomyUI() {
  onTap($('ctx-btn'), () => { if (ctxNow && !ctxNow.disabled) ctxNow.run(); });
  onTap($('btn-job-quit'), () => { if (jobs.active) { jobs.cancel(); toast('Job cancelled', 1500); } });
  onTap($('btn-menu-close'), closeMenu);
  // business income: offline earnings on launch, then every minute
  const away = econ.collectIncome(true);
  if (away > 0) setTimeout(() => { addCash(away); toast(`Your businesses earned $${away.toLocaleString()} while you were away`, 3200); }, 1500);
  setInterval(() => {
    const n = econ.collectIncome(false);
    if (n > 0) { addCash(n); toast(`Business income +$${n.toLocaleString()}`, 1800); }
  }, 15000);
}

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
  const saved = Save.get('pos2');
  let sx = roadCentre(WORLD / 2) + SIDEWALK, sz = roadCentre(WORLD / 2) + 12;
  if (saved && saved[0] > 0 && saved[1] > 0 && saved[0] < WORLD * CHUNK && saved[1] < WORLD * CHUNK) { sx = saved[0]; sz = saved[1]; }
  player.init(sx, sz);
  collideCircle(player, 0.35);
  player.h = Math.PI;
  state.camYaw = player.h;
  // a car waiting at the kerb right next to you
  const [pcx, pcz] = chunkOf(player.x, player.z);
  const starter = spawnAICar(pcx, pcz, { key: 'cars/sedan-sports' });
  const road = Math.abs(player.x - roadCentre(Math.round((player.x - TILE / 2) / CHUNK))) < Math.abs(player.z - roadCentre(Math.round((player.z - TILE / 2) / CHUNK)));
  if (road) { starter.x = roadCentre(Math.round((player.x - TILE / 2) / CHUNK)) + LANE * Math.sign(player.x - roadCentre(Math.round((player.x - TILE / 2) / CHUNK)) || 1); starter.z = player.z; starter.h = Math.PI; }
  else { starter.z = roadCentre(Math.round((player.z - TILE / 2) / CHUNK)) + LANE; starter.x = player.x - 2; starter.h = Math.PI / 2; }
  starter.mode = 'parked';
  starter.speed = 0;
  updateCamera(0.016, 0);
  updateFrustum();
  stream(player.x, player.z, true);

  initInput();
  setupSettings();
  setupEconomyUI();
  $('cash').textContent = `$${state.cash.toLocaleString()}`;
  window.__city = { state, player, cars, peds, settings, wanted, die, hurt };

  $('loading').classList.add('fade');
  setTimeout(() => $('loading').classList.add('hidden'), 400);
  toast('Find a car and tap Enter', 2600);
  requestAnimationFrame((t) => { last = t; frame(t); });
}

boot().catch((e) => { reportError(e); $('load-text').textContent = `Couldn't load: ${e.message}`; });

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
