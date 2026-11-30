// Asset loader. Register everything in MANIFEST, then use Assets.img('name') / Assets.sound('name').
// Files live in /assets (images/, audio/, fonts/, data/).
window.Assets = (() => {
  const MANIFEST = {
    images: {
      // player: 'assets/images/player.png',
    },
    audio: {
      // jump: 'assets/audio/jump.mp3',
    },
    json: {
      // levels: 'assets/data/levels.json',
    },
  };

  const images = {};
  const audioBuffers = {};
  const json = {};

  function loadImage(name, src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { images[name] = img; resolve(); };
      img.onerror = () => { console.warn('Image failed:', src); resolve(); };
      img.src = src;
    });
  }

  async function loadAudio(name, src) {
    try {
      const res = await fetch(src);
      audioBuffers[name] = await res.arrayBuffer(); // decoded later by AudioManager
    } catch (e) { console.warn('Audio failed:', src, e); }
  }

  async function loadJSON(name, src) {
    try { json[name] = await (await fetch(src)).json(); }
    catch (e) { console.warn('JSON failed:', src, e); }
  }

  async function loadAll(onProgress = () => {}) {
    const jobs = [
      ...Object.entries(MANIFEST.images).map(([n, s]) => () => loadImage(n, s)),
      ...Object.entries(MANIFEST.audio).map(([n, s]) => () => loadAudio(n, s)),
      ...Object.entries(MANIFEST.json).map(([n, s]) => () => loadJSON(n, s)),
    ];
    const total = jobs.length;
    let done = 0;
    onProgress(total === 0 ? 1 : 0);
    await Promise.all(jobs.map((job) => job().then(() => onProgress(++done / total))));
  }

  return {
    MANIFEST,
    loadAll,
    img: (n) => images[n],
    rawAudio: (n) => audioBuffers[n],
    data: (n) => json[n],
  };
})();
