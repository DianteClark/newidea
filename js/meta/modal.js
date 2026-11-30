// Simple modal card + icon helpers shared by the map, puzzle and camp.
import { sprites, buildSprites } from '../puzzle/sprites.js';
import { RES } from '../puzzle/engine.js';
import { Sfx } from '../core/audio.js';
import { onTap } from '../core/tap.js';

const $ = (id) => document.getElementById(id);
const urlCache = new Map();

export function iconURL(key) {
  if (urlCache.has(key)) return urlCache.get(key);
  buildSprites();
  const c = RES.includes(key) ? sprites.icons[key] : sprites.icons[key];
  const url = c ? c.toDataURL('image/png') : '';
  urlCache.set(key, url);
  return url;
}

export function tileURL(res) {
  const key = `tile:${res}`;
  if (urlCache.has(key)) return urlCache.get(key);
  buildSprites();
  const url = sprites.tiles[RES.indexOf(res)].plain.toDataURL('image/png');
  urlCache.set(key, url);
  return url;
}

export function goalIconURL(g) {
  if (g.type === 'collect') return tileURL(g.res);
  return iconURL(g.type);
}

export function goalLabel(g) {
  const names = { crate: 'Crates', zombie: 'Zombies', goo: 'Goo', wire: 'Wire', survivor: 'Survivors' };
  return g.type === 'collect' ? g.res[0].toUpperCase() + g.res.slice(1) : names[g.type];
}

document.getElementById('modal').addEventListener('click', (e) => {
  if (e.target.id === 'modal' && Modal.dismissable) Modal.hide();
});

export const Modal = {
  show({ title, html, buttons = [], onClose, dismissable = false }) {
    this.dismissable = dismissable;
    const card = $('modal-card');
    card.innerHTML = `<h2>${title}</h2><div class="modal-body">${html}</div><div class="modal-buttons"></div>`;
    const row = card.querySelector('.modal-buttons');
    for (const b of buttons) {
      const el = document.createElement('button');
      el.className = 'm-btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : '');
      el.innerHTML = b.label;
      el.disabled = !!b.disabled;
      onTap(el, () => b.onClick?.());
      row.appendChild(el);
    }
    this.onClose = onClose;
    $('modal').classList.remove('hidden');
    card.classList.remove('pop'); void card.offsetWidth; card.classList.add('pop');
    // stars chime in one by one
    try { card.querySelectorAll('.star.on').forEach((st, i) => Sfx.later(150 + i * 150, 'star', { vol: 0.6, rate: 1 + i * 0.12 })); } catch (_) {}
  },
  hide() {
    $('modal').classList.add('hidden');
  },
  get open() { return !$('modal').classList.contains('hidden'); },
};
