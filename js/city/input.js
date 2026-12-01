// Touch controls: floating joystick (left), drag to look (anywhere else), hold buttons.
// Keyboard works too for testing on a computer.
export const input = {
  jx: 0, jy: 0,             // joystick, -1..1 (jy: up = +1)
  look: 0,                  // accumulated camera yaw drag (radians), consumed each frame
  held: new Set(),          // 'gas' | 'brake' | 'run' | 'hand'
  tapped: new Set(),        // one-shot: 'action'
  keys: new Set(),
};

const stick = { id: null, ox: 0, oy: 0 };
const looks = new Map();

export function initInput() {
  const zone = document.getElementById('stick-zone');
  const base = document.getElementById('stick-base');
  const knob = document.getElementById('stick-knob');
  const R = 52;

  const setKnob = (dx, dy) => { knob.style.transform = `translate(${dx}px, ${dy}px)`; };
  const home = () => {
    base.classList.remove('active');
    base.style.left = ''; base.style.top = '';
    setKnob(0, 0);
  };

  zone.addEventListener('pointerdown', (e) => {
    if (stick.id !== null) return;
    e.preventDefault();
    stick.id = e.pointerId;
    zone.setPointerCapture?.(e.pointerId);
    const r = zone.getBoundingClientRect();
    stick.ox = e.clientX; stick.oy = e.clientY;
    base.classList.add('active');
    base.style.left = `${e.clientX - r.left}px`;
    base.style.top = `${e.clientY - r.top}px`;
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stick.id) return;
    let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
    const d = Math.hypot(dx, dy);
    if (d > R) { dx *= R / d; dy *= R / d; }
    setKnob(dx, dy);
    const k = Math.min(d, R) / R;
    const dead = 0.12;
    const mag = k < dead ? 0 : (k - dead) / (1 - dead);
    const ang = Math.atan2(dy, dx);
    input.jx = Math.cos(ang) * mag;
    input.jy = -Math.sin(ang) * mag;
  });
  const end = (e) => {
    if (e.pointerId !== stick.id) return;
    stick.id = null;
    input.jx = input.jy = 0;
    home();
  };
  zone.addEventListener('pointerup', end);
  zone.addEventListener('pointercancel', end);

  // Drag anywhere on the 3D view to turn the camera
  const view = document.getElementById('look-zone');
  view.addEventListener('pointerdown', (e) => { looks.set(e.pointerId, e.clientX); view.setPointerCapture?.(e.pointerId); });
  view.addEventListener('pointermove', (e) => {
    if (!looks.has(e.pointerId)) return;
    input.look += (e.clientX - looks.get(e.pointerId)) * 0.006;
    looks.set(e.pointerId, e.clientX);
  });
  const lend = (e) => looks.delete(e.pointerId);
  view.addEventListener('pointerup', lend);
  view.addEventListener('pointercancel', lend);

  // Hold buttons (work with several fingers at once)
  for (const el of document.querySelectorAll('[data-hold]')) {
    const name = el.dataset.hold;
    const on = (e) => { e.preventDefault(); el.setPointerCapture?.(e.pointerId); input.held.add(name); el.classList.add('down'); };
    const off = () => { input.held.delete(name); el.classList.remove('down'); };
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('lostpointercapture', off);
  }
  for (const el of document.querySelectorAll('[data-tap]')) {
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); input.tapped.add(el.dataset.tap); el.classList.add('down'); });
    el.addEventListener('pointerup', () => el.classList.remove('down'));
    el.addEventListener('pointercancel', () => el.classList.remove('down'));
  }

  // Keyboard
  window.addEventListener('keydown', (e) => {
    input.keys.add(e.code);
    if (e.code === 'KeyE' || e.code === 'KeyF') input.tapped.add('action');
    if (e.code === 'KeyQ' || e.code === 'KeyJ') input.tapped.add('punch');
  });
  window.addEventListener('keyup', (e) => input.keys.delete(e.code));
}

// Merge touch + keyboard into one reading
export function readInput() {
  const k = input.keys;
  let jx = input.jx, jy = input.jy;
  if (k.has('KeyA') || k.has('ArrowLeft')) jx = -1;
  if (k.has('KeyD') || k.has('ArrowRight')) jx = 1;
  if (k.has('KeyW') || k.has('ArrowUp')) jy = 1;
  if (k.has('KeyS') || k.has('ArrowDown')) jy = -1;
  const look = input.look; input.look = 0;
  const tapped = new Set(input.tapped); input.tapped.clear();
  return {
    jx, jy, look, tapped,
    run: input.held.has('run') || k.has('ShiftLeft'),
    gas: input.held.has('gas'),
    brake: input.held.has('brake'),
    hand: input.held.has('hand') || k.has('Space'),
  };
}
