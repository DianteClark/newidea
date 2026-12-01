// Jobs: taxi fares, delivery runs and street races. One job at a time.
import { randomStop, raceRoute, econ } from './economy.js';
import { Sfx, haptic } from '../core/audio.js';

export const TAXI_CARS = ['cars/taxi'];
export const DELIVERY_CARS = ['cars/van', 'cars/delivery', 'cars/truck'];

export const jobs = {
  active: null,

  canTaxi(car) { return car && TAXI_CARS.includes(car.key); },
  canDeliver(car) { return car && DELIVERY_CARS.includes(car.key); },

  startTaxi(px, pz) {
    const stop = randomStop(px, pz, 90, 220);
    this.active = { type: 'taxi', stage: 'pickup', fares: 0, target: { x: stop.x, z: stop.z, r: 7 }, timer: 25 + stop.dist / 9, startDist: stop.dist };
  },

  startDelivery(px, pz) {
    const drops = [];
    let x = px, z = pz, total = 0;
    for (let i = 0; i < 3; i++) { const s = randomStop(x, z, 110, 260); drops.push(s); total += s.dist; x = s.x; z = s.z; }
    this.active = { type: 'delivery', drops, i: 0, target: { x: drops[0].x, z: drops[0].z, r: 7 }, timer: 30 + total / 11, total };
  },

  startRace(place) {
    const pts = raceRoute(place.x, place.z, place.steps);
    let len = 0, x = place.x, z = place.z;
    for (const p of pts) { len += Math.hypot(p.x - x, p.z - z); x = p.x; z = p.z; }
    const par = Math.round(len / 17 + 4);
    this.active = { type: 'race', place, pts, i: 0, countdown: 3.2, elapsed: 0, par, target: { ...pts[0], r: 7 }, next: pts[1] };
  },

  cancel(reason) {
    const j = this.active;
    this.active = null;
    return j ? { fail: reason } : null;
  },

  // Returns { msg, pay, done, fail } when something happens
  update(dt, s) {
    const j = this.active;
    if (!j) return null;
    const dist = Math.hypot(j.target.x - s.x, j.target.z - s.z);
    j.dist = dist;
    const arrived = dist < j.target.r && Math.abs(s.speed) < (j.type === 'race' ? 999 : 3.5);

    if (j.type === 'race') {
      if (j.countdown > 0) {
        const before = Math.ceil(j.countdown);
        j.countdown -= dt;
        if (Math.ceil(j.countdown) !== before) Sfx.play(j.countdown > 0 ? 'click' : 'coin', { vol: 1, rate: j.countdown > 0 ? 1 : 1.5 });
        return null;
      }
      j.elapsed += dt;
      if (arrived) {
        j.i++;
        Sfx.play('coin', { vol: 0.7, rate: 1.2 + j.i * 0.04 });
        haptic(15);
        if (j.i >= j.pts.length) {
          this.active = null;
          const t = j.elapsed;
          const record = econ.setBest(j.place.id, t);
          if (t <= j.par) return { done: true, pay: j.place.reward, msg: `Race won in ${fmt(t)}!${record ? ' New record!' : ''}` };
          return { fail: `Too slow: ${fmt(t)} (par ${fmt(j.par)})`, pay: 50 };
        }
        j.target = { ...j.pts[j.i], r: 7 };
        j.next = j.pts[j.i + 1];
      }
      if (j.elapsed > j.par * 1.6) { this.active = null; return { fail: 'Race timed out' }; }
      return null;
    }

    j.timer -= dt;
    if (j.timer <= 0) {
      this.active = null;
      return { fail: j.type === 'taxi' ? (j.stage === 'pickup' ? 'The passenger got another ride' : 'The passenger bailed — too slow!') : 'Delivery late — job cancelled' };
    }

    if (j.type === 'taxi' && arrived) {
      if (j.stage === 'pickup') {
        const drop = randomStop(s.x, s.z, 140, 380);
        j.stage = 'dropoff';
        j.target = { x: drop.x, z: drop.z, r: 7 };
        j.timer = 22 + drop.dist / 10;
        j.fareDist = drop.dist;
        Sfx.play('door', { vol: 0.8 });
        return { msg: 'Passenger picked up — drive them to the marker' };
      }
      const pay = Math.round(20 + j.fareDist * 0.32 + j.timer * 2.5);
      j.fares++;
      const stop = randomStop(s.x, s.z, 80, 220);
      j.stage = 'pickup';
      j.target = { x: stop.x, z: stop.z, r: 7 };
      j.timer = 25 + stop.dist / 9;
      Sfx.play('doorclose', { vol: 0.8 });
      return { pay, msg: `Fare paid! (${j.fares} done) Next pickup marked` };
    }

    if (j.type === 'delivery' && arrived) {
      j.i++;
      Sfx.play('door', { vol: 0.8 });
      if (j.i >= j.drops.length) {
        this.active = null;
        return { done: true, pay: Math.round(120 * j.drops.length + j.timer * 4), msg: 'All packages delivered!' };
      }
      j.target = { x: j.drops[j.i].x, z: j.drops[j.i].z, r: 7 };
      return { pay: 0, msg: `Package ${j.i} of ${j.drops.length} delivered` };
    }
    return null;
  },

  hud() {
    const j = this.active;
    if (!j) return null;
    const m = Math.round(j.dist ?? 0);
    if (j.type === 'race') {
      if (j.countdown > 0) return { title: j.place.name, line: `Get ready… ${Math.ceil(j.countdown)}`, big: true };
      return { title: `${j.place.name} — checkpoint ${j.i + 1}/${j.pts.length}`, line: `${fmt(j.elapsed)}  ·  par ${fmt(j.par)}  ·  ${m} m`, warn: j.elapsed > j.par };
    }
    if (j.type === 'taxi') return { title: j.stage === 'pickup' ? 'Taxi: pick up the passenger' : 'Taxi: drop off the passenger', line: `${fmt(j.timer)} left  ·  ${m} m`, warn: j.timer < 10 };
    return { title: `Delivery ${j.i + 1}/${j.drops.length}`, line: `${fmt(j.timer)} left  ·  ${m} m`, warn: j.timer < 12 };
  },
};

export function fmt(t) {
  t = Math.max(0, t);
  const m = Math.floor(t / 60), s = t - m * 60;
  return m ? `${m}:${s.toFixed(1).padStart(4, '0')}` : `${s.toFixed(1)}s`;
}
