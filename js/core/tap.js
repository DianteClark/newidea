// One way to handle every button in the game. The action always runs first;
// sound and vibration come after and can never block it. Errors are reported
// on screen instead of silently killing the button.
import { Sfx, haptic } from './audio.js';

export function onTap(el, fn, { sound = 'click', vib = 8 } = {}) {
  if (!el) { reportError(new Error('Missing button')); return; }
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    try { fn(e); } catch (err) { reportError(err); }
    try { if (sound) Sfx.play(sound, { vol: 0.55 }); if (vib) haptic(vib); } catch (_) {}
  });
}

let errT;
export function reportError(err) {
  console.error(err);
  const bar = document.getElementById('errbar');
  if (!bar) return;
  bar.textContent = `Oops: ${err?.message ?? err}`;
  bar.classList.remove('hidden');
  clearTimeout(errT);
  errT = setTimeout(() => bar.classList.add('hidden'), 5000);
}

window.addEventListener('error', (e) => reportError(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => reportError(e.reason));
