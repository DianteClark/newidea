// Canvas renderer for the match-3 board: draws snapshots and animates engine steps.
import { sprites, drawGoo, drawWire, roundRect } from './sprites.js';
import { Sfx, haptic } from '../core/audio.js';

const PASS_MS = 62;     // time per cell when falling
const ease = {
  out: (t) => 1 - Math.pow(1 - t, 3),
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  back: (t) => { const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
};

export class BoardView {
  constructor(canvas, hooks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.hooks = hooks;          // { onSwap(a,b), onTap(x,y), goalAnchor(kind) -> {x,y}|null, onGoalPing(kind) }
    this.snap = null;
    this.pos = new Map();        // tileId -> {x, y, s, a} display overrides (cell units)
    this.popping = [];           // tiles being cleared
    this.fx = [];                // beams, rings, bolts
    this.particles = [];
    this.flyers = [];
    this.shakes = new Map();     // "x,y" -> until time
    this.highlight = null;       // hint
    this.boardShift = 0;         // for board transitions
    this.shakeAmt = 0;           // screen shake strength (px)
    this.pressed = null;         // cell under the finger
    this.texts = [];             // floating +N / combo text
    this.inputLocked = false;
    this.running = false;
    this.time = 0;
    this.bindInput();
    window.addEventListener('resize', () => this.resize());
  }

  // ------------------------------------------------------------ layout
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth, h = window.innerHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.dpr = dpr;
    this.vw = w; this.vh = h;
    this.layout();
  }

  layout() {
    if (!this.snap) return;
    const { W, H } = this.snap;
    const top = this.hooks.topInset?.() ?? 140;
    const bottom = this.hooks.bottomInset?.() ?? 40;
    const availW = this.vw - 14, availH = this.vh - top - bottom;
    this.cs = Math.floor(Math.min(availW / W, availH / H, 70));
    this.ox = Math.round((this.vw - this.cs * W) / 2);
    this.oy = Math.round(top + (availH - this.cs * H) / 2);
  }

  setSnapshot(snap) {
    const sizeChanged = !this.snap || snap.W !== this.snap.W || snap.H !== this.snap.H;
    this.snap = snap;
    if (sizeChanged) this.layout();
  }

  cellCenter(x, y) { return { x: this.ox + (x + 0.5) * this.cs, y: this.oy + (y + 0.5) * this.cs }; }

  // ------------------------------------------------------------ input
  bindInput() {
    const c = this.canvas;
    let start = null;
    c.addEventListener('pointerdown', (e) => {
      if (this.inputLocked || !this.snap) return;
      const cell = this.cellAt(e.clientX, e.clientY);
      if (!cell) return;
      start = { ...cell, sx: e.clientX, sy: e.clientY, done: false };
      this.pressed = [cell.x, cell.y];
      c.setPointerCapture?.(e.pointerId);
      this.hooks.onInteract?.();
    });
    c.addEventListener('pointermove', (e) => {
      if (!start || start.done || this.inputLocked) return;
      const dx = e.clientX - start.sx, dy = e.clientY - start.sy;
      const th = this.cs * 0.32;
      if (Math.abs(dx) < th && Math.abs(dy) < th) return;
      start.done = true;
      this.pressed = null;
      const [tx, ty] = Math.abs(dx) > Math.abs(dy) ? [start.x + Math.sign(dx), start.y] : [start.x, start.y + Math.sign(dy)];
      this.hooks.onSwap([start.x, start.y], [tx, ty]);
    });
    const end = () => {
      if (start && !start.done && !this.inputLocked) this.hooks.onTap(start.x, start.y);
      start = null;
      this.pressed = null;
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', () => { start = null; this.pressed = null; });
  }

  cellAt(sx, sy) {
    const r = this.canvas.getBoundingClientRect();
    const x = Math.floor((sx - r.left - this.ox) / this.cs);
    const y = Math.floor((sy - r.top - this.oy) / this.cs);
    if (!this.snap?.cells[y]?.[x]) return null;
    return { x, y };
  }

  // ------------------------------------------------------------ loop
  start() {
    if (this.running) return;
    this.running = true;
    this.resize();
    let last = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      const dt = Math.min(now - last, 50);
      last = now;
      this.time += dt;
      this.update(dt);
      this.draw();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop() { this.running = false; }

  update(dt) {
    const s = dt / 1000;
    for (const p of this.particles) {
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.x += p.vx * s; p.y += p.vy * s; p.vy += (p.g ?? 900) * s; p.life -= s * p.decay; p.rot += p.vr * s;
      if (p.drag) { p.vx *= 1 - p.drag * s; p.vy *= 1 - p.drag * s; }
      if (p.flutter) p.vx += Math.sin(this.time / 160 + p.seed) * 40 * s;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const t of this.texts) t.t += dt;
    this.texts = this.texts.filter((t) => t.t < t.dur);
    this.shakeAmt *= Math.pow(0.86, dt / 16);
    if (this.shakeAmt < 0.3) this.shakeAmt = 0;
    for (const f of this.fx) f.t += dt;
    this.fx = this.fx.filter((f) => f.t < f.dur);
    for (const f of this.flyers) f.t += dt;
    for (const b of this.banners ?? []) b.t += dt;
    if (this.banners) this.banners = this.banners.filter((b) => b.t < b.dur);
    const arrived = this.flyers.filter((f) => f.t >= f.dur);
    for (const f of arrived) this.hooks.onGoalPing?.(f.kind);
    this.flyers = this.flyers.filter((f) => f.t < f.dur);
  }

  // ------------------------------------------------------------ drawing
  draw() {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.vw, this.vh);
    if (!this.snap) return;
    const shx = this.shakeAmt ? (Math.random() * 2 - 1) * this.shakeAmt : 0;
    const shy = this.shakeAmt ? (Math.random() * 2 - 1) * this.shakeAmt : 0;
    ctx.save();
    ctx.translate(this.boardShift * this.vw + shx, shy);
    this.drawCells(ctx);
    this.drawTiles(ctx);
    this.drawOverlays(ctx);
    this.drawFx(ctx);
    this.drawParticles(ctx);
    this.drawTexts(ctx);
    ctx.restore();
    this.drawFlyers(ctx);
    this.drawBanners(ctx);
  }

  drawCells(ctx) {
    const { cells, W, H } = this.snap;
    const cs = this.cs;
    // board backing
    ctx.fillStyle = 'rgba(10, 14, 22, 0.55)';
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!cells[y][x]) continue;
      roundRect(ctx, this.ox + x * cs - 3, this.oy + y * cs - 3, cs + 6, cs + 6, 10);
      ctx.fill();
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = cells[y][x];
      if (!c) continue;
      const px = this.ox + x * cs, py = this.oy + y * cs;
      ctx.fillStyle = (x + y) % 2 ? 'rgba(70, 86, 110, 0.55)' : 'rgba(58, 72, 94, 0.55)';
      ctx.fillRect(px, py, cs, cs);
      if (c.g > 0) {
        ctx.fillStyle = c.g >= 2 ? '#2f6b22' : '#4f9a2e';
        roundRect(ctx, px + 1, py + 1, cs - 2, cs - 2, 8);
        ctx.fill();
      }
      if (c.pt) this.drawPortal(ctx, px, py + cs, '#b06cff');
      if (c.pf) this.drawPortal(ctx, px, py, '#4fd8ff');
    }
    // survivor exits
    if (this.hasSurvivors) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const c = cells[y][x];
        if (!c || !c.ex) continue;
        const cx = this.ox + (x + 0.5) * cs, cy = this.oy + (y + 1) * cs + 6;
        ctx.fillStyle = '#58d68d';
        ctx.beginPath(); ctx.moveTo(cx - 7, cy); ctx.lineTo(cx + 7, cy); ctx.lineTo(cx, cy + 8); ctx.closePath(); ctx.fill();
      }
    }
  }

  drawPortal(ctx, px, py, color) {
    const cs = this.cs;
    const t = this.time / 400;
    ctx.save();
    ctx.translate(px + cs / 2, py);
    ctx.scale(1, 0.32);
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.9 - i * 0.25;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, cs * (0.42 - i * 0.1) * (1 + 0.05 * Math.sin(t + i)), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  tileSprite(t) {
    if (t.kind === 'survivor') return sprites.survivor;
    if (t.special === 'flare') return sprites.flare;
    const set = sprites.tiles[t.color];
    if (!set) return null;
    if (t.special === 'grenade') return set.grenade;
    return set.plain;
  }

  drawTile(ctx, t, cx, cy, size, alpha = 1, sq = 0, flash = 0) {
    const sp = this.tileSprite(t);
    if (!sp) return;
    ctx.globalAlpha = alpha;
    if (sq && t.special !== 'flare') {
      // squash & stretch, anchored at the bottom
      const w = size * (1 + sq), h = size * (1 - sq);
      ctx.drawImage(sp, cx - w / 2, cy + size / 2 - h, w, h);
      if (t.special === 'rocketH' || t.special === 'rocketV') this.drawRocketMark(ctx, cx, cy, size, t.special === 'rocketH');
      ctx.globalAlpha = 1;
      return;
    }
    if (t.special === 'flare') {
      // rotating rays
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(this.time / 900);
      ctx.fillStyle = 'rgba(255, 220, 120, 0.5)';
      for (let i = 0; i < 8; i++) {
        ctx.rotate(Math.PI / 4);
        ctx.beginPath(); ctx.moveTo(0, -size * 0.06); ctx.lineTo(size * 0.55, 0); ctx.lineTo(0, size * 0.06); ctx.fill();
      }
      ctx.restore();
      const pulse = 1 + 0.06 * Math.sin(this.time / 160);
      ctx.drawImage(sp, cx - size * pulse / 2, cy - size * pulse / 2, size * pulse, size * pulse);
    } else {
      ctx.drawImage(sp, cx - size / 2, cy - size / 2, size, size);
    }
    if (t.special === 'rocketH' || t.special === 'rocketV') this.drawRocketMark(ctx, cx, cy, size, t.special === 'rocketH');
    if (flash > 0) {
      ctx.globalAlpha = flash;
      ctx.fillStyle = '#fff';
      roundRect(ctx, cx - size * 0.44, cy - size * 0.44, size * 0.88, size * 0.84, size * 0.2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawRocketMark(ctx, cx, cy, size, horiz) {
    ctx.save();
    ctx.translate(cx, cy);
    if (!horiz) ctx.rotate(Math.PI / 2);
    const glow = 0.6 + 0.4 * Math.sin(this.time / 140);
    ctx.fillStyle = `rgba(255,255,255,${0.75 * glow + 0.2})`;
    ctx.fillRect(-size * 0.36, -size * 0.07, size * 0.72, size * 0.14);
    ctx.fillStyle = '#fff';
    for (const d of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(d * size * 0.46, 0);
      ctx.lineTo(d * size * 0.28, -size * 0.16);
      ctx.lineTo(d * size * 0.28, size * 0.16);
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 2;
    ctx.strokeRect(-size * 0.36, -size * 0.07, size * 0.72, size * 0.14);
    ctx.restore();
  }

  drawTiles(ctx) {
    const { cells, W, H } = this.snap;
    const cs = this.cs;
    // clip to board so spawning tiles slide in from the top edge
    ctx.save();
    ctx.beginPath();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (cells[y][x]) ctx.rect(this.ox + x * cs - 1, this.oy + y * cs - 1, cs + 2, cs + 2);
    ctx.clip();
    const now = this.time;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = cells[y][x];
      if (!c?.t) continue;
      const o = this.pos.get(c.t.id);
      if (o?.hidden) continue;
      const tx = o ? o.x : x, ty = o ? o.y : y;
      let size = cs * 0.92 * (o?.s ?? 1);
      let cx = this.ox + (tx + 0.5) * cs, cy = this.oy + (ty + 0.5) * cs;
      if (this.highlight && this.highlight.some(([hx, hy]) => hx === x && hy === y)) {
        const k = Math.sin(now / 120);
        cy += k * 3; size *= 1 + 0.04 * k;
      }
      const sh = this.shakes.get(`${x},${y}`);
      if (sh && sh > now) cx += Math.sin(now / 18) * 3;
      if (this.pressed && this.pressed[0] === x && this.pressed[1] === y && !this.inputLocked) { size *= 1.12; cy -= 3; }
      this.drawTile(ctx, c.t, cx, cy, size, o?.a ?? 1, o?.sq ?? 0);
    }
    for (const p of this.popping) {
      if (p.t < 0) {   // waiting for the wave to reach it
        this.drawTile(ctx, p.tile, this.ox + (p.x + 0.5) * cs, this.oy + (p.y + 0.5) * cs, cs * 0.92);
        continue;
      }
      const k = Math.min(p.t / p.dur, 1);
      const sc = k < 0.35 ? 1 + ease.out(k / 0.35) * 0.28 : 1.28 * (1 - ease.inOut((k - 0.35) / 0.65));
      const flash = k < 0.4 ? 0.85 * (1 - k / 0.4) : 0;
      this.drawTile(ctx, p.tile, this.ox + (p.x + 0.5) * cs, this.oy + (p.y + 0.5) * cs, cs * 0.92 * Math.max(sc, 0), 1, 0, flash);
    }
    ctx.restore();
  }

  drawOverlays(ctx) {
    const { cells, W, H } = this.snap;
    const cs = this.cs;
    const now = this.time;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = cells[y][x];
      if (!c) continue;
      const px = this.ox + x * cs, py = this.oy + y * cs;
      const sh = this.shakes.get(`${x},${y}`);
      const jx = sh && sh > now ? Math.sin(now / 16) * 3 : 0;
      if (c.g > 0) {
        // slime splotches over the tile corners so goo is always visible
        const k = cs * (c.g >= 2 ? 0.36 : 0.28);
        drawGoo(ctx, px - k * 0.18, py - k * 0.18, k, c.g, x * 7 + y * 13);
        drawGoo(ctx, px + cs - k * 0.82, py + cs - k * 0.82, k, c.g, x * 3 + y * 5);
        if (c.g >= 2) drawGoo(ctx, px + cs - k * 0.82, py - k * 0.18, k * 0.8, c.g, x + y);
      }
      if (c.w) drawWire(ctx, px + 2 + jx, py + 2, cs - 4);
      if (c.b) {
        if (c.b.kind === 'crate') {
          const sp = sprites.crate[Math.min(c.b.hp, 3)];
          ctx.drawImage(sp, px + jx, py, cs, cs);
        } else if (c.b.kind === 'zombie') {
          const bob = Math.sin(now / 300 + x + y) * 1.5;
          ctx.drawImage(sprites.zombie, px + 2 + jx, py + 2 + bob, cs - 4, cs - 4);
        }
        if (c.b.hp > 1) this.drawPips(ctx, px, py, c.b.hp);
      }
    }
  }

  drawPips(ctx, px, py, n) {
    const cs = this.cs;
    const r = Math.max(cs * 0.11, 4);
    ctx.fillStyle = '#1b2230';
    ctx.beginPath(); ctx.arc(px + cs - r - 2, py + r + 2, r + 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `800 ${Math.round(r * 1.45)}px -apple-system, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(n), px + cs - r - 2, py + r + 2.5);
  }

  drawFx(ctx) {
    const cs = this.cs;
    for (const f of this.fx) {
      if (f.t < 0) continue;
      const k = f.t / f.dur;
      ctx.save();
      ctx.globalAlpha = 1 - k;
      if ((f.kind === 'row' || f.kind === 'col') && f.travel) {
        // two rocket heads fly out from the source, leaving a bright trail
        const c = this.cellCenter(f.x, f.y);
        const horiz = f.kind === 'row';
        const dist = f.t / f.rate * cs;
        const len = (horiz ? this.snap.W : this.snap.H) * cs;
        ctx.globalAlpha = Math.min(1, 2.2 - k * 2.2);
        ctx.globalCompositeOperation = 'lighter';
        for (const dir of [-1, 1]) {
          const hx = horiz ? c.x + dir * dist : c.x, hy = horiz ? c.y : c.y + dir * dist;
          if (Math.abs(horiz ? hx - c.x : hy - c.y) > len + cs) continue;
          const g = horiz ? ctx.createLinearGradient(c.x, 0, hx, 0) : ctx.createLinearGradient(0, c.y, 0, hy);
          g.addColorStop(0, 'rgba(255,170,60,0)');
          g.addColorStop(1, 'rgba(255,240,190,0.95)');
          ctx.fillStyle = g;
          const th = cs * 0.22;
          if (horiz) ctx.fillRect(Math.min(c.x, hx), c.y - th / 2, Math.abs(hx - c.x), th);
          else ctx.fillRect(c.x - th / 2, Math.min(c.y, hy), th, Math.abs(hy - c.y));
          const rg = ctx.createRadialGradient(hx, hy, 0, hx, hy, cs * 0.5);
          rg.addColorStop(0, 'rgba(255,255,255,1)');
          rg.addColorStop(0.4, 'rgba(255,200,90,0.8)');
          rg.addColorStop(1, 'rgba(255,120,30,0)');
          ctx.fillStyle = rg;
          ctx.beginPath(); ctx.arc(hx, hy, cs * 0.5, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      } else if (f.kind === 'ring') {
        const c = this.cellCenter(f.x, f.y);
        ctx.strokeStyle = f.color ?? '#fff';
        ctx.lineWidth = 6 * (1 - k) + 1;
        ctx.beginPath(); ctx.arc(c.x, c.y, cs * f.r * ease.out(k), 0, Math.PI * 2); ctx.stroke();
      } else if (f.kind === 'row' || f.kind === 'col') {
        const c = this.cellCenter(f.x, f.y);
        const wdt = cs * (0.5 - 0.35 * k);
        const g = f.kind === 'row'
          ? ctx.createLinearGradient(0, c.y - wdt, 0, c.y + wdt)
          : ctx.createLinearGradient(c.x - wdt, 0, c.x + wdt, 0);
        g.addColorStop(0, 'rgba(255,200,80,0)');
        g.addColorStop(0.5, 'rgba(255,250,220,1)');
        g.addColorStop(1, 'rgba(255,200,80,0)');
        ctx.fillStyle = g;
        if (f.kind === 'row') ctx.fillRect(this.ox - 10, c.y - wdt, this.snap.W * cs + 20, wdt * 2);
        else ctx.fillRect(c.x - wdt, this.oy - 10, wdt * 2, this.snap.H * cs + 20);
      } else if (f.kind === 'blast') {
        const c = this.cellCenter(f.x, f.y);
        const R = cs * (f.r + 0.6);
        ctx.globalCompositeOperation = 'lighter';
        const rg = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, R * ease.out(Math.min(k * 2, 1)));
        rg.addColorStop(0, 'rgba(255,255,230,0.95)');
        rg.addColorStop(0.5, 'rgba(255,170,60,0.6)');
        rg.addColorStop(1, 'rgba(255,90,20,0)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(c.x, c.y, R, 0, Math.PI * 2); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = '#fff3c4';
        ctx.lineWidth = 10 * (1 - k) + 1;
        ctx.beginPath(); ctx.arc(c.x, c.y, R * 1.1 * ease.out(k), 0, Math.PI * 2); ctx.stroke();
      } else if (f.kind === 'flare' || f.kind === 'flareAll') {
        const c = this.cellCenter(f.x, f.y);
        ctx.strokeStyle = '#fff2a8';
        ctx.lineWidth = 3;
        ctx.shadowColor = '#ffd36a'; ctx.shadowBlur = 10;
        const shown = Math.floor(f.t / (f.step ?? 22)) + 1;
        for (const [tx, ty] of (f.targets ?? []).slice(0, shown)) {
          const t = this.cellCenter(tx, ty);
          ctx.beginPath();
          ctx.moveTo(c.x, c.y);
          const mx = (c.x + t.x) / 2 + (Math.random() - 0.5) * 18, my = (c.y + t.y) / 2 + (Math.random() - 0.5) * 18;
          ctx.lineTo(mx, my); ctx.lineTo(t.x, t.y);
          ctx.stroke();
        }
        if (f.kind === 'flareAll') {
          ctx.fillStyle = 'rgba(255,255,230,0.7)';
          ctx.fillRect(0, 0, this.vw, this.vh);
        }
      } else if (f.kind === 'flash') {
        const c = this.cellCenter(f.x, f.y);
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.beginPath(); ctx.arc(c.x, c.y, cs * 0.6 * (1 + k), 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      if (p.delay > 0) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(Math.min(p.life, 1), 0);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.kind === 'spark') {
        ctx.globalCompositeOperation = 'lighter';
        const r = p.size * (0.6 + p.life * 0.6);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.35, p.color);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      } else if (p.kind === 'shard') {
        ctx.beginPath(); ctx.moveTo(-p.size / 2, p.size / 2); ctx.lineTo(0, -p.size / 2); ctx.lineTo(p.size / 2, p.size / 3); ctx.closePath(); ctx.fill();
      } else if (p.kind === 'confetti') {
        ctx.scale(1, Math.sin(this.time / 90 + p.seed));
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      } else {
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      }
      ctx.restore();
    }
  }

  drawTexts(ctx) {
    for (const t of this.texts) {
      if (t.t < 0) continue;
      const k = t.t / t.dur;
      const sc = k < 0.18 ? ease.back(k / 0.18) : 1;
      ctx.save();
      ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      ctx.translate(t.x, t.y - ease.out(k) * (t.rise ?? 40));
      ctx.scale(sc, sc);
      ctx.font = `900 ${t.size}px -apple-system, "SF Pro Rounded", sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(4, t.size * 0.18); ctx.strokeStyle = 'rgba(20,12,4,0.85)'; ctx.lineJoin = 'round';
      ctx.strokeText(t.text, 0, 0);
      ctx.fillStyle = t.color ?? '#fff';
      ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }
  }

  drawBanners(ctx) {
    for (const f of this.banners ?? []) {
      const k = f.t / f.dur;
      ctx.save();
      ctx.globalAlpha = k < 0.8 ? 1 : (1 - k) / 0.2;
      ctx.font = `900 ${f.size}px -apple-system, "SF Pro Rounded", sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const y = (f.y ?? this.vh * 0.42) - 20 * ease.out(Math.min(k * 2, 1));
      const sc = k < 0.15 ? ease.back(k / 0.15) : 1;
      ctx.translate(this.vw / 2, y); ctx.scale(sc, sc);
      ctx.lineWidth = 9; ctx.lineJoin = 'round'; ctx.strokeStyle = '#3a1a00'; ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color ?? '#ffcf4a'; ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
  }

  drawFlyers(ctx) {
    for (const f of this.flyers) {
      if (f.t < 0) continue;
      const k = ease.inOut(Math.min(f.t / f.dur, 1));
      const x = f.x0 + (f.x1 - f.x0) * k;
      const y = f.y0 + (f.y1 - f.y0) * k - Math.sin(k * Math.PI) * 60;
      const s = f.size * (1 - 0.4 * k);
      if (f.sprite) ctx.drawImage(f.sprite, x - s / 2, y - s / 2, s, s);
    }
  }

  // ------------------------------------------------------------ effects helpers
  burst(cx, cy, color, n = 8, speed = 260, delay = 0) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      this.particles.push({
        kind: i % 2 ? 'shard' : 'square',
        x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 180,
        size: 5 + Math.random() * 7, color, life: 1, decay: 1.5 + Math.random(), rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14, delay,
      });
    }
  }

  fly(kind, sprite, x, y) {
    const anchor = this.hooks.goalAnchor?.(kind);
    if (!anchor || this.flyers.length > 40) return;
    this.flyers.push({ kind, sprite, x0: x + this.boardShift * this.vw, y0: y, x1: anchor.x, y1: anchor.y, t: -Math.random() * 120 - (this._flyDelay ?? 0), dur: 560, size: this.cs * 0.8 });
  }

  bannerText(text, { color, size = 46, dur = 1300, y } = {}) {
    (this.banners ??= []).push({ text, color, size, t: 0, dur, y });
  }

  floatText(x, y, text, { color = '#fff', size = 22, dur = 900, delay = 0, rise = 40 } = {}) {
    this.texts.push({ x, y, text, color, size, dur, t: -delay, rise });
  }

  shake(amount) { this.shakeAmt = Math.max(this.shakeAmt, amount); }

  sparkle(cx, cy, color, n = 6, speed = 220, delay = 0) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.8);
      this.particles.push({ kind: 'spark', x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 120, drag: 2.5,
        size: 5 + Math.random() * 6, color, life: 1, decay: 1.8 + Math.random(), rot: 0, vr: 0, delay });
    }
  }

  confetti(n = 140) {
    const cols = ['#ff5a6a', '#ffd23f', '#3fb56b', '#3f9ff0', '#a477e6', '#f0932b', '#ffffff'];
    for (let i = 0; i < n; i++) {
      this.particles.push({ kind: 'confetti', x: Math.random() * this.vw, y: -20 - Math.random() * this.vh * 0.5,
        vx: (Math.random() - 0.5) * 60, vy: 60 + Math.random() * 120, g: 60, flutter: true, seed: Math.random() * 10,
        size: 8 + Math.random() * 7, color: cols[i % cols.length], life: 3 + Math.random(), decay: 0.55, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 6 });
    }
  }

  // ------------------------------------------------------------ step playback
  wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

  tween(ms, fn) {
    return new Promise((resolve) => {
      const start = performance.now();
      const step = (now) => {
        const t = Math.min((now - start) / ms, 1);
        fn(t);
        if (t < 1) requestAnimationFrame(step); else resolve();
      };
      requestAnimationFrame(step);
    });
  }

  async play(steps) {
    this.combo = 0;
    for (const s of steps) {
      switch (s.t) {
        case 'swap': Sfx.play('swap', { vol: 0.7 }); await this.animSwap(s, false); break;
        case 'swapBack': Sfx.play('invalid', { vol: 0.5 }); haptic(20); await this.animSwap(s, true); break;
        case 'nudge': this.shakeCell(s.a); this.shakeCell(s.b); Sfx.play('invalid', { vol: 0.4 }); await this.wait(150); break;
        case 'clear': await this.animClear(s); break;
        case 'fall': await this.animFall(s); break;
        case 'convert': await this.animConvert(s); break;
        case 'shuffle': Sfx.play('shuffle'); await this.animShuffle(s); break;
        case 'nextBoard': await this.animNextBoard(s); break;
        default: if (s.snap) this.setSnapshot(s.snap);
      }
      this.hooks.onStep?.(s);
    }
  }

  shakeCell([x, y], ms = 260) { this.shakes.set(`${x},${y}`, this.time + ms); }

  async animSwap(s, back) {
    const [ax, ay] = s.a, [bx, by] = s.b;
    this.setSnapshot(s.snap);
    const ta = this.snap.cells[ay][ax].t, tb = this.snap.cells[by][bx].t;
    this.pos.set(ta.id, { x: bx, y: by });
    this.pos.set(tb.id, { x: ax, y: ay });
    await this.tween(back ? 190 : 140, (t) => {
      const k = back ? ease.inOut(t) : ease.out(t);
      this.pos.set(ta.id, { x: bx + (ax - bx) * k, y: by + (ay - by) * k, s: 1 + 0.14 * Math.sin(t * Math.PI) });
      this.pos.set(tb.id, { x: ax + (bx - ax) * k, y: ay + (by - ay) * k, s: 1 - 0.1 * Math.sin(t * Math.PI) });
    });
    this.pos.delete(ta.id); this.pos.delete(tb.id);
  }

  // Work out when each cell gets hit, so rockets sweep and chains ripple outward.
  timing(s) {
    const ROCKET = 34, BLAST = 55, BOLT = 22, CAP = 950;
    const at = new Map();                 // "x,y" -> ms
    const key = (x, y) => `${x},${y}`;
    const fx = s.fx.map((f) => ({ ...f }));
    for (const f of fx) {
      f.start = Math.min(at.get(key(f.x, f.y)) ?? 0, CAP);
      const set = (x, y, ms) => { const k = key(x, y); if (!at.has(k) || at.get(k) > ms) at.set(k, Math.min(ms, CAP)); };
      if (f.kind === 'row') { f.rate = ROCKET; for (let x = 0; x < this.snap.W; x++) set(x, f.y, f.start + Math.abs(x - f.x) * ROCKET); }
      if (f.kind === 'col') { f.rate = ROCKET; for (let y = 0; y < this.snap.H; y++) set(f.x, y, f.start + Math.abs(y - f.y) * ROCKET); }
      if (f.kind === 'blast') for (let dy = -f.r; dy <= f.r; dy++) for (let dx = -f.r; dx <= f.r; dx++) set(f.x + dx, f.y + dy, f.start + 60 + Math.max(Math.abs(dx), Math.abs(dy)) * BLAST);
      if (f.kind === 'flare' || f.kind === 'flareAll') {
        f.step = Math.max(8, Math.min(BOLT, 500 / Math.max(f.targets?.length ?? 1, 1)));
        (f.targets ?? []).forEach(([x, y], i) => set(x, y, f.start + 120 + i * f.step));
        if (f.kind === 'flareAll') for (let y = 0; y < this.snap.H; y++) for (let x = 0; x < this.snap.W; x++) set(x, y, f.start + 150 + (x + y) * 15);
      }
    }
    return { at: (x, y) => at.get(key(x, y)) ?? 0, fx };
  }

  async animClear(s) {
    const cs = this.cs;
    const { at, fx } = this.timing(s);
    let end = 230;

    // effects, each starting when the wave reaches its source
    for (const f of fx) {
      const delay = f.start;
      if (f.kind === 'row' || f.kind === 'col') {
        const len = (f.kind === 'row' ? this.snap.W : this.snap.H);
        const dur = len * f.rate + 220;
        this.fx.push({ ...f, travel: true, t: -delay, dur });
        Sfx.later(delay, 'rocket', { vol: 0.7, rate: 0.95 + Math.random() * 0.15 });
        setTimeout(() => { this.shake(5); haptic(15); }, delay);
        end = Math.max(end, delay + dur * 0.6);
      } else if (f.kind === 'blast') {
        this.fx.push({ ...f, t: -delay, dur: 520 });
        this.fx.push({ kind: 'ring', x: f.x, y: f.y, r: f.r + 1.5, color: '#ffe7a8', t: -delay - 80, dur: 500 });
        Sfx.later(delay, f.r >= 3 ? 'boom' : 'blast', { vol: 1 });
        setTimeout(() => { this.shake(f.r >= 3 ? 16 : 11); haptic(f.r >= 3 ? [30, 30, 40] : 35); }, delay);
        const c = this.cellCenter(f.x, f.y);
        this.sparkle(c.x, c.y, '#ffb347', 14, 420, delay);
        end = Math.max(end, delay + 60 + (f.r + 1) * 55 + 260);
      } else if (f.kind === 'flare' || f.kind === 'flareAll') {
        const dur = 120 + (f.targets?.length ?? 0) * f.step + 300;
        this.fx.push({ ...f, t: -delay, dur });
        Sfx.later(delay, 'flare', { vol: 0.9 });
        setTimeout(() => { this.shake(f.kind === 'flareAll' ? 20 : 9); haptic([20, 20, 20]); }, delay);
        end = Math.max(end, delay + dur);
      }
    }

    // specials being made: matched tiles slide into the new spot first
    if (s.created.length) {
      const items = [];
      for (const cr of s.created) {
        for (const [fx2, fy] of cr.from) {
          const cl = s.cleared.find((c) => c.x === fx2 && c.y === fy);
          if (cl) items.push({ tile: { id: cl.id, kind: 'res', color: cl.color, special: cl.special }, x: cl.x, y: cl.y, t: -1, dur: 1e9, from: [cl.x, cl.y], to: [cr.x, cr.y] });
        }
      }
      this.popping.push(...items);
      this.hideIds(s.cleared.map((c) => c.id));
      await this.tween(150, (t) => {
        const k = ease.inOut(t);
        for (const it of items) { it.x = it.from[0] + (it.to[0] - it.from[0]) * k; it.y = it.from[1] + (it.to[1] - it.from[1]) * k; }
      });
      this.popping = this.popping.filter((p) => !items.includes(p));
      for (const cr of s.created) {
        const c = this.cellCenter(cr.x, cr.y);
        this.fx.push({ kind: 'ring', x: cr.x, y: cr.y, r: 1.2, color: '#fff', t: 0, dur: 350 });
        this.sparkle(c.x, c.y, '#fff3b0', 12, 300);
        const label = { rocketH: 'Rocket!', rocketV: 'Rocket!', grenade: 'Grenade!', flare: 'Flare!' }[cr.tile.special];
        this.floatText(c.x, c.y - cs * 0.3, label, { color: '#ffe38a', size: 20, dur: 900 });
      }
      Sfx.play('special', { vol: 0.8 });
      haptic(25);
    }

    // matched / blasted tiles
    const createdFrom = new Set(s.created.flatMap((c) => c.from.map(([x, y]) => `${x},${y}`)));
    const matchGroups = new Map();
    let pops = 0;
    for (const c of s.cleared) {
      const delay = c.cause === 'match' ? 0 : at(c.x, c.y);
      const center = this.cellCenter(c.x, c.y);
      const color = c.color >= 0 ? sprites.tiles[c.color].color : '#ffd36a';
      if (!createdFrom.has(`${c.x},${c.y}`)) {
        this.popping.push({ tile: { id: c.id, kind: 'res', color: c.color, special: c.special }, x: c.x, y: c.y, t: -delay, dur: 230 });
        pops++;
      }
      this.burst(center.x, center.y, color, c.cause === 'match' ? 7 : 5, 300, delay + 90);
      this.sparkle(center.x, center.y, color, 3, 160, delay + 70);
      if (c.color >= 0) { this._flyDelay = delay + 60; this.fly(`res:${c.color}`, sprites.tiles[c.color].plain, center.x, center.y); this._flyDelay = 0; }
      if (c.cause === 'match' && c.color >= 0) {
        const g = matchGroups.get(c.color) ?? { n: 0, x: 0, y: 0 };
        g.n++; g.x += center.x; g.y += center.y;
        matchGroups.set(c.color, g);
      }
      end = Math.max(end, delay + 240);
    }
    // +N numbers over each matched colour
    for (const [color, g] of matchGroups) {
      this.floatText(g.x / g.n, g.y / g.n, `+${g.n}`, { color: sprites.tiles[color].color, size: 18 + Math.min(g.n, 8) * 1.5, delay: 60 });
    }

    for (const h of s.hits) {
      const delay = at(h.x, h.y);
      const center = this.cellCenter(h.x, h.y);
      setTimeout(() => this.shakeCell([h.x, h.y]), delay);
      if (h.kind === 'crate') {
        this.burst(center.x, center.y, '#b9773e', h.hp <= 0 ? 16 : 7, 330, delay);
        Sfx.later(delay, 'crate', { vol: 0.8, rate: 0.9 + Math.random() * 0.2 });
        if (h.hp <= 0) { this._flyDelay = delay; this.fly('crate', sprites.crate[1], center.x, center.y); this._flyDelay = 0; }
      }
      if (h.kind === 'zombie') {
        this.burst(center.x, center.y, '#5e8f3a', h.hp <= 0 ? 18 : 7, 330, delay);
        Sfx.later(delay, 'zombie', { vol: 0.9, rate: 0.9 + Math.random() * 0.2 });
        if (h.hp <= 0) { this._flyDelay = delay; this.fly('zombie', sprites.icons.zombie, center.x, center.y); this._flyDelay = 0; this.floatText(center.x, center.y, 'Splat!', { color: '#9be15d', size: 18, delay }); }
      }
      if (h.kind === 'goo') {
        this.burst(center.x, center.y, '#7ed957', 8, 220, delay);
        Sfx.later(delay, 'goo', { vol: 0.8, rate: 1 + Math.random() * 0.3 });
        this._flyDelay = delay; this.fly('goo', sprites.icons.goo, center.x, center.y); this._flyDelay = 0;
      }
      if (h.kind === 'wire') {
        this.burst(center.x, center.y, '#c9d1dc', 10, 280, delay);
        Sfx.later(delay, 'wire', { vol: 0.8, rate: 1 + Math.random() * 0.2 });
        this._flyDelay = delay; this.fly('wire', sprites.icons.wire, center.x, center.y); this._flyDelay = 0;
      }
    }
    for (const r of s.rescued ?? []) {
      const center = this.cellCenter(r.x, r.y);
      this.sparkle(center.x, center.y, '#7dffb0', 18, 300);
      this.floatText(center.x, center.y - cs * 0.3, 'Saved!', { color: '#7dffb0', size: 22 });
      this.fly('survivor', sprites.survivor, center.x, center.y);
      Sfx.play('rescue');
      haptic([20, 40, 20]);
    }

    if (s.cleared.length) {
      this.combo++;
      const rate = Math.min(0.9 + this.combo * 0.09, 1.7);
      Sfx.play('match', { vol: 0.75, rate });
      Sfx.play('match2', { vol: 0.35, rate });
      if (this.combo >= 2) {
        this.floatText(this.vw / 2, this.oy - 6, `Combo x${this.combo}`, { color: this.combo >= 5 ? '#ff7ad9' : '#ffd23f', size: 22 + Math.min(this.combo, 6) * 2, dur: 800, rise: 20 });
        if (this.combo >= 3) Sfx.play('combo', { vol: 0.35, rate: 0.9 + this.combo * 0.05 });
      }
      if (pops >= 10) this.shake(4);
    }

    this.hideIds(s.cleared.map((c) => c.id));
    this.setSnapshot(s.snap);
    const start = performance.now();
    await this.tween(end, (t) => { for (const p of this.popping) p.t = t * end - (p.t0 ?? (p.t0 = -p.t)); });
    this.popping = [];
    for (const c of s.cleared) this.pos.delete(c.id);
    const elapsed = performance.now() - start;
    if (elapsed < end) await this.wait(end - elapsed);
  }

  hideIds(ids) { for (const id of ids) this.pos.set(id, { ...(this.pos.get(id) ?? {}), hidden: true }); }

  async animFall(s) {
    this.setSnapshot(s.snap);
    let maxPass = 0;
    const paths = s.paths;
    for (const p of paths) maxPass = Math.max(maxPass, p[p.length - 1][0]);
    const minPass = Math.min(...paths.map((p) => p[0][0]));
    const span = Math.max(maxPass - minPass, 1);
    const dur = span * PASS_MS + 40;
    const tileIdAt = (x, y) => this.snap.cells[y][x]?.t?.id;
    const tracks = paths.map((p) => {
      const [, ex, ey] = p[p.length - 1];
      return { id: tileIdAt(ex, ey), p, landed: false };
    }).filter((tr) => tr.id != null);
    for (const tr of tracks) { const [, x, y] = tr.p[0]; this.pos.set(tr.id, { x, y }); }
    let landedCount = 0;
    await this.tween(dur, (t) => {
      // gentle acceleration: tiles speed up as they fall
      const pass = minPass + Math.pow(t, 1.25) * (dur / PASS_MS);
      for (const tr of tracks) {
        const p = tr.p;
        let i = 0;
        while (i < p.length - 1 && p[i + 1][0] <= pass) i++;
        if (i >= p.length - 1) {
          const [, x, y] = p[p.length - 1];
          if (!tr.landed) { tr.landed = performance.now(); landedCount++; }
          const since = (performance.now() - tr.landed) / 170;
          const sq = since < 1 ? Math.sin(since * Math.PI) * 0.16 * (1 - since) : 0;
          this.pos.set(tr.id, { x, y, sq });
          continue;
        }
        const [p0, x0, y0] = p[i], [p1, x1, y1, portal] = p[i + 1];
        const k = Math.max(0, Math.min((pass - p0) / (p1 - p0), 1));
        if (portal) {
          if (k < 0.5) this.pos.set(tr.id, { x: x0, y: y0 + k, s: 1 - k * 1.6 });
          else this.pos.set(tr.id, { x: x1, y: y1 - (1 - k), s: (k - 0.5) * 2 });
        } else {
          this.pos.set(tr.id, { x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k, sq: -0.06 });
        }
      }
    });
    Sfx.play('land', { vol: 0.35, rate: 0.9 + Math.random() * 0.2 });
    // finish the landing squash for tiles that touched down last
    await this.tween(150, (t) => {
      for (const tr of tracks) {
        const since = (performance.now() - (tr.landed || performance.now())) / 170;
        const sq = since < 1 ? Math.sin(since * Math.PI) * 0.16 * (1 - since) : 0;
        this.pos.set(tr.id, { ...this.cellOf(tr.id), sq });
      }
    });
    for (const tr of tracks) this.pos.delete(tr.id);
  }

  cellOf(id) {
    const { cells } = this.snap;
    for (let y = 0; y < cells.length; y++) for (let x = 0; x < cells[y].length; x++) if (cells[y][x]?.t?.id === id) return { x, y };
    return { x: 0, y: 0 };
  }

  async animConvert(s) {
    this.setSnapshot(s.snap);
    s.cells.forEach(([x, y], i) => {
      const c = this.cellCenter(x, y);
      this.fx.push({ kind: 'ring', x, y, r: 0.9, color: '#fff3b0', t: -i * 25, dur: 300 });
      this.sparkle(c.x, c.y, '#ffe38a', 6, 200, i * 25);
    });
    Sfx.play('special', { vol: 0.7, rate: 1.1 });
    await this.wait(280 + Math.min(s.cells.length * 25, 400));
  }

  async animShuffle(s) {
    const before = new Map();
    if (this.snap) this.snap.cells.forEach((row, y) => row.forEach((c, x) => { if (c?.t) before.set(c.t.id, { x, y }); }));
    this.setSnapshot(s.snap);
    this.bannerText('Shuffle!', { size: 40, dur: 900 });
    const items = [];
    this.snap.cells.forEach((row, y) => row.forEach((c, x) => { if (c?.t && before.has(c.t.id)) items.push({ id: c.t.id, from: before.get(c.t.id), to: { x, y } }); }));
    await this.tween(520, (t) => {
      const k = ease.inOut(t);
      for (const it of items) this.pos.set(it.id, { x: it.from.x + (it.to.x - it.from.x) * k, y: it.from.y + (it.to.y - it.from.y) * k, s: 1 - 0.35 * Math.sin(t * Math.PI) });
    });
    for (const it of items) this.pos.delete(it.id);
  }

  async animNextBoard(s) {
    this.bannerText('Board cleared!', { size: 38, dur: 1100, color: '#7dffb0' });
    Sfx.play('board');
    this.confetti(50);
    await this.wait(800);
    await this.tween(320, (t) => { this.boardShift = -ease.inOut(t); });
    this.pos.clear();
    this.setSnapshot(s.snap);
    this.layout();
    this.boardShift = 0;
    await this.introDrop();
  }

  // Tiles rain in from above at the start of a board
  async introDrop() {
    const { cells, H } = this.snap;
    const items = [];
    cells.forEach((row, y) => row.forEach((c, x) => { if (c?.t) items.push({ id: c.t.id, x, y, delay: (H - y) * 35 + x * 12 }); }));
    for (const it of items) this.pos.set(it.id, { x: it.x, y: it.y - H - 1 });
    const total = 420 + Math.max(...items.map((i) => i.delay), 0);
    await this.tween(total, (t) => {
      const ms = t * total;
      for (const it of items) {
        const k = Math.max(0, Math.min((ms - it.delay) / 420, 1));
        const e = ease.back(k);
        this.pos.set(it.id, { x: it.x, y: it.y - (H + 1) * (1 - e) });
      }
    });
    for (const it of items) this.pos.delete(it.id);
    Sfx.play('land', { vol: 0.5 });
  }
}
