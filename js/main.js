// Boot: load models, build the camp, wire up controls and UI.
import { View } from './base/view.js';
import { Terrain } from './base/terrain.js';
import { Base } from './base/base.js';
import { Controls } from './base/controls.js';
import { preloadModels } from './base/models.js';
import { Builder } from './base/builder.js';
import { UI } from './base/ui.js';
import { PUZZLE_MODELS } from './puzzle/sprites.js';
import { PuzzleScreen } from './puzzle/puzzle.js';
import { MapScreen } from './meta/map.js';
import { Progress, MAX_LIVES, fmtTime } from './meta/progress.js';
import { iconURL } from './meta/modal.js';
import { RES } from './puzzle/engine.js';
import './core/audio.js';
import { onTap, reportError } from './core/tap.js';

const $ = (id) => document.getElementById(id);

// ---------- Block stray browser gestures (zoom, callouts, bounce) ----------
['gesturestart', 'gesturechange', 'gestureend'].forEach((ev) =>
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', (e) => {
  if (!e.target.closest('#sheet-grid, #sheet-tabs, #map-scroll')) e.preventDefault();
}, { passive: false });
document.addEventListener('contextmenu', (e) => e.preventDefault());
let lastTouchEnd = 0;
document.addEventListener('touchend', (e) => {
  const now = Date.now();
  if (now - lastTouchEnd < 300 && !e.target.closest('button, #map-scroll, #sheet, #modal')) e.preventDefault();
  lastTouchEnd = now;
}, { passive: false });

async function boot() {
  const view = new View($('scene'));
  const terrain = new Terrain(view);

  const [, batch1] = await Promise.all([
    preloadModels((p) => { $('loader-fill').style.width = `${Math.round(p * 100)}%`; }, PUZZLE_MODELS),
    fetch('assets/levels/batch-01.json').then((r) => r.json()),
  ]);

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

  onTap($('btn-rotate-cam'), () => { view.rotateStep(1); setTimeout(() => base.save(), 400); });

  // Persist camera after gestures settle
  view.canvas.addEventListener('pointerup', () => base.save());
  document.addEventListener('visibilitychange', () => { if (document.hidden) base.save(); });

  // ---------- Screens: camp <-> map <-> puzzle ----------
  const showCamp = () => {
    map.close();
    $('scene').classList.remove('hidden');
    $('ui').classList.remove('hidden');
    view.paused = false;
    view.requestRender();
    renderCampHud();
  };
  const hideCamp = () => {
    builder.cancel(true);
    ui.closeSheet();
    view.paused = true;
    $('scene').classList.add('hidden');
    $('ui').classList.add('hidden');
  };
  const puzzle = new PuzzleScreen({
    onExit: () => { map.open(); },
  });
  const map = new MapScreen({
    batches: [batch1],
    onPlay: (lv) => { map.close(); puzzle.open(lv); },
    onBack: showCamp,
  });
  onTap($('btn-scavenge'), () => { hideCamp(); map.open(); });

  // ---------- Camp HUD: lives + resources ----------
  function renderCampHud() {
    const n = Progress.lives();
    $('camp-lives').innerHTML = `<span class="heart">♥</span><b>${n}</b>${n < MAX_LIVES ? `<small>${fmtTime(Progress.msToNextLife())}</small>` : ''}`;
    const res = Progress.res();
    if (!$('res-bar').children.length) {
      $('res-bar').innerHTML = RES.map((r) => `<div class="res-chip"><img src="${iconURL(r)}" alt="${r}"><span data-res="${r}"></span></div>`).join('');
    }
    for (const r of RES) $('res-bar').querySelector(`[data-res="${r}"]`).textContent = res[r];
  }
  Progress.onChange(renderCampHud);
  setInterval(() => { if (!view.paused) renderCampHud(); }, 1000);
  renderCampHud();

  view.start();
  window.__game = { view, base, controls, builder, ui, puzzle, map, Progress };   // handy for debugging

  const loading = $('screen-loading');
  loading.classList.add('fade');
  setTimeout(() => loading.classList.add('hidden'), 320);
}

boot().catch((e) => {
  reportError(e);
  $('loader-text').textContent = 'Something went wrong loading the camp. Close and reopen the app to retry.';
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
