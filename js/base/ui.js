// DOM overlay: bottom bars, build/storage sheet, toasts.
import { CATEGORIES, ITEMS, ITEM_BY_ID } from './catalog.js';
import { thumbnail } from './thumbs.js';

const $ = (id) => document.getElementById(id);

export class UI {
  constructor() {
    this.builder = null;   // set after construction
    this.base = null;
    this.tab = CATEGORIES[0].id;
    this.wire();
  }

  wire() {
    const tap = (id, fn) => $(id).addEventListener('click', (e) => { e.stopPropagation(); this.haptic(8); fn(); });
    tap('btn-build', () => this.openSheet(this.tab === 'storage' ? CATEGORIES[0].id : this.tab));
    tap('btn-storage', () => this.openSheet('storage'));
    tap('btn-sheet-close', () => this.closeSheet());
    tap('btn-place-cancel', () => this.builder.cancel());
    tap('btn-place-rotate', () => this.builder.rotate());
    tap('btn-place-ok', () => this.builder.confirm());
    tap('btn-sel-close', () => this.builder.deselect());
    tap('btn-sel-move', () => this.builder.moveSelected());
    tap('btn-sel-rotate', () => this.builder.rotateSelected());
    tap('btn-sel-store', () => this.builder.storeSelected());
  }

  // ---------- bars ----------
  only(id) {
    for (const b of ['bar-idle', 'bar-place', 'bar-select']) $(b).classList.toggle('hidden', b !== id);
  }

  showIdle() { this.only('bar-idle'); }

  showPlaceBar(item, source) {
    this.closeSheet(true);
    this.only('bar-place');
    this.placeItem = item;
    this.placeSource = source;
  }

  updatePlaceBar({ count, placeable, line }) {
    const item = this.placeItem;
    let sub = '';
    if (line) sub = `${placeable} of ${count}`;
    else if (item.paint && this.placeSource !== 'move') sub = 'drag to draw a line';
    else sub = 'drag to move';
    if (this.placeSource === 'storage') sub += ` · ${this.base.storage[item.id] ?? 0} stored`;
    $('place-label').innerHTML = `${item.name}<span class="sub">${sub}</span>`;
    $('btn-place-ok').disabled = placeable === 0;
  }

  showSelectBar(item) {
    this.closeSheet(true);
    this.only('bar-select');
    $('select-label').textContent = item.name;
  }

  // ---------- sheet ----------
  openSheet(tab) {
    this.builder.cancel(true);
    this.tab = tab;
    $('sheet').classList.remove('hidden');
    $('bar-idle').classList.add('hidden');
    this.renderTabs();
    this.renderGrid();
  }

  closeSheet(keepBars = false) {
    $('sheet').classList.add('hidden');
    if (!keepBars) this.showIdle();
  }

  renderTabs() {
    const tabs = $('sheet-tabs');
    tabs.innerHTML = '';
    const all = [...CATEGORIES, { id: 'storage', name: 'Storage' }];
    for (const c of all) {
      const b = document.createElement('button');
      b.className = 'tab' + (c.id === this.tab ? ' active' : '');
      b.textContent = c.name;
      if (c.id === 'storage') {
        const n = Object.values(this.base.storage).reduce((a, b) => a + b, 0);
        if (n) b.textContent += ` (${n})`;
      }
      b.addEventListener('click', () => { this.haptic(5); this.tab = c.id; this.renderTabs(); this.renderGrid(); });
      tabs.appendChild(b);
      if (c.id === this.tab) requestAnimationFrame(() => b.scrollIntoView({ inline: 'center', block: 'nearest' }));
    }
  }

  renderGrid() {
    const grid = $('sheet-grid');
    grid.innerHTML = '';
    grid.scrollTop = 0;
    let list;
    if (this.tab === 'storage') {
      list = Object.entries(this.base.storage).filter(([, n]) => n > 0).map(([id, n]) => ({ item: ITEM_BY_ID[id], count: n }));
      if (!list.length) {
        grid.innerHTML = '<div class="empty-msg">Storage is empty.<br>Select something in your camp and tap the box icon to store it here.</div>';
        return;
      }
    } else {
      list = ITEMS.filter((it) => it.cat === this.tab).map((item) => ({ item, count: null }));
    }

    const pending = [];
    for (const { item, count } of list) {
      const card = document.createElement('button');
      card.className = 'card';
      const img = document.createElement('img');
      img.className = 'thumb blank';
      img.alt = '';
      card.appendChild(img);
      const name = document.createElement('div');
      name.textContent = item.name;
      card.appendChild(name);
      const size = document.createElement('div');
      size.className = 'size';
      size.textContent = `${item.size[0]}×${item.size[1]}${item.paint ? ' · line' : ''}`;
      card.appendChild(size);
      if (count != null) {
        const c = document.createElement('div');
        c.className = 'count';
        c.textContent = `×${count}`;
        card.appendChild(c);
      }
      card.addEventListener('click', () => {
        this.haptic(10);
        this.builder.startPlace(item.id, this.tab === 'storage' ? 'storage' : 'catalog');
      });
      grid.appendChild(card);
      pending.push([img, item]);
    }

    // Render thumbnails a few per frame so the sheet opens instantly
    const token = (this.gridToken = Symbol());
    const step = () => {
      if (token !== this.gridToken) return;
      for (let i = 0; i < 4 && pending.length; i++) {
        const [img, item] = pending.shift();
        img.src = thumbnail(item);
        img.classList.remove('blank');
      }
      if (pending.length) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---------- feedback ----------
  toast(msg, ms = 1800) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => t.classList.add('hidden'), ms);
  }

  haptic(ms = 10) {
    if (navigator.vibrate) try { navigator.vibrate(ms); } catch (_) {}
  }
}
