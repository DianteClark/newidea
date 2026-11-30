// Save data (high scores, settings, progress). Wrapped in try/catch because
// storage can throw in private mode or be cleared by the OS.
window.SaveData = (() => {
  const KEY = 'newidea.save.v1';
  let data = {};

  try { data = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) { data = {}; }

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) {}
  }

  return {
    get(key, fallback = null) { return key in data ? data[key] : fallback; },
    set(key, value) { data[key] = value; persist(); },
    reset() { data = {}; persist(); },
  };
})();
