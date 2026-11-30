// Boot: load models, build the camp, wire up controls and UI.
import { View } from './base/view.js';
import { Terrain } from './base/terrain.js';
import { Base } from './base/base.js';
import { Controls } from './base/controls.js';
import { preloadModels } from './base/models.js';
import { Builder } from './base/builder.js';
import { UI } from './base/ui.js';

const $ = (id) => document.getElementById(id);

// ---------- Block stray browser gestures (zoom, callouts, bounce) ----------
['gesturestart', 'gesturechange', 'gestureend'].forEach((ev) =>
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', (e) => {
  if (!e.target.closest('#sheet-grid, #sheet-tabs')) e.preventDefault();
}, { passive: false });
document.addEventListener('contextmenu', (e) => e.preventDefault());
let lastTouchEnd = 0;
document.addEventListener('touchend', (e) => {
  const now = Date.now();
  if (now - lastTouchEnd < 300 && !e.target.closest('button')) e.preventDefault();
  lastTouchEnd = now;
}, { passive: false });

async function boot() {
  const view = new View($('scene'));
  const terrain = new Terrain(view);

  await preloadModels((p) => { $('loader-fill').style.width = `${Math.round(p * 100)}%`; });

  const base = new Base(view, terrain);
  base.load();

  const ui = new UI();
  const builder = new Builder(base, view, terrain, ui);
  ui.builder = builder;
  ui.base = base;

  const controls = new Controls(view, {
    onTap: (x, y) => builder.onTap(x, y),
    onDragStart: (x, y) => builder.onDragStart(x, y),
    onDragMove: (x, y) => builder.onDragMove(x, y),
    onDragEnd: (x, y, c) => builder.onDragEnd(x, y, c),
  }, () => base.bounds());

  $('btn-rotate-cam').addEventListener('click', () => { view.rotateStep(1); setTimeout(() => base.save(), 400); });

  // Persist camera after gestures settle
  view.canvas.addEventListener('pointerup', () => base.save());
  document.addEventListener('visibilitychange', () => { if (document.hidden) base.save(); });

  view.start();
  window.__game = { view, base, controls, builder, ui };   // handy for debugging

  const loading = $('screen-loading');
  loading.classList.add('fade');
  setTimeout(() => loading.classList.add('hidden'), 320);
}

boot().catch((e) => {
  console.error(e);
  $('loader-text').textContent = 'Something went wrong loading the camp. Close and reopen the app to retry.';
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
