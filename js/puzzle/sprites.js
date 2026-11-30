// Builds 2D sprites for the puzzle from the 3D models (so puzzle art matches the camp).
import { buildParts } from '../base/models.js';
import { renderObject } from '../base/thumbs.js';
import { RES } from './engine.js';

export const PUZZLE_MODELS = [
  'survival/resource-wood', 'survival/resource-stone-large', 'food/can', 'survival/bottle-large',
  'factory/cog-a', 'blaster/clip-small', 'blaster/grenade-a',
  'survival/box', 'survival/box-large', 'survival/chest',
  'graveyard/character-zombie', 'graveyard/character-keeper',
];

export const RES_STYLE = {
  wood:  { color: '#e0913d', dark: '#9c5a1c', name: 'Wood',  icon: [{ m: 'survival/resource-wood', s: 1 }], dir: [0.6, 1, 1] },
  stone: { color: '#9aa6ba', dark: '#5c6678', name: 'Stone', icon: [{ m: 'survival/resource-stone-large', s: 1 }] },
  food:  { color: '#e6574e', dark: '#9e2a24', name: 'Food',  icon: [{ m: 'food/can', s: 1 }], dir: [1, 0.7, 1] },
  water: { color: '#3f9ff0', dark: '#1d5d9c', name: 'Water', icon: [{ m: 'survival/bottle-large', s: 1 }], dir: [1, 0.5, 1] },
  scrap: { color: '#a477e6', dark: '#62399e', name: 'Scrap', icon: [{ m: 'factory/cog-a', s: 1 }], dir: [0.4, 1, 0.6] },
  ammo:  { color: '#efcb3e', dark: '#a07f0d', name: 'Ammo',  icon: [{ m: 'blaster/clip-small', s: 1 }], dir: [1, 0.8, 0.5] },
};

const S = 128;   // sprite resolution
export const sprites = { tiles: [], icons: {}, ready: false };

function canvas(w = S, h = S) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
export { roundRect };

function gem(style) {
  const c = canvas();
  const ctx = c.getContext('2d');
  const m = 6, r = 26;
  // bevel base
  ctx.fillStyle = style.dark;
  roundRect(ctx, m, m + 4, S - m * 2, S - m * 2 - 2, r);
  ctx.fill();
  // face
  const g = ctx.createLinearGradient(0, m, 0, S - m);
  g.addColorStop(0, style.color);
  g.addColorStop(1, shade(style.color, -0.18));
  ctx.fillStyle = g;
  roundRect(ctx, m, m, S - m * 2, S - m * 2 - 6, r);
  ctx.fill();
  // gloss
  ctx.save();
  roundRect(ctx, m, m, S - m * 2, S - m * 2 - 6, r);
  ctx.clip();
  const gl = ctx.createLinearGradient(0, m, 0, S * 0.5);
  gl.addColorStop(0, 'rgba(255,255,255,0.35)');
  gl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gl;
  ctx.fillRect(m, m, S, S * 0.45);
  ctx.restore();
  return c;
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const f = (v) => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

function iconOf(parts, dir, size = 160) {
  return trim(renderObject(buildParts(parts), { size, dir: dir ?? [1, 0.85, 1], pad: 1 }));
}

// Crop to the visible pixels and centre in a square, so every icon fills its tile.
function trim(src) {
  const w = src.width, h = src.height;
  const data = src.getContext('2d').getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return src;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, side = Math.max(bw, bh);
  const out = canvas(side, side);
  out.getContext('2d').drawImage(src, x0, y0, bw, bh, (side - bw) / 2, (side - bh) / 2, bw, bh);
  return out;
}

function compose(base, icon, scale = 0.74, dy = -3) {
  const c = canvas();
  const ctx = c.getContext('2d');
  if (base) ctx.drawImage(base, 0, 0);
  const w = S * scale;
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 3;
  ctx.drawImage(icon, (S - w) / 2, (S - w) / 2 + dy, w, w);
  return c;
}

export function buildSprites() {
  if (sprites.ready) return sprites;
  // Resource tiles
  RES.forEach((res, i) => {
    const st = RES_STYLE[res];
    const icon = iconOf(st.icon, st.dir);
    sprites.icons[res] = compose(null, icon, 0.92, 0);
    sprites.tiles[i] = { plain: compose(gem(st), icon, 0.66), gem: gem(st), color: st.color };
  });
  // Grenade (colored gem + grenade)
  const grenadeIcon = iconOf([{ m: 'blaster/grenade-a', s: 1 }], [1, 0.6, 0.8]);
  RES.forEach((res, i) => { sprites.tiles[i].grenade = compose(sprites.tiles[i].gem, grenadeIcon, 0.7); });
  sprites.icons.grenade = compose(null, grenadeIcon, 0.9, 0);
  // Flare: glowing orb
  sprites.flare = flareSprite();
  // Blockers & survivors
  sprites.crate = [null,
    compose(null, iconOf([{ m: 'survival/box', s: 1 }]), 0.9, 0),
    compose(null, iconOf([{ m: 'survival/box-large', s: 1 }], [1, 0.8, 0.6]), 0.92, 0),
    compose(null, iconOf([{ m: 'survival/chest', s: 1 }]), 0.9, 0)];
  const zIcon = iconOf([{ m: 'graveyard/character-zombie', s: 1 }], [0.5, 0.35, 1]);
  sprites.zombie = compose(badge('#3d5a2a', '#24361a'), zIcon, 0.72, 0);
  sprites.icons.zombie = compose(null, zIcon, 0.95, 0);
  const sIcon = iconOf([{ m: 'graveyard/character-keeper', s: 1 }], [0.5, 0.35, 1]);
  sprites.survivor = compose(badge('#2f8f5a', '#1c5a37'), sIcon, 0.72, 0);
  sprites.icons.survivor = compose(null, sIcon, 0.95, 0);
  sprites.icons.crate = sprites.crate[1];
  sprites.icons.goo = gooIcon();
  sprites.icons.wire = wireIcon();
  sprites.ready = true;
  return sprites;
}

function badge(color, dark) {
  const c = canvas();
  const ctx = c.getContext('2d');
  ctx.fillStyle = dark;
  ctx.beginPath(); ctx.arc(S / 2, S / 2 + 4, S / 2 - 8, 0, Math.PI * 2); ctx.fill();
  const g = ctx.createLinearGradient(0, 8, 0, S - 8);
  g.addColorStop(0, shade(color, 0.15)); g.addColorStop(1, color);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 8, 0, Math.PI * 2); ctx.fill();
  return c;
}

function flareSprite() {
  const c = canvas();
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2 - 6);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.25, '#fff3b0');
  g.addColorStop(0.55, '#ff9a2e');
  g.addColorStop(0.85, '#e0302a');
  g.addColorStop(1, 'rgba(224,48,42,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 4, 0, Math.PI * 2); ctx.fill();
  return c;
}

function gooIcon() {
  const c = canvas();
  const ctx = c.getContext('2d');
  drawGoo(ctx, 8, 8, S - 16, 1, 3);
  return c;
}

function wireIcon() {
  const c = canvas();
  const ctx = c.getContext('2d');
  drawWire(ctx, 10, 10, S - 20);
  return c;
}

// Shared drawing helpers used by the renderer too
export function drawGoo(ctx, x, y, size, layers, seed) {
  const col = layers >= 2 ? '#3f8a2c' : '#6fc43f';
  const rim = layers >= 2 ? '#2a5f1d' : '#4f9a2a';
  ctx.save();
  ctx.fillStyle = rim;
  blob(ctx, x + size / 2, y + size / 2 + size * 0.03, size * 0.5, seed);
  ctx.fillStyle = col;
  blob(ctx, x + size / 2, y + size / 2, size * 0.47, seed);
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath(); ctx.arc(x + size * 0.32, y + size * 0.3, size * 0.08, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function blob(ctx, cx, cy, r, seed) {
  ctx.beginPath();
  const n = 10;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 0.86 + 0.14 * Math.sin(a * 3 + seed * 1.7) * Math.cos(a * 2 + seed);
    const px = cx + Math.cos(a) * r * k, py = cy + Math.sin(a) * r * k;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

export function drawWire(ctx, x, y, size) {
  ctx.save();
  ctx.lineCap = 'round';
  const lines = [[0.08, 0.3, 0.92, 0.7], [0.08, 0.7, 0.92, 0.3]];
  for (const [a, b, c, d] of lines) {
    ctx.strokeStyle = '#2b2f36'; ctx.lineWidth = size * 0.075;
    ctx.beginPath(); ctx.moveTo(x + a * size, y + b * size); ctx.lineTo(x + c * size, y + d * size); ctx.stroke();
    ctx.strokeStyle = '#b8c0cc'; ctx.lineWidth = size * 0.04;
    ctx.beginPath(); ctx.moveTo(x + a * size, y + b * size); ctx.lineTo(x + c * size, y + d * size); ctx.stroke();
    // barbs
    for (let t = 0.2; t < 0.9; t += 0.2) {
      const px = x + (a + (c - a) * t) * size, py = y + (b + (d - b) * t) * size;
      ctx.strokeStyle = '#d8dee8'; ctx.lineWidth = size * 0.03;
      ctx.beginPath(); ctx.moveTo(px - size * 0.05, py - size * 0.05); ctx.lineTo(px + size * 0.05, py + size * 0.05); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(px + size * 0.05, py - size * 0.05); ctx.lineTo(px - size * 0.05, py + size * 0.05); ctx.stroke();
    }
  }
  ctx.restore();
}
