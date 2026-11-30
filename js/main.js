// Boot: canvas scaling, game loop, screens, pause/resume, service worker.
(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const $ = (id) => document.getElementById(id);

  // ---------- Scaling ----------
  let scale = 1, offsetX = 0, offsetY = 0, dpr = 1;
  const view = { left: 0, top: 0, right: CONFIG.WIDTH, bottom: CONFIG.HEIGHT };

  function resize() {
    const cw = window.innerWidth;
    const ch = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, CONFIG.MAX_DPR);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);

    const sx = cw / CONFIG.WIDTH;
    const sy = ch / CONFIG.HEIGHT;
    scale = CONFIG.SCALE_MODE === 'fit' ? Math.min(sx, sy) : Math.max(sx, sy);
    offsetX = (cw - CONFIG.WIDTH * scale) / 2;
    offsetY = (ch - CONFIG.HEIGHT * scale) / 2;

    view.left = -offsetX / scale;
    view.top = -offsetY / scale;
    view.right = view.left + cw / scale;
    view.bottom = view.top + ch / scale;

    checkOrientation();
  }

  function screenToGame(x, y) {
    return { x: (x - offsetX) / scale, y: (y - offsetY) / scale };
  }

  function checkOrientation() {
    const portrait = window.innerHeight >= window.innerWidth;
    const wrong =
      (CONFIG.ORIENTATION === 'portrait' && !portrait) ||
      (CONFIG.ORIENTATION === 'landscape' && portrait);
    // Only nag on touch devices; desktop browsers are usually landscape.
    const isTouch = matchMedia('(pointer: coarse)').matches;
    $('rotate-hint').classList.toggle('hidden', !(wrong && isTouch));
  }

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 150));

  // ---------- Block stray browser gestures ----------
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((e) =>
    document.addEventListener(e, (ev) => ev.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  let lastTouchEnd = 0;
  document.addEventListener('touchend', (e) => {
    const now = Date.now();
    if (now - lastTouchEnd < 300) e.preventDefault(); // kill double-tap zoom
    lastTouchEnd = now;
  }, { passive: false });

  // ---------- Loop ----------
  let last = performance.now();
  let paused = false;

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 1 / 20); // clamp so a hitch can't teleport things
    last = now;
    if (Game.running && !paused) Game.update(dt);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, offsetX * dpr, offsetY * dpr);
    Game.render(ctx, view);

    requestAnimationFrame(frame);
  }

  // ---------- Screens ----------
  function show(id) {
    ['screen-loading', 'screen-title', 'screen-pause'].forEach((s) =>
      $(s).classList.toggle('hidden', s !== id));
  }

  function startGame() {
    AudioManager.unlock();
    show(null);
    $('hud').classList.remove('hidden');
    Game.start();
    Game.running = true;
    paused = false;
  }

  function pause() {
    if (!Game.running || paused) return;
    paused = true;
    show('screen-pause');
  }

  function resume() {
    paused = false;
    last = performance.now();
    show(null);
  }

  function quit() {
    Game.running = false;
    paused = false;
    $('hud').classList.add('hidden');
    show('screen-title');
  }

  const tapBtn = (id, fn) => $(id).addEventListener('click', (e) => { e.stopPropagation(); Input.haptic(10); fn(); });
  tapBtn('btn-play', startGame);
  tapBtn('btn-pause', pause);
  tapBtn('btn-resume', resume);
  tapBtn('btn-quit', quit);

  // Auto-pause when the app is backgrounded (home button, notification, call).
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { pause(); AudioManager.suspend(); }
    else { AudioManager.resume(); last = performance.now(); }
  });

  // ---------- Boot ----------
  async function boot() {
    resize();
    Input.attach(canvas, screenToGame);
    Game.init();
    requestAnimationFrame(frame);

    await Assets.loadAll((p) => {
      $('loader-fill').style.width = `${Math.round(p * 100)}%`;
    });
    show('screen-title');
  }

  boot();

  // ---------- Offline support ----------
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW failed', e));
  }
})();
