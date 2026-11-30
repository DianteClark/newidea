# Last Light

*(working title)* A zombie-survival base builder with match-3 scavenging. Mobile-first HTML5, built to be saved to your phone's home screen and played like a native app. See [DESIGN.md](DESIGN.md).

**Play:** https://dianteclark.github.io/newidea/

## Install on your phone
- **iPhone (Safari):** open the link → Share → **Add to Home Screen**
- **Android (Chrome):** open the link → ⋮ menu → **Add to Home screen** / **Install app**

Launched from the home screen it runs fullscreen, with no browser bars, and works offline after the first load.

## Project layout
```
index.html             entry point + UI overlay
manifest.webmanifest   home-screen app metadata
sw.js                  service worker (offline cache) — bump VERSION each release
css/style.css          mobile lockdown + UI styles
js/main.js             boot: load models, wire everything up
js/core/save.js        local save data
js/lib/three.bundle.js three.js r187 + GLTFLoader (bundled, offline)
js/base/catalog.js     every placeable item: footprint, category, models
js/base/world.js       grid data: placement rules, occupancy, save format
js/base/view.js        renderer, isometric camera, lights
js/base/terrain.js     ground, grid lines, surrounding forest
js/base/models.js      GLB loading + building item meshes
js/base/base.js        keeps the 3D scene in sync with the world data
js/base/builder.js     placing, painting lines, selecting, moving, storing
js/base/controls.js    touch gestures: pan, pinch, tap, drag
js/base/ui.js          build sheet, action bars, toasts
js/base/thumbs.js      auto-rendered item thumbnails
js/puzzle/engine.js    match-3 rules (pure logic, also runs in Node)
js/puzzle/renderer.js  board drawing, animations, swipe input
js/puzzle/sprites.js   tile art rendered from the 3D models
js/puzzle/puzzle.js    level flow: HUD, goals, hints, win/lose
js/meta/progress.js    lives, resources, unlocked levels
js/meta/map.js         mission map
js/meta/modal.js       popups
assets/levels/         level batches (JSON)
tools/build_levels.py  level layouts (ASCII) -> JSON
tools/bot.mjs          bot that plays every level to check difficulty
assets/models/         Kenney 3D kits (survival, graveyard, town)
assets/ui/icons/       Kenney UI icons
```

## Assets
Source assets come from the Kenney All-in-1 pack (CC0) in the `Kenney` GitHub release. Only the files the game uses are copied into `assets/`.

## Run locally
```
python3 -m http.server 8000
```
Then open `http://<your-computer-ip>:8000` on your phone (same Wi-Fi).

## Updating the installed app
Each deploy bumps `VERSION` in `sw.js`. Close and reopen the home-screen app (sometimes twice) to pick up the new version.
