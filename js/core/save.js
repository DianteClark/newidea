// Save data. Wrapped in try/catch because storage can throw (private mode, quota)
// or be wiped by the OS. Each top-level key is saved separately.
const PREFIX = 'lastlight.';

export const Save = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (_) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch (_) {}
  },
  remove(key) {
    try { localStorage.removeItem(PREFIX + key); } catch (_) {}
  },
};
