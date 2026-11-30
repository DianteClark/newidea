// Canvas renderer for the match-3 board: draws snapshots and animates engine steps.
import { sprites, drawGoo, drawWire, roundRect } from './sprites.js';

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
      c.setPointerCapture?.(e.pointerId);
      this.hooks.onInteract?.();
    });
    c.addEventListener('pointermove', (e) => {
      if (!start || start.done || this.inputLocked) return;
      const dx = e.clientX - start.sx, dy = e.clientY - start.sy;
      const th = this.cs * 0.32;
      if (Math.abs(dx) < th && Math.abs(dy) < th) return;
      start.done = true;
      const [tx, ty] = Math.abs(dx) > Math.abs(dy) ? [start.x + Math.sign(dx), start.y] : [start.x, start.y + Math.sign(dy)];
      this.hooks.onSwap([start.x, start.y], [tx, ty]);
    });
    const end = () => {
      if (start && !start.done && !this.inputLocked) this.hooks.onTap(start.x, start.y);
      start = null;
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', () => { start = null; });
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
      p.x += p.vx * s; p.y += p.vy * s; p.vy += 900 * s; p.life -= s * p.decay; p.rot += p.vr * s;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const f of this.fx) f.t += dt;
    this.fx = this.fx.filter((f) => f.t < f.dur);
    for (const f of this.flyers) f.t += dt;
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
    ctx.save();
    ctx.translate(this.boardShift * this.vw, 0);
    this.drawCells(ctx);
    this.drawTiles(ctx);
    this.drawOverlays(ctx);
    ctx.restore();
    this.drawFx(ctx);
    this.drawParticles(ctx);
    this.drawFlyers(ctx);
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

  drawTile(ctx, t, cx, cy, size, alpha = 1) {
    const sp = this.tileSprite(t);
    if (!sp) return;
    ctx.globalAlpha = alpha;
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
      if (o?.squash) { size *= 1; }
      this.drawTile(ctx, c.t, cx, cy, size, o?.a ?? 1);
    }
    for (const p of this.popping) {
      const k = Math.min(p.t / p.dur, 1);
      const s = k < 0.3 ? 1 + k * 0.6 : (1.18 * (1 - (k - 0.3) / 0.7));
      this.drawTile(ctx, p.tile, this.ox + (p.x + 0.5) * cs, this.oy + (p.y + 0.5) * cs, cs * 0.96 * Math.max(s, 0), 1 - k * 0.4);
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
      const k = f.t / f.dur;
      ctx.save();
      ctx.globalAlpha = 1 - k;
      if (f.kind === 'row' || f.kind === 'col') {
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
        ctx.strokeStyle = '#ffd37a';
        ctx.lineWidth = 8 * (1 - k) + 2;
        ctx.beginPath(); ctx.arc(c.x, c.y, cs * (f.r + 0.5) * ease.out(k), 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(255,240,200,0.35)';
        ctx.fill();
      } else if (f.kind === 'flare' || f.kind === 'flareAll') {
        const c = this.cellCenter(f.x, f.y);
        ctx.strokeStyle = '#fff2a8';
        ctx.lineWidth = 3;
        for (const [tx, ty] of f.targets ?? []) {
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
      } else if (f.kind === 'text') {
        ctx.globalAlpha = k < 0.8 ? 1 : (1 - k) / 0.2;
        ctx.font = `900 ${f.size}px -apple-system, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const y = this.vh * 0.42 - 20 * ease.out(Math.min(k * 2, 1));
        const sc = k < 0.15 ? ease.back(k / 0.15) : 1;
        ctx.translate(this.vw / 2, y); ctx.scale(sc, sc);
        ctx.lineWidth = 8; ctx.strokeStyle = '#3a1a00'; ctx.strokeText(f.text, 0, 0);
        ctx.fillStyle = f.color ?? '#ffcf4a'; ctx.fillText(f.text, 0, 0);
      }
      ctx.restore();
    }
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(p.life, 0);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }
  }

  drawFlyers(ctx) {
    for (const f of this.flyers) {
      const k = ease.inOut(Math.min(f.t / f.dur, 1));
      const x = f.x0 + (f.x1 - f.x0) * k;
      const y = f.y0 + (f.y1 - f.y0) * k - Math.sin(k * Math.PI) * 60;
      const s = f.size * (1 - 0.4 * k);
      if (f.sprite) ctx.drawImage(f.sprite, x - s / 2, y - s / 2, s, s);
    }
  }

  // ------------------------------------------------------------ effects helpers
  burst(cx, cy, color, n = 8, speed = 260) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      this.particles.push({
        x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 150,
        size: 4 + Math.random() * 5, color, life: 1, decay: 1.6 + Math.random(), rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12,
      });
    }
  }

  fly(kind, sprite, x, y) {
    const anchor = this.hooks.goalAnchor?.(kind);
    if (!anchor || this.flyers.length > 40) return;
    this.flyers.push({ kind, sprite, x0: x, y0: y, x1: anchor.x, y1: anchor.y, t: -Math.random() * 120, dur: 520, size: this.cs * 0.8 });
  }

  bannerText(text, { color, size = 46, dur = 1300 } = {}) {
    this.fx.push({ kind: 'text', text, color, size, t: 0, dur });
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
    for (const s of steps) {
      switch (s.t) {
        case 'swap': await this.animSwap(s, false); break;
        case 'swapBack': await this.animSwap(s, true); break;
        case 'nudge': this.shake(s.a); this.shake(s.b); await this.wait(150); break;
        case 'clear': await this.animClear(s); break;
        case 'fall': await this.animFall(s); break;
        case 'convert': await this.animConvert(s); break;
        case 'shuffle': await this.animShuffle(s); break;
        case 'nextBoard': await this.animNextBoard(s); break;
        default: if (s.snap) this.setSnapshot(s.snap);
      }
      this.hooks.onStep?.(s);
    }
  }

  shake([x, y], ms = 260) { this.shakes.set(`${x},${y}`, this.time + ms); }

  async animSwap(s, back) {
    const [ax, ay] = s.a, [bx, by] = s.b;
    this.setSnapshot(s.snap);
    const ta = this.snap.cells[ay][ax].t, tb = this.snap.cells[by][bx].t;
    // after the swap, ta sits at a but came from b
    const pa = { x: bx, y: by }, pb = { x: ax, y: ay };
    this.pos.set(ta.id, { ...pa });
    this.pos.set(tb.id, { ...pb });
    await this.tween(back ? 170 : 150, (t) => {
      const k = ease.inOut(t);
      this.pos.set(ta.id, { x: bx + (ax - bx) * k, y: by + (ay - by) * k, s: 1 + 0.08 * Math.sin(t * Math.PI) });
      this.pos.set(tb.id, { x: ax + (bx - ax) * k, y: ay + (by - ay) * k, s: 1 - 0.06 * Math.sin(t * Math.PI) });
    });
    this.pos.delete(ta.id); this.pos.delete(tb.id);
  }

  async animClear(s) {
    const cs = this.cs;
    let dur = 210;
    for (const f of s.fx) {
      if (f.kind === 'row' || f.kind === 'col') { this.fx.push({ ...f, t: 0, dur: 380 }); dur = Math.max(dur, 260); this.hooks.onSfx?.('rocket'); }
      if (f.kind === 'blast') { this.fx.push({ ...f, t: 0, dur: 420 }); dur = Math.max(dur, 280); this.hooks.onSfx?.('blast'); }
      if (f.kind === 'flare' || f.kind === 'flareAll') { this.fx.push({ ...f, t: 0, dur: 420 }); dur = Math.max(dur, 320); this.hooks.onSfx?.('flare'); }
    }
    // specials being created: tiles slide into the new spot first
    if (s.created.length) {
      const moving = [];
      for (const cr of s.created) {
        for (const [fx, fy] of cr.from) {
          const cl = s.cleared.find((c) => c.x === fx && c.y === fy);
          if (cl) moving.push({ cl, tx: cr.x, ty: cr.y });
        }
      }
      // show converging tiles using popping list
      const items = moving.map((m) => ({ tile: { id: m.cl.id, kind: 'res', color: m.cl.color, special: m.cl.special }, x: m.cl.x, y: m.cl.y, t: 0, dur: 1e9, m }));
      this.popping.push(...items);
      this.hideIds(s.cleared.map((c) => c.id));
      await this.tween(140, (t) => {
        const k = ease.inOut(t);
        for (const it of items) { it.x = it.m.cl.x + (it.m.tx - it.m.cl.x) * k; it.y = it.m.cl.y + (it.m.ty - it.m.cl.y) * k; }
      });
      this.popping = this.popping.filter((p) => !items.includes(p));
      for (const cr of s.created) this.fx.push({ kind: 'flash', x: cr.x, y: cr.y, t: 0, dur: 250 });
      this.hooks.onSfx?.('special');
    }

    const createdFrom = new Set(s.created.flatMap((c) => c.from.map(([x, y]) => `${x},${y}`)));
    for (const c of s.cleared) {
      const center = this.cellCenter(c.x, c.y);
      const color = c.color >= 0 ? sprites.tiles[c.color].color : '#ffd36a';
      if (!createdFrom.has(`${c.x},${c.y}`)) {
        this.popping.push({ tile: { id: c.id, kind: 'res', color: c.color, special: c.special }, x: c.x, y: c.y, t: 0, dur: 200 });
      }
      this.burst(center.x, center.y, color, 6);
      if (c.color >= 0) this.fly(`res:${c.color}`, sprites.tiles[c.color].plain, center.x, center.y);
    }
    for (const h of s.hits) {
      const center = this.cellCenter(h.x, h.y);
      if (h.kind === 'crate') { this.burst(center.x, center.y, '#b9773e', h.hp <= 0 ? 14 : 6, 300); this.shake([h.x, h.y]); if (h.hp <= 0) this.fly('crate', sprites.crate[1], center.x, center.y); }
      if (h.kind === 'zombie') { this.burst(center.x, center.y, '#5e8f3a', h.hp <= 0 ? 16 : 6, 300); this.shake([h.x, h.y]); if (h.hp <= 0) this.fly('zombie', sprites.icons.zombie, center.x, center.y); }
      if (h.kind === 'goo') { this.burst(center.x, center.y, '#7ed957', 6, 200); this.fly('goo', sprites.icons.goo, center.x, center.y); }
      if (h.kind === 'wire') { this.burst(center.x, center.y, '#c9d1dc', 8, 260); this.fly('wire', sprites.icons.wire, center.x, center.y); }
    }
    for (const r of s.rescued ?? []) {
      const center = this.cellCenter(r.x, r.y);
      this.burst(center.x, center.y, '#7dffb0', 14, 240);
      this.fly('survivor', sprites.survivor, center.x, center.y);
      this.hooks.onSfx?.('rescue');
    }
    if (s.cleared.length) this.hooks.onSfx?.('match');
    this.hideIds(s.cleared.map((c) => c.id));
    this.setSnapshot(s.snap);
    // keep created special visible, popping the rest
    const start = performance.now();
    await this.tween(dur, (t) => { for (const p of this.popping) p.t = t * dur; });
    this.popping = [];
    for (const c of s.cleared) this.pos.delete(c.id);
    const elapsed = performance.now() - start;
    if (elapsed < dur) await this.wait(dur - elapsed);
  }

  hideIds(ids) { for (const id of ids) this.pos.set(id, { ...(this.pos.get(id) ?? {}), hidden: true }); }

  async animFall(s) {
    this.setSnapshot(s.snap);
    let maxPass = 0;
    const paths = s.paths;
    for (const p of paths) maxPass = Math.max(maxPass, p[p.length - 1][0]);
    const minPass = Math.min(...paths.map((p) => p[0][0]));
    const span = Math.max(maxPass - minPass, 1);
    const dur = span * PASS_MS + 60;
    const tileIdAt = (x, y) => this.snap.cells[y][x]?.t?.id;
    const tracks = paths.map((p) => {
      const [, ex, ey] = p[p.length - 1];
      return { id: tileIdAt(ex, ey), p };
    }).filter((tr) => tr.id != null);
    for (const tr of tracks) { const [, x, y] = tr.p[0]; this.pos.set(tr.id, { x, y }); }
    await this.tween(dur, (t) => {
      const pass = minPass + t * (dur / PASS_MS);
      for (const tr of tracks) {
        const p = tr.p;
        let i = 0;
        while (i < p.length - 1 && p[i + 1][0] <= pass) i++;
        if (i >= p.length - 1) { const [, x, y] = p[p.length - 1]; this.pos.set(tr.id, { x, y }); continue; }
        const [p0, x0, y0] = p[i], [p1, x1, y1, portal] = p[i + 1];
        const k = Math.max(0, Math.min((pass - p0) / (p1 - p0), 1));
        if (portal) {
          // drop into the portal, pop out the other side
          if (k < 0.5) this.pos.set(tr.id, { x: x0, y: y0 + k, s: 1 - k * 1.6 });
          else this.pos.set(tr.id, { x: x1, y: y1 - (1 - k), s: (k - 0.5) * 2 });
        } else {
          this.pos.set(tr.id, { x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k });
        }
      }
    });
    for (const tr of tracks) this.pos.delete(tr.id);
    this.hooks.onSfx?.('land');
    // tiny landing bounce
    await this.tween(90, (t) => {
      const k = Math.sin(t * Math.PI) * 0.06;
      for (const tr of tracks) this.pos.set(tr.id, { ...this.cellOf(tr.id), s: 1 - k });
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
    for (const [x, y] of s.cells) this.fx.push({ kind: 'flash', x, y, t: 0, dur: 260 });
    this.hooks.onSfx?.('special');
    await this.wait(260);
  }

  async animShuffle(s) {
    const before = new Map();
    if (this.snap) this.snap.cells.forEach((row, y) => row.forEach((c, x) => { if (c?.t) before.set(c.t.id, { x, y }); }));
    this.setSnapshot(s.snap);
    this.bannerText('Shuffle!', { size: 40, dur: 900 });
    const items = [];
    this.snap.cells.forEach((row, y) => row.forEach((c, x) => { if (c?.t && before.has(c.t.id)) items.push({ id: c.t.id, from: before.get(c.t.id), to: { x, y } }); }));
    await this.tween(480, (t) => {
      const k = ease.inOut(t);
      for (const it of items) this.pos.set(it.id, { x: it.from.x + (it.to.x - it.from.x) * k, y: it.from.y + (it.to.y - it.from.y) * k, s: 1 - 0.3 * Math.sin(t * Math.PI) });
    });
    for (const it of items) this.pos.delete(it.id);
  }

  async animNextBoard(s) {
    this.bannerText('Board cleared!', { size: 38, dur: 1000, color: '#7dffb0' });
    await this.wait(700);
    await this.tween(320, (t) => { this.boardShift = -ease.inOut(t); });
    this.pos.clear();
    this.setSnapshot(s.snap);
    this.layout();
    this.boardShift = 1;
    await this.tween(360, (t) => { this.boardShift = 1 - ease.out(t); });
    this.boardShift = 0;
  }
}
