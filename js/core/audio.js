// Sound effects via Web Audio. Phones only allow audio after a touch, so the
// context is unlocked on the first tap anywhere.
import { Save } from './save.js';

const NAMES = ['swap', 'match', 'match2', 'land', 'invalid', 'special', 'rocket', 'blast', 'boom', 'flare',
  'crate', 'zombie', 'wire', 'goo', 'rescue', 'click', 'shuffle', 'goal', 'combo', 'win', 'lose', 'star', 'board'];

let ctx = null, master = null;
const buffers = {};
const lastPlayed = {};
let muted = Save.get('muted', false);

async function load() {
  await Promise.all(NAMES.map(async (n) => {
    try {
      const data = await (await fetch(`assets/audio/${n}.mp3`)).arrayBuffer();
      buffers[n] = await new Promise((res, rej) => ctx.decodeAudioData(data, res, rej));
    } catch (_) { /* missing sound is fine */ }
  }));
}

function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(ctx.destination);
    load();
  }
  if (ctx.state === 'suspended') ctx.resume();
}
['pointerdown', 'touchend'].forEach((ev) => window.addEventListener(ev, unlock, { passive: true }));
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend(); else ctx.resume();
});

export const Sfx = {
  // rate > 1 = higher pitch (used to climb during cascades)
  play(name, { vol = 1, rate = 1, minGap = 35 } = {}) {
    if (!ctx || muted || !buffers[name]) return;
    const now = performance.now();
    if (now - (lastPlayed[name] ?? 0) < minGap) return;
    lastPlayed[name] = now;
    const src = ctx.createBufferSource();
    src.buffer = buffers[name];
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(g).connect(master);
    src.start();
  },
  later(ms, name, opts) { setTimeout(() => this.play(name, opts), ms); },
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
