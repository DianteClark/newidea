// Player progress shared by the camp and the puzzles: lives, resources, levels beaten.
import { Save } from '../core/save.js';
import { RES } from '../puzzle/engine.js';

export const MAX_LIVES = 5;
export const LIFE_MS = 30 * 60 * 1000;

const state = Save.get('progress') ?? {};
state.unlocked ??= 1;                 // highest level the player may play
state.stars ??= {};                   // levelId -> best stars (1-3)
state.lives ??= MAX_LIVES;
state.lifeTs ??= Date.now();          // when the next life started regenerating
state.res ??= Object.fromEntries(RES.map((r) => [r, 0]));
// One-time refill: lives lost to the old 'board stays locked' bug
if (!state.refill1) { state.lives = MAX_LIVES; state.lifeTs = Date.now(); state.refill1 = true; Save.set('progress', state); }
for (const r of RES) state.res[r] ??= 0;

const listeners = new Set();
function save() { Save.set('progress', state); listeners.forEach((fn) => fn()); }

export const Progress = {
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  // ---- lives
  regen() {
    if (state.lives >= MAX_LIVES) { state.lifeTs = Date.now(); return; }
    const gained = Math.floor((Date.now() - state.lifeTs) / LIFE_MS);
    if (gained > 0) {
      state.lives = Math.min(MAX_LIVES, state.lives + gained);
      state.lifeTs += gained * LIFE_MS;
      if (state.lives >= MAX_LIVES) state.lifeTs = Date.now();
      save();
    }
  },
  lives() { this.regen(); return state.lives; },
  msToNextLife() {
    this.regen();
    if (state.lives >= MAX_LIVES) return 0;
    return Math.max(0, LIFE_MS - (Date.now() - state.lifeTs));
  },
  loseLife() {
    this.regen();
    if (state.lives >= MAX_LIVES) state.lifeTs = Date.now();
    state.lives = Math.max(0, state.lives - 1);
    save();
  },

  // ---- resources
  res() { return { ...state.res }; },
  addRes(loot) {
    for (const [k, v] of Object.entries(loot)) state.res[k] = (state.res[k] ?? 0) + v;
    save();
  },

  // ---- levels
  unlocked() { return state.unlocked; },
  stars(id) { return state.stars[id] ?? 0; },
  completeLevel(id, stars) {
    state.stars[id] = Math.max(state.stars[id] ?? 0, stars);
    state.unlocked = Math.max(state.unlocked, id + 1);
    save();
  },
};

export function fmtTime(ms) {
  const s = Math.ceil(ms / 1000);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}
