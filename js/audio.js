// Web Audio manager. Mobile browsers only allow sound after a user gesture,
// so unlock() is called on the first tap.
window.AudioManager = (() => {
  let ctx = null;
  let master = null;
  const buffers = {};
  let musicSource = null;
  let muted = SaveData.get('muted', false);

  async function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 1;
      master.connect(ctx.destination);
      await decodeAll();
    }
    if (ctx.state === 'suspended') await ctx.resume();
  }

  async function decodeAll() {
    for (const name of Object.keys(Assets.MANIFEST.audio)) {
      const raw = Assets.rawAudio(name);
      if (!raw || buffers[name]) continue;
      try { buffers[name] = await ctx.decodeAudioData(raw.slice(0)); }
      catch (e) { console.warn('Decode failed:', name, e); }
    }
  }

  function play(name, { volume = 1, rate = 1, loop = false } = {}) {
    if (!ctx || !buffers[name]) return null;
    const src = ctx.createBufferSource();
    src.buffer = buffers[name];
    src.loop = loop;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = volume;
    src.connect(g).connect(master);
    src.start();
    return src;
  }

  function playMusic(name, volume = 0.5) {
    stopMusic();
    musicSource = play(name, { volume, loop: true });
  }

  function stopMusic() {
    if (musicSource) { try { musicSource.stop(); } catch (_) {} musicSource = null; }
  }

  function setMuted(m) {
    muted = m;
    SaveData.set('muted', m);
    if (master) master.gain.value = m ? 0 : 1;
  }

  // Pause audio when the app is backgrounded.
  function suspend() { if (ctx && ctx.state === 'running') ctx.suspend(); }
  function resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); }

  return { unlock, play, playMusic, stopMusic, setMuted, isMuted: () => muted, suspend, resume };
})();
