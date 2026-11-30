# Design — Zombie Survival Base Builder + Match-3

*Working title: TBD.* An endless, casual mobile game. Build and grow a survivor town on a grid; scavenge resources through match-3 puzzles; survive nightly zombie attacks with walls and defenders that fight automatically.

The base is a complete game on its own. The puzzles feed it, the way Gardenscapes' puzzles feed its garden, except here they deliver what the town actually lacks.

---

## Core principles
- **One game for everyone.** No modes and no difficulty settings. Difficulty rises with days survived and base size, never with player skill.
- **Help is added, never removed.** Struggling players get quiet assistance. Strong players are never handicapped.
- **Nothing is ever permanently lost.** Breaches damage buildings and cost supplies, but never wipe the base.
- **No punishment for being away.** Night only starts when the player taps **End Day**.
- **Endless growth.** Land expansion, building upgrade tiers, growing survivor population, scaling hordes, and new handmade stage batches.

## Core loop
1. **Day:** build, move and upgrade on the grid; collect from production buildings; assign defenders.
2. **Scavenge:** play match-3 runs to bring home resources (uses lives).
3. **End Day → Night:** a zombie wave attacks automatically; walls and defenders hold the line.
4. **Dawn:** a report shows damage and losses; repair, then plan for the next wave (which is shown ahead of time).

---

## Base (grid builder)
- 3D low-poly scene (Kenney Survival Kit + Graveyard Kit style), viewed from a fixed-angle camera. Pinch to zoom, drag to pan, optional 90° rotation.
- **Square grid.** Everything snaps to it. Footprints are 1×1, 2×2 or 3×3.
- **Placing:** pick an item from the build menu or storage → drag it onto the grid (a green or red ghost shows whether it fits) → rotate → confirm.
- **Editing:** long-press any item → Move / Rotate / Store / Sell.
- **Walls and fences:** drag a line to paint a run of segments.
- **Expansion:** the map edges are covered in wreckage, woods and ruins. Clearing a plot costs resources and unlocks more land. Expansion has no end.
- **Build timers:** real time, kept short. Heroes and upgrades shorten them.

### Building categories
| Category | Examples | Purpose |
|---|---|---|
| Defense | wood fence → fortified fence → metal wall, gates, watchtower, spike traps | Slow or stop zombies; towers host snipers |
| Housing | bedroll → tent → cabin | Survivor capacity |
| Production | garden (food), water collector, woodpile, scrap yard | Passive resources over time |
| Crafting | workbench, anvil | Unlock tiers; craft upgrades |
| Support | infirmary (more lives, faster life regen), campfire (morale), storage shed (raises resource caps) | Boost systems |
| Decor | lanterns, benches, pumpkins, trees, paths | Style, small morale bonus |

## Resources
Wood, Stone, Food, Water, Scrap, Ammo, plus rare materials (Medicine, Parts) from harder runs and boss nights.
- Food is defender upkeep, paid each night, which limits how big an army can get.
- Storage caps are raised with storage buildings.

## Defenders (bought with resources, placed on the grid)
| Unit | Role |
|---|---|
| Rifleman | Ranged damage |
| Brawler | Melee; holds gates and chokepoints |
| Sniper | Long range; must be placed in a watchtower |
| Medic | Heals nearby defenders |
| Mechanic | Repairs walls during a wave |

- Placing a defender shows its range circle.
- Defenders level up and can be moved during the day.

## Heroes (rescued through story missions)
Each hero gives a **base perk** and a **puzzle power**.
| Hero | Base perk | Puzzle power |
|---|---|---|
| Engineer | Faster builds | Clears a row |
| Quartermaster | Cheaper buildings | Extra moves |
| Scavenger | More resources from runs | Turns crates into wildcards |
| Medic | Defenders recover faster; +1 max life | Removes infection tiles |
| (more over time) | | |

## Zombies and nights
- **Types:** Walker (basic), Runner (fast, slips through gaps), Brute (smashes walls), Spitter (attacks from range).
- **Boss horde every 5th night.**
- Waves scale with day number and base size. The next wave's makeup is previewed before the player ends the day.
- Zombies path toward the base center, choosing the weakest route.
- Tone: daytime is bright and cozy; night brings fog, firelight and red glow.

---

## Scavenging (match-3)
- Swipe to swap. Matched tiles are resources (wood, stone, food, water, scrap, ammo), and whatever you match is what you bring home.
- **Special pieces:** match 4 makes a line clear, an L or T shape makes a bomb, match 5 makes a color bomb. Swapping two specials makes a combo.
- **Blockers:** zombies shamble onto the board (clear them with adjacent ammo matches); crates, rubble, barbed wire, infection.
- **Goals:** collect X of a resource, clear zombies, rescue a hero, survive N turns.
- **Lives:** 5 maximum, and one regenerates every 30 minutes. A life is lost only on a failed run. The Infirmary and the Medic hero raise the maximum and speed up regeneration.
- **Mission map:** every stage is handmade, released in batches (Gardenscapes-style). Story missions with hero rescues are spread across the map.

### Stage features (added batch by batch)
- **Multi-board stages:** two or more boards in one stage, played in order. Finishing a board's goals slides in the next board; moves carry over. Every board must be completed.
- **Portals:** tiles entering one portal drop out of its paired portal elsewhere on the board.
- **Board shapes:** holes, irregular layouts, conveyor belts that shift rows each move.
- **Obstacles (introduced gradually):** crates (1–3 layers), rubble, barbed wire (locks a tile), infection (spreads if not cleared), zombies (walk a step each turn), boarded doors (open after N matches nearby), generators (power portals or conveyors), lockers (hold a hidden reward).
- **Stage format:** each batch is one JSON file in `assets/levels/`, generated from ASCII layouts in `tools/build_levels.py`. New batches need no code changes.
- **Balancing:** `node tools/bot.mjs assets/levels/batch-01.json 30` plays every level with a greedy bot; `CASUAL=0.5` makes it pick random moves half the time, closer to a casual player. Target casual win rates: ~95% for tutorial levels, 60–85% mid-batch, 35–55% for the batch finale.

### Specials (batch 1)
| Make it | Special | Effect |
|---|---|---|
| 4 in a row | Rocket | Clears its row or column (direction of the match) |
| L or T shape | Grenade | Blasts a 5×5 area (corners excluded) |
| 5 in a row | Flare | Clears every tile of the most common type, or of the type it's swapped with |
| Rocket + Rocket | | Row **and** column |
| Rocket + Grenade | | Three rows and three columns |
| Grenade + Grenade | | 7×7 blast |
| Flare + Rocket / Grenade | | Every tile of that type becomes one and fires |
| Flare + Flare | | Clears the whole board |
Specials can also be tapped to fire (costs a move). Leftover moves at the end become rockets for bonus loot.

### Batch 1 — The Outskirts (levels 1–20)
Introduces in order: matching (1), rockets (2), grenades (3), crates (4), 2-hit crates (5), barbed wire (6), goo (7), zombies (8), ammo (9), survivors (10), broken ground / diagonal falling (11), thick goo (12), tough zombies (13), wire mazes (14), portals (15), portal rescue (16), fortress crates (17), outbreak (18), two boards (19), finale (20).

## Quiet assistance
| Trigger | Help |
|---|---|
| Fails the same level 3 times | Slightly more resource tiles, or a free booster |
| Base breached 2 nights in a row | A targeted hint ("North side needs a wall") plus a supply drop |
| Resources stuck low | A bonus scavenging run with no life cost |
| Returning after time away | A welcome-back care package |

---

## Assets
The Kenney All-in-1 pack (CC0), from the `Kenney` GitHub release.
- **Base:** 3D Survival Kit, Graveyard Kit, Fantasy Town Kit; Animated Characters Survivors for survivors and zombies
- **Puzzle:** 2D resource icons rendered from the 3D models for consistency; Particle Pack for effects
- **UI:** UI Pack, Game Icons
- **Audio:** Interface Sounds, Impact Sounds, Music Loops, Music Jingles

## Build order
1. **3D base:** grid, camera, place / move / rotate / store, save ← *next*
2. **Scavenging match-3:** resource tiles flow into storage; lives
3. **Economy:** costs, production buildings, storage caps, crafting tiers
4. **Nights:** zombie pathing, wall damage, defenders, dawn report
5. **Heroes, missions, map:** first handmade stage batch, multi-board stages, portals
6. **Polish:** audio, lighting, tutorial, quiet assistance, balancing
