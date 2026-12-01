// Sound: sample effects + a synthesized car engine. Phones only allow audio
// after a touch, so everything unlocks on the first tap.
import { Save } from './save.js';

const NAMES = ['click', 'crash', 'crash2', 'bump', 'hit', 'coin', 'door', 'doorclose', 'step1', 'step2', 'step3', 'win', 'lose',
  'explode', 'explode_low', 'punch', 'punch2', 'fire'];

let ctx = null, master = null;
const buffers = {};
const lastPlayed = {};
let muted = Save.get('muted', false);
let engine = null;
let siren = null;

async function load() {
  await Promise.all(NAMES.map(async (n) => {
    try {
      const data = await (await fetch(`assets/audio/${n}.mp3`)).arrayBuffer();
      buffers[n] = await new Promise((res, rej) => ctx.decodeAudioData(data, res, rej));
    } catch (_) { /* a missing sound is fine */ }
  }));
}

function unlock() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.8;
      master.connect(ctx.destination);
      load();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch (_) {}
}
['pointerdown', 'touchend', 'keydown'].forEach((ev) => window.addEventListener(ev, unlock, { passive: true }));
document.addEventListener('visibilitychange', () => {
  try { if (!ctx) return; if (document.hidden) ctx.suspend(); else ctx.resume(); } catch (_) {}
});

// Two detuned waves through a low-pass filter: a cheap, convincing engine hum.
function makeEngine() {
  const out = ctx.createGain();
  out.gain.value = 0;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 500;
  filter.Q.value = 4;
  const oscA = ctx.createOscillator(); oscA.type = 'sawtooth';
  const oscB = ctx.createOscillator(); oscB.type = 'square';
  oscA.connect(filter); oscB.connect(filter);
  filter.connect(out); out.connect(master);
  oscA.start(); oscB.start();
  return { out, filter, oscA, oscB };
}

export const Sfx = {
  play(name, { vol = 1, rate = 1, minGap = 35 } = {}) {
    try {
      if (!ctx || muted || !buffers[name] || ctx.state !== 'running') return;
      const now = performance.now();
      if (now - (lastPlayed[name] ?? 0) < minGap) return;
      lastPlayed[name] = now;
      const src = ctx.createBufferSource();
      src.buffer = buffers[name];
      src.playbackRate.value = rate;
      const g = ctx.createGain();
      g.gain.value = vol;
      src.connect(g);
      g.connect(master);
      src.start(0);
    } catch (_) { /* sound must never break the game */ }
  },
  later(ms, name, opts) { setTimeout(() => this.play(name, opts), Math.max(0, ms)); },

  // on: engine running; speed 0..1; throttle 0..1
  engine(on, speed = 0, throttle = 0) {
    try {
      if (!ctx || ctx.state !== 'running') return;
      if (!engine) engine = makeEngine();
      const t = ctx.currentTime;
      const rpm = 0.25 + speed * 0.75 + throttle * 0.15;
      engine.oscA.frequency.setTargetAtTime(38 + rpm * 95, t, 0.08);
      engine.oscB.frequency.setTargetAtTime(38.4 + rpm * 96, t, 0.08);
      engine.filter.frequency.setTargetAtTime(260 + rpm * 900 + throttle * 300, t, 0.1);
      engine.out.gain.setTargetAtTime(on && !muted ? 0.05 + throttle * 0.05 + speed * 0.04 : 0, t, 0.12);
    } catch (_) {}
  },

  // Police siren: a wailing tone whose loudness follows the nearest cop car (0..1)
  siren(level) {
    try {
      if (!ctx || ctx.state !== 'running') return;
      if (!siren) {
        const out = ctx.createGain(); out.gain.value = 0;
        const osc = ctx.createOscillator(); osc.type = 'triangle'; osc.frequency.value = 900;
        const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.45;
        const depth = ctx.createGain(); depth.gain.value = 320;
        lfo.connect(depth); depth.connect(osc.frequency);
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1000; f.Q.value = 0.8;
        osc.connect(f); f.connect(out); out.connect(master);
        osc.start(); lfo.start();
        siren = { out };
      }
      siren.out.gain.setTargetAtTime(muted ? 0 : Math.max(0, Math.min(1, level)) * 0.09, ctx.currentTime, 0.2);
    } catch (_) {}
  },

  get muted() { return muted; },
  setMuted(m) {
    muted = m;
    Save.set('muted', m);
    if (master) master.gain.value = m ? 0 : 0.8;
  },
};

export function haptic(pattern) {
  if (navigator.vibrate) try { navigator.vibrate(pattern); } catch (_) {}
}
