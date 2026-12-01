// Wanted level: crimes add heat, heat = stars, stars bring police.
// Losing the police for long enough clears the stars.
import { CHUNK, TILE, LANE } from './config.js';
import { cars, spawnPolice } from './cars.js';
import { peds, spawnCop } from './people.js';
import { inView } from './gfx.js';
import { roadCentre, inWorld } from './world.js';

const COPS_FOR = [0, 1, 2, 4, 6, 8];
const SEEN_RANGE = 55;

export const wanted = {
  heat: 0,             // 0..5.99 ; stars = floor(heat)
  unseen: 0,           // seconds since police last saw you
  busted: 0,           // 0..1 arrest progress
  spawnT: 0,
  get stars() { return Math.min(5, Math.floor(this.heat)); },
  get cooldown() { return 7 + this.stars * 3.5; },
  get evading() { return this.stars > 0 && this.unseen > 2; },

  crime(amount) {
    const before = this.stars;
    this.heat = Math.min(5.99, Math.max(this.heat, this.stars) + amount);
    if (this.heat >= 1 && before === 0) this.heat = Math.max(this.heat, 1);
    this.unseen = 0;
    return this.stars > before;
  },

  clear() {
    this.heat = 0; this.unseen = 0; this.busted = 0;
    for (const c of cars) if (c.mode === 'police') { c.mode = 'parked'; c.sirenOn = false; }
  },

  // target: {x, z, vx, vz, onFoot}
  update(dt, target, px, pz, live, bounds) {
    const stars = this.stars;
    const police = cars.filter((c) => c.mode === 'police');
    const cops = peds.filter((p) => p.cop && p.state === 'chase');

    if (stars === 0) {
      // cop cars that are done chasing park and get cleaned up off-screen
      this.busted = Math.max(0, this.busted - dt);
      for (let i = cars.length - 1; i >= 0; i--) {
        const c = cars[i];
        if (c.key === 'cars/police' && c.mode === 'parked' && !inView(c.x, c.z, 3) && Math.hypot(c.x - px, c.z - pz) > 40) cars.splice(i, 1);
      }
      return { police: 0, nearest: Infinity };
    }

    // Do they see you?
    let nearest = Infinity;
    for (const c of police) nearest = Math.min(nearest, Math.hypot(c.x - px, c.z - pz));
    for (const p of cops) nearest = Math.min(nearest, Math.hypot(p.x - px, p.z - pz));
    if (nearest < SEEN_RANGE) this.unseen = 0;
    else this.unseen += dt;
    if (this.unseen > this.cooldown) { this.clear(); return { police: 0, nearest, escaped: true }; }

    // More police for more stars; they come in from out of sight
    this.spawnT -= dt;
    if (police.length < COPS_FOR[stars] && this.spawnT <= 0) {
      this.spawnT = 2.5;
      const spot = this.spawnSpot(px, pz, live);
      if (spot) spawnPolice(spot.x, spot.z, spot.h);
    }
    // too many (stars dropped): let the extras go
    if (police.length > COPS_FOR[stars] + 1) police[0].mode = 'parked';

    // On foot near a stopped cop car: officers get out and give chase
    if (target.onFoot) {
      for (const c of police) {
        if (c.copsOut || Math.abs(c.speed) > 3) continue;
        if (Math.hypot(c.x - px, c.z - pz) < 22) {
          c.copsOut = true;
          const n = stars >= 3 ? 2 : 1;
          for (let i = 0; i < n; i++) spawnCop(c.x + Math.cos(c.h) * 1.6 * (i ? -1 : 1), c.z - Math.sin(c.h) * 1.6 * (i ? -1 : 1));
        }
      }
    } else {
      // back in a car: the officers on foot can climb back in later
      for (const c of police) if (Math.hypot(c.x - px, c.z - pz) > 30) c.copsOut = false;
    }

    // Arrest: a cop next to you while you're on foot and not running
    if (!this.contactThisFrame) this.busted = Math.max(0, this.busted - dt * 0.6);
    this.contactThisFrame = false;
    return { police: police.length, nearest };
  },

  copContact(dt, playerSpeed) {
    this.contactThisFrame = true;
    if (playerSpeed < 4.5) this.busted = Math.min(1, this.busted + dt / 1.6);
  },

  // A road point 60-110 m away, out of view if possible
  spawnSpot(px, pz, live) {
    for (let tries = 0; tries < 30; tries++) {
      const ch = live[Math.floor(Math.random() * live.length)];
      if (!ch || !inWorld(ch.cx, ch.cz)) continue;
      const vertical = Math.random() < 0.5;
      const t = TILE + Math.random() * (CHUNK - TILE * 1.5);
      const x = vertical ? roadCentre(ch.cx) + LANE : ch.cx * CHUNK + t;
      const z = vertical ? ch.cz * CHUNK + t : roadCentre(ch.cz) + LANE;
      const d = Math.hypot(x - px, z - pz);
      if (d < 55 || d > 120) continue;
      if (tries < 20 && inView(x, z, 3)) continue;
      if (cars.some((c) => Math.abs(c.x - x) < 5 && Math.abs(c.z - z) < 5)) continue;
      return { x, z, h: Math.atan2(px - x, pz - z) };
    }
    return null;
  },
};
