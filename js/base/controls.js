// Touch/mouse gestures for the base view.
// One finger: drag to pan (or drag a ghost/selected item if the handler claims it), tap to select.
// Two fingers: pinch to zoom + pan. Mouse wheel zooms on desktop.
const TAP_MOVE = 8;      // px
const TAP_MS = 400;

export class Controls {
  constructor(view, handler, getBounds) {
    this.view = view;
    this.handler = handler;      // { onTap, onDragStart, onDragMove, onDragEnd }
    this.getBounds = getBounds;
    this.pointers = new Map();
    this.mode = null;            // 'pending' | 'pan' | 'drag' | 'pinch'
    this.enabled = true;
    this.attach(view.canvas);
  }

  attach(el) {
    el.addEventListener('pointerdown', (e) => this.down(e), { passive: false });
    el.addEventListener('pointermove', (e) => this.move(e), { passive: false });
    el.addEventListener('pointerup', (e) => this.up(e));
    el.addEventListener('pointercancel', (e) => this.up(e, true));
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.view.setZoom(this.view.zoom * (e.deltaY < 0 ? 1.1 : 0.9));
    }, { passive: false });
  }

  down(e) {
    if (!this.enabled) return;
    e.preventDefault();
    this.view.canvas.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() });

    if (this.pointers.size === 1) {
      this.mode = 'pending';
      this.claimed = this.handler.onDragStart?.(e.clientX, e.clientY) === true;
      this.panStart = this.view.groundPoint(e.clientX, e.clientY);
    } else if (this.pointers.size === 2) {
      if (this.mode === 'drag') this.handler.onDragEnd?.(null, null, true);
      this.mode = 'pinch';
      this.claimed = false;
      this.startPinch();
    }
  }

  move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;

    if (this.mode === 'pending') {
      if (Math.hypot(p.x - p.sx, p.y - p.sy) > TAP_MOVE) {
        this.mode = this.claimed ? 'drag' : 'pan';
      }
    }
    if (this.mode === 'drag') this.handler.onDragMove?.(p.x, p.y);
    else if (this.mode === 'pan') this.pan(p.x, p.y);
    else if (this.mode === 'pinch') this.updatePinch();
  }

  up(e, cancelled = false) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);

    if (this.mode === 'pending' && !cancelled && performance.now() - p.t < TAP_MS) {
      this.handler.onTap?.(p.x, p.y);
    } else if (this.mode === 'drag') {
      this.handler.onDragEnd?.(p.x, p.y, cancelled);
    }

    if (this.pointers.size === 1 && this.mode === 'pinch') {
      // Continue panning with the remaining finger
      const [rest] = this.pointers.values();
      this.mode = 'pan';
      this.panStart = this.view.groundPoint(rest.x, rest.y);
    } else if (this.pointers.size === 0) {
      this.mode = null;
    }
  }

  pan(x, y) {
    if (!this.panStart) return;
    const now = this.view.groundPoint(x, y);
    if (!now) return;
    this.view.target.x += this.panStart.x - now.x;
    this.view.target.z += this.panStart.z - now.z;
    this.view.clampTarget(this.getBounds());
    this.view.updateCamera();
  }

  startPinch() {
    const [a, b] = [...this.pointers.values()];
    this.pinch = {
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      zoom: this.view.zoom,
      mid: this.view.groundPoint((a.x + b.x) / 2, (a.y + b.y) / 2),
    };
  }

  updatePinch() {
    const [a, b] = [...this.pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    this.view.setZoom(this.pinch.zoom * (dist / this.pinch.dist));
    // keep the midpoint anchored under the fingers
    const mid = this.view.groundPoint((a.x + b.x) / 2, (a.y + b.y) / 2);
    if (mid && this.pinch.mid) {
      this.view.target.x += this.pinch.mid.x - mid.x;
      this.view.target.z += this.pinch.mid.z - mid.z;
      this.view.clampTarget(this.getBounds());
      this.view.updateCamera();
    }
  }
}
