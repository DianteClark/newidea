# Open City — Design

*Working title.* A pocket open-world city sandbox for phones, in the spirit of the classic GTA games.
Low-poly 3D (Kenney city, car and character kits), played from a chase camera, runs as a home-screen web app.

The previous game (zombie base builder + match-3) is preserved on the `archive/zombie-v1` branch.

## Pillars
- **Free roam first.** Walk anywhere, take any car, cause trouble, earn money. Missions and story can be layered on later.
- **Feels great on a phone.** One-thumb steering, big buttons, 60 fps.
- **A city that's alive around you.** Traffic, pedestrians and police react to what you do.

## Performance budget (from the stress test on an iPhone, iOS 18)
| Setting | High | Low |
|---|---|---|
| Live area (blocks around the player) | 9×9 (≈180 m) | 7×7 |
| Real shadows | blocks right around the player | off |
| Fully animated people | nearest 32 | nearest 16 |
| Traffic / people per block | 5 / 8 | 4 / 6 |
| Render resolution | 100% | 75% |

Rules that keep it fast:
- Everything static is **instanced** (one draw call per model type).
- Only blocks the **camera can see** are drawn; cars and people off-screen are skipped.
- People beyond the nearest few are **instanced** with a walking bob instead of skinned animation.
- Shadows come from a **shadow-only layer** around the player; everything else gets a **blob shadow** (one draw call).
- The map is **data until you get close**: blocks are generated on demand, the same every time.
- Stress test lives at `stress.html` for checking new devices.

## World
- 36×36 blocks (864 m square). A block is 24 m: an 8 m road row (two 4 m lanes), an 8 m road column and a 16×16 m lot with a ~1.8 m sidewalk around the buildings.
- Every intersection has traffic lights (11 s cycle, offset per crossing). AI cars stop on red, don't enter a crossing they can't clear, yield to oncoming traffic when turning left, only brake for things in their own lane or turning path, and pass parked cars or wrecks using the other lane.
- Downtown towers near the centre, suburbs further out.
- Cash pickups on sidewalks (respawn after 2 minutes).

## Wanted level
| Crime | Heat |
|---|---|
| Carjacking a driver | +0.5 |
| Punching someone | +0.4 |
| Running someone over | +1 |
| Ramming a police car | +1 |
| Blowing up a car nearby | +1 |
| Punching / running over an officer | +1.5 / +2 |

Stars = whole heat points (max 5). Police cars: 1, 2, 4, 6, 8 for 1–5 stars, arriving from out of sight.
Officers get out when you're on foot near a stopped cruiser; staying next to one while not running fills the **Busted** meter.
Stay more than 55 m from all police for 7 s + 3.5 s per star and the stars clear (they blink while you're evading).
Wasted costs 10% of your cash (hospital bill); Busted costs 20% (fine).

## Economy
| Earn | How |
|---|---|
| Cash pickups | Green bills on sidewalks (respawn after 2 min); people sometimes drop cash |
| Taxi | Get in a taxi, tap **Start taxi job**. Pick up → drop off before the timer; fare = $20 + 0.32/m + time bonus. Chains until you fail or leave the car |
| Delivery | Van / pickup / delivery truck, tap **Start delivery job**. 3 drops on one timer; $120 each + time bonus |
| Street races | Drive into a 🏁 marker. Beat par time through all checkpoints: $400 / $700 / $1,200; best times saved |
| Businesses | Corner Store $1.5k ($25/min), Car Wash $4k ($60), Night Club $9k ($130), Apartments $18k ($250), Downtown Tower $40k ($500) |

| Spend | |
|---|---|
| Dealership ($) | Sedan $800 … Sports Coupe $8k, Race Car $15k, Prototype $25k. Bought cars wait outside |
| Garage (G) | Drive in to store a car (4 spaces); walk in to take one out |

## Controls
- **Left thumb:** floating joystick. On foot it moves relative to the camera; in a car it steers (push up/down for gas/brake).
- **Drag anywhere else:** look around.
- **Right buttons:** Enter/Exit (orange), Punch and Run on foot; Gas, Brake and Drift (handbrake) in a car.
- Keyboard for testing: WASD/arrows, E to enter/exit, Q to punch, Shift to run, Space for handbrake.

## Roadmap
1. **Core** ✅ — streaming city, walk/run, steal and drive any car, arcade handling with drift, traffic that follows lanes and turns smoothly, pedestrians that flee or get knocked down, collisions, chase camera, minimap, cash, engine sound, quality setting.
2. **Chaos** ✅ — wanted level (1–5 stars), police cars that hunt and ram you (same physics as yours), officers who chase you on foot and arrest you, punching, health with slow regen, car damage (smoke → fire → explosion → wreck, with chain reactions and flying parts), WASTED / BUSTED with respawn at the hospital or police HQ.
3. **Economy** ✅ — taxi fares (any taxi), delivery runs (vans/trucks), 3 timed street races; car dealership with 11 cars that drive differently; garage storing 4 cars; 5 businesses that pay per minute (half rate offline, capped at 8 h).
4. **Polish** — missions, day/night, radio, more sounds, pause menu.
