// Central game settings. Tweak here instead of hunting through code.
window.CONFIG = {
  // Logical design resolution. The game is drawn in these units and scaled to fit
  // any phone. Portrait by default; swap the numbers for a landscape game.
  WIDTH: 390,
  HEIGHT: 844,

  // 'portrait' | 'landscape' | 'any' — shows a "rotate your phone" hint when wrong.
  ORIENTATION: 'portrait',

  // 'fit'  = whole design area always visible (letterbox bars on odd aspect ratios)
  // 'fill' = covers the screen; edges may be cropped. Keep important stuff centered.
  SCALE_MODE: 'fill',

  // Cap pixel ratio for performance on 3x phones.
  MAX_DPR: 2,

  // Haptics on supported devices (Android; iOS Safari ignores navigator.vibrate).
  HAPTICS: true,

  DEBUG: false,
};
