# Open City

*(working title)* A pocket open-world city sandbox in the spirit of the classic GTA games. Mobile-first HTML5, saved to your phone's home screen. See [DESIGN.md](DESIGN.md). The earlier zombie game lives on the `archive/zombie-v1` branch.

**Play:** https://dianteclark.github.io/newidea/

## Install on your phone
- **iPhone (Safari):** open the link → Share → **Add to Home Screen**
- **Android (Chrome):** open the link → ⋮ menu → **Add to Home screen** / **Install app**

Launched from the home screen it runs fullscreen, with no browser bars, and works offline after the first load.

## Project layout
```
index.html             game page + HUD and touch controls
stress.html            performance stress test (js/stress/)
manifest.webmanifest   home-screen app metadata
sw.js                  service worker (offline cache) — bump VERSION each release
css/style.css          layout and controls
js/main.js             boot + main loop: streaming, enter/exit cars, camera, minimap, cash
js/core/               save data, sound (incl. synthesized engine), tap helper
js/lib/three.bundle.js three.js r187 + GLTFLoader + SkeletonUtils (bundled, offline)
js/city/config.js      world scale + quality presets
js/city/assets.js      model lists + loader
js/city/world.js       city blocks as data, building collision, pickups
js/city/gfx.js         renderer, lights, instanced city, shadow layer, blob shadows, culling
js/city/cars.js        traffic AI, player driving physics, instanced car drawing
js/city/people.js      player character + crowd (animated near, instanced far)
js/city/input.js       joystick, look drag, hold buttons, keyboard
js/city/wanted.js      wanted level, police spawning, arrests
js/city/fx.js          particles: smoke, fire, sparks, explosions, flying debris
js/city/economy.js     places, dealership stock, garage, properties, income
js/city/jobs.js        taxi, delivery and street race jobs
js/city/markers.js     glowing rings/beams/labels for places and job targets
assets/city/           Kenney City Kit (commercial, suburban, roads), Car Kit, Mini Characters
assets/audio/          sound effects (MP3)
```

## Assets
Assets come from the Kenney All-in-1 pack (CC0) in the `Kenney` GitHub release. Only the files the game uses are copied into `assets/`.

## Run locally
```
python3 -m http.server 8000
```
Then open `http://<your-computer-ip>:8000` on your phone (same Wi-Fi).

## Updating the installed app
Each deploy bumps `VERSION` in `sw.js`. Close and reopen the home-screen app (sometimes twice) to pick up the new version.
