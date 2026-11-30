# New Idea

A mobile-first HTML5 game, built to be saved to your phone's home screen and played like a native app.

**Play:** https://dianteclark.github.io/newidea/

## Install on your phone
- **iPhone (Safari):** open the link → Share → **Add to Home Screen**
- **Android (Chrome):** open the link → ⋮ menu → **Add to Home screen** / **Install app**

Launched from the home screen it runs fullscreen, with no browser bars, and works offline after the first load.

## Project layout
```
index.html             entry point + UI overlay (menus, HUD)
manifest.webmanifest   home-screen app metadata
sw.js                  service worker (offline cache) — bump VERSION each release
css/style.css          mobile lockdown (no zoom/scroll/select) + UI styles
js/config.js           design resolution, orientation, scale mode
js/main.js             boot, canvas scaling, game loop, screens, pause on background
js/game.js             the game itself
js/input.js            touch/mouse: tap, swipe, multi-touch, haptics
js/assets.js           asset manifest + preloader
js/audio.js            Web Audio (unlocks on first tap)
js/storage.js          save data (SaveData.get / SaveData.set)
assets/                images/, audio/, fonts/, data/
icons/                 app icons (placeholders)
```

## Assets
Source assets are uploaded as a GitHub Release. They get unpacked into `assets/` and registered in `js/assets.js`.

## Run locally
```
python3 -m http.server 8000
```
Then open `http://<your-computer-ip>:8000` on your phone (same Wi-Fi).

## Updating the installed app
Each deploy bumps `VERSION` in `sw.js`. Close and reopen the home-screen app (sometimes twice) to pick up the new version.
