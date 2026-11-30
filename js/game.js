// The actual game lives here. Placeholder scene until we design the real thing:
// tap anywhere to spawn a burst, proving touch, scaling and the loop all work.
window.Game = (() => {
  const W = CONFIG.WIDTH;
  const H = CONFIG.HEIGHT;
  let particles = [];
  let t = 0;

  function init() {
    Input.on('tap', ({ x, y }) => {
      if (!Game.running) return;
      Input.haptic(8);
      for (let i = 0; i < 18; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = 80 + Math.random() * 220;
        particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, hue: Math.random() * 360 });
      }
    });
  }

  function start() { particles = []; t = 0; }

  function update(dt) {
    t += dt;
    for (const p of particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 400 * dt;
      p.life -= dt * 0.9;
    }
    particles = particles.filter((p) => p.life > 0);
  }

  function render(ctx, view) {
    // view = { left, top, right, bottom } visible area in game units (wider than W×H in 'fill').
    ctx.fillStyle = '#12121c';
    ctx.fillRect(view.left, view.top, view.right - view.left, view.bottom - view.top);

    // Design-area guide so you can see the safe region while building.
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, W - 2, H - 2);

    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.font = '600 18px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Tap anywhere', W / 2, H / 2 + Math.sin(t * 3) * 6);

    for (const p of particles) {
      ctx.globalAlpha = Math.max(p.life, 0);
      ctx.fillStyle = `hsl(${p.hue} 80% 65%)`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  return { init, start, update, render, running: false };
})();
