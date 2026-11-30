// Unified touch/mouse input via Pointer Events, converted into game coordinates.
// Supports multi-touch, taps, swipes and holds.
window.Input = (() => {
  const pointers = new Map(); // id -> {x, y, startX, startY, startTime}
  const listeners = { down: [], move: [], up: [], tap: [], swipe: [] };
  let toGame = (x, y) => ({ x, y });

  const TAP_MAX_MS = 250;
  const TAP_MAX_DIST = 12;
  const SWIPE_MIN_DIST = 40;

  function on(type, fn) { listeners[type].push(fn); return () => off(type, fn); }
  function off(type, fn) { listeners[type] = listeners[type].filter((f) => f !== fn); }
  function emit(type, e) { for (const fn of listeners[type]) fn(e); }

  function attach(canvas, mapper) {
    toGame = mapper;

    canvas.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      canvas.setPointerCapture?.(ev.pointerId);
      const p = toGame(ev.clientX, ev.clientY);
      pointers.set(ev.pointerId, { ...p, startX: p.x, startY: p.y, startTime: performance.now() });
      emit('down', { id: ev.pointerId, ...p });
    }, { passive: false });

    canvas.addEventListener('pointermove', (ev) => {
      const ptr = pointers.get(ev.pointerId);
      if (!ptr) return;
      const p = toGame(ev.clientX, ev.clientY);
      ptr.x = p.x; ptr.y = p.y;
      emit('move', { id: ev.pointerId, ...p, dx: p.x - ptr.startX, dy: p.y - ptr.startY });
    });

    const end = (ev) => {
      const ptr = pointers.get(ev.pointerId);
      if (!ptr) return;
      pointers.delete(ev.pointerId);
      const p = toGame(ev.clientX, ev.clientY);
      const dx = p.x - ptr.startX;
      const dy = p.y - ptr.startY;
      const dist = Math.hypot(dx, dy);
      const dt = performance.now() - ptr.startTime;
      emit('up', { id: ev.pointerId, ...p, dx, dy, duration: dt });
      if (ev.type === 'pointercancel') return;
      if (dt < TAP_MAX_MS && dist < TAP_MAX_DIST) emit('tap', { ...p });
      else if (dist > SWIPE_MIN_DIST) {
        const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
        emit('swipe', { dir, dx, dy, ...p });
      }
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    // Keyboard for desktop testing.
    window.addEventListener('keydown', (e) => emit('down', { key: e.key }));
  }

  function haptic(ms = 10) {
    if (CONFIG.HAPTICS && navigator.vibrate) navigator.vibrate(ms);
  }

  return { attach, on, off, haptic, get pointers() { return pointers; } };
})();
