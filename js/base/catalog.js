// Everything the player can place on the grid.
//
// size:   [width, depth] in tiles (before rotation)
// layer:  'object' (default) or 'ground' — ground items (paths, floors) sit under objects
// paint:  true = can drag to lay a line of them (walls, fences, paths)
// parts:  models that make up the item
//   m: model path under assets/models (no .glb)   s: uniform scale
//   p: [x, y, z] offset in tiles from the footprint centre   r: y-rotation in degrees
//   box: [w, h, d] + color — a simple coloured block (dirt beds etc.)
//   raw: true = don't auto-centre the model on its bounding box
//
// Survival Kit models are built on a 0.5-unit grid, so they use scale 2 to fill a tile.

export const CATEGORIES = [
  { id: 'defense',    name: 'Defense' },
  { id: 'housing',    name: 'Housing' },
  { id: 'production', name: 'Production' },
  { id: 'crafting',   name: 'Crafting' },
  { id: 'support',    name: 'Support' },
  { id: 'decor',      name: 'Decor' },
  { id: 'paths',      name: 'Paths' },
];

export const ITEMS = [
  // ---------- Defense ----------
  { id: 'fence_wood',      name: 'Wood Fence',      cat: 'defense', size: [1, 1], paint: true, parts: [{ m: 'survival/fence', s: 2 }],
    wall: { edge: [{ m: 'survival/fence', s: 2, raw: true }], post: [{ box: [0.15, 1.08, 0.15], color: '#b5603c' }] } },
  { id: 'fence_fortified', name: 'Fortified Fence', cat: 'defense', size: [1, 1], paint: true, parts: [{ m: 'survival/fence-fortified', s: 2 }],
    wall: { edge: [{ m: 'survival/fence-fortified', s: 2, raw: true }], post: [{ box: [0.2, 1.12, 0.2], color: '#a8573a' }] } },
  { id: 'gate_wood',       name: 'Fence Gate',      cat: 'defense', size: [1, 1], parts: [{ m: 'survival/fence-doorway', s: 2 }],
    wall: { gate: true, edge: [{ m: 'survival/fence-doorway', s: 2, raw: true }] } },
  { id: 'wall_metal',      name: 'Metal Wall',      cat: 'defense', size: [1, 1], paint: true, parts: [{ m: 'survival/metal-panel-screws', s: 2 }],
    wall: { edge: [{ m: 'survival/metal-panel-screws', s: 2, raw: true, p: [0, 0, -0.44] }], post: [{ box: [0.18, 1.06, 0.18], color: '#6f7590' }] } },
  { id: 'wall_stone',      name: 'Stone Wall',      cat: 'defense', size: [1, 1], paint: true, parts: [{ m: 'graveyard/stone-wall', s: 1 }],
    wall: { edge: [{ m: 'graveyard/stone-wall', raw: true }], curve: { parts: [{ m: 'graveyard/stone-wall-curve', raw: true }], edges: ['n', 'e'] },
      post: [{ m: 'graveyard/border-pillar', s: 1.35 }] } },
  { id: 'fence_iron',      name: 'Iron Fence',      cat: 'defense', size: [1, 1], paint: true, parts: [{ m: 'graveyard/iron-fence', s: 1 }],
    wall: { edge: [{ m: 'graveyard/iron-fence', raw: true }], curve: { parts: [{ m: 'graveyard/iron-fence-curve', raw: true }], edges: ['n', 'w'] },
      post: [{ m: 'graveyard/pillar-small', s: 1.25 }] } },
  { id: 'watchtower',      name: 'Watchtower',      cat: 'defense', size: [1, 1], parts: [
      { m: 'survival/structure-floor', s: 2 },
      { m: 'survival/structure', s: 2, p: [0, 1.08, 0] },
      { m: 'survival/structure-canvas', s: 2, p: [0, 2.08, 0] },
    ] },

  // ---------- Housing ----------
  { id: 'bedroll',     name: 'Bedroll',     cat: 'housing', size: [1, 1], parts: [{ m: 'survival/bedroll', s: 1.6 }] },
  { id: 'tent',        name: 'Tent',        cat: 'housing', size: [2, 2], parts: [{ m: 'survival/tent-canvas', s: 3.4 }] },
  { id: 'tent_open',   name: 'Open Tent',   cat: 'housing', size: [2, 2], parts: [{ m: 'survival/tent-canvas-half', s: 3.4 }] },
  { id: 'shelter',     name: 'Shelter',     cat: 'housing', size: [2, 2], parts: [
      { m: 'survival/structure-canvas', s: 3.7 },
      { m: 'survival/bedroll', s: 1.6, p: [-0.35, 0, 0] },
      { m: 'survival/bedroll', s: 1.6, p: [0.35, 0, 0] },
    ] },
  { id: 'hut_metal',   name: 'Scrap Hut',   cat: 'housing', size: [2, 2], parts: [
      { m: 'survival/structure-metal-roof', s: 3.7 },
      { m: 'survival/bedroll', s: 1.6, p: [0, 0, 0] },
    ] },

  // ---------- Production ----------
  { id: 'campfire',    name: 'Campfire',      cat: 'production', size: [1, 1], parts: [{ m: 'survival/campfire-pit', s: 2.8 }] },
  { id: 'cookfire',    name: 'Cooking Fire',  cat: 'production', size: [1, 1], parts: [
      { m: 'survival/campfire-pit', s: 2.6 },
      { m: 'survival/campfire-stand', s: 2 },
    ] },
  { id: 'garden',      name: 'Pumpkin Patch', cat: 'production', size: [2, 2], parts: [
      { box: [1.8, 0.08, 1.8], color: '#6b4a32' },
      { m: 'graveyard/pumpkin', s: 1.3, p: [-0.45, 0.08, -0.45] },
      { m: 'graveyard/pumpkin-tall', s: 1.3, p: [0.45, 0.08, -0.45] },
      { m: 'graveyard/pumpkin-tall', s: 1.3, p: [-0.45, 0.08, 0.45] },
      { m: 'graveyard/pumpkin', s: 1.3, p: [0.45, 0.08, 0.45] },
    ] },
  { id: 'rain_barrel', name: 'Rain Barrel',   cat: 'production', size: [1, 1], parts: [
      { m: 'survival/barrel-open', s: 2, p: [-0.1, 0, -0.05] },
      { m: 'survival/bucket', s: 2, p: [0.3, 0, 0.25] },
    ] },
  { id: 'woodpile',    name: 'Woodpile',      cat: 'production', size: [1, 1], parts: [
      { m: 'survival/resource-planks', s: 1.5 },
      { m: 'survival/resource-wood', s: 2, p: [0.2, 0.14, 0.1], r: 30 },
    ] },
  { id: 'stonepile',   name: 'Stone Pile',    cat: 'production', size: [1, 1], parts: [{ m: 'survival/resource-stone-large', s: 2.2 }] },
  { id: 'fishing',     name: 'Fish Rack',     cat: 'production', size: [1, 1], parts: [{ m: 'survival/campfire-fishing-stand', s: 2 }] },

  // ---------- Crafting ----------
  { id: 'workbench',   name: 'Workbench',   cat: 'crafting', size: [1, 1], parts: [{ m: 'survival/workbench', s: 2 }] },
  { id: 'anvil',       name: 'Anvil',       cat: 'crafting', size: [1, 1], parts: [{ m: 'survival/workbench-anvil', s: 2 }] },
  { id: 'grindstone',  name: 'Grindstone',  cat: 'crafting', size: [1, 1], parts: [{ m: 'survival/workbench-grind', s: 2 }] },
  { id: 'cart',        name: 'Supply Cart', cat: 'crafting', size: [1, 2], parts: [{ m: 'town/cart-high', s: 1 }] },

  // ---------- Support ----------
  { id: 'infirmary',   name: 'Infirmary',     cat: 'support', size: [1, 1], parts: [{ m: 'town/stall-red', s: 1 }] },
  { id: 'trading',     name: 'Trading Post',  cat: 'support', size: [1, 1], parts: [{ m: 'town/stall-green', s: 1 }] },
  { id: 'chest',       name: 'Supply Chest',  cat: 'support', size: [1, 1], parts: [{ m: 'survival/chest', s: 2 }] },
  { id: 'crates',      name: 'Crates',        cat: 'support', size: [1, 1], parts: [
      { m: 'survival/box-large', s: 2, p: [-0.2, 0, 0] },
      { m: 'survival/box', s: 2, p: [0.28, 0, 0.2] },
    ] },
  { id: 'barrels',     name: 'Barrels',       cat: 'support', size: [1, 1], parts: [
      { m: 'survival/barrel', s: 2, p: [-0.2, 0, -0.15] },
      { m: 'survival/barrel', s: 2, p: [0.22, 0, 0.2] },
    ] },
  { id: 'lamppost',    name: 'Lamp Post',     cat: 'support', size: [1, 1], parts: [{ m: 'graveyard/lightpost-single', s: 1.2 }] },
  { id: 'lantern',     name: 'Lantern',       cat: 'support', size: [1, 1], parts: [{ m: 'graveyard/lantern-glass', s: 1.6 }] },
  { id: 'firebasket',  name: 'Fire Basket',   cat: 'support', size: [1, 1], parts: [{ m: 'graveyard/fire-basket', s: 1.6 }] },

  // ---------- Decor ----------
  { id: 'tree',        name: 'Tree',         cat: 'decor', size: [1, 1], parts: [{ m: 'survival/tree', s: 1.8 }] },
  { id: 'tree_tall',   name: 'Tall Tree',    cat: 'decor', size: [1, 1], parts: [{ m: 'survival/tree-tall', s: 1.8 }] },
  { id: 'tree_autumn', name: 'Autumn Tree',  cat: 'decor', size: [1, 1], parts: [{ m: 'survival/tree-autumn', s: 1.8 }] },
  { id: 'pine',        name: 'Pine',         cat: 'decor', size: [1, 1], parts: [{ m: 'graveyard/pine', s: 0.85 }] },
  { id: 'oak',         name: 'Oak',          cat: 'decor', size: [1, 1], parts: [{ m: 'town/tree', s: 0.95 }] },
  { id: 'rock',        name: 'Rock',         cat: 'decor', size: [1, 1], parts: [{ m: 'survival/rock-b', s: 1.2 }] },
  { id: 'rocks',       name: 'Rocks',        cat: 'decor', size: [1, 1], parts: [{ m: 'graveyard/rocks', s: 0.95 }] },
  { id: 'grass',       name: 'Tall Grass',   cat: 'decor', size: [1, 1], parts: [{ m: 'survival/grass-large', s: 2 }] },
  { id: 'bench',       name: 'Bench',        cat: 'decor', size: [1, 1], parts: [{ m: 'graveyard/bench', s: 1 }] },
  { id: 'hay',         name: 'Hay Bale',     cat: 'decor', size: [1, 1], parts: [{ m: 'graveyard/hay-bale', s: 1.3 }] },
  { id: 'jack',        name: 'Jack-o-Lantern', cat: 'decor', size: [1, 1], parts: [{ m: 'graveyard/pumpkin-carved', s: 1.6 }] },
  { id: 'signpost',    name: 'Signpost',     cat: 'decor', size: [1, 1], parts: [{ m: 'survival/signpost', s: 2.2 }] },
  { id: 'log',         name: 'Log',          cat: 'decor', size: [1, 1], parts: [{ m: 'survival/tree-log-small', s: 1.5, r: 90 }] },
  { id: 'fountain',    name: 'Fountain',     cat: 'decor', size: [2, 2], parts: [{ m: 'town/fountain-round-detail', s: 0.95 }] },
  { id: 'banner',      name: 'Banner',       cat: 'decor', size: [1, 1], parts: [{ m: 'town/banner-red', s: 1.1 }] },

  // ---------- Paths (ground layer) ----------
  { id: 'floor_wood',  name: 'Wood Floor',   cat: 'paths', size: [1, 1], layer: 'ground', paint: true, parts: [{ m: 'survival/floor', s: 2 }] },
  { id: 'floor_old',   name: 'Old Floor',    cat: 'paths', size: [1, 1], layer: 'ground', paint: true, parts: [{ m: 'survival/floor-old', s: 2 }] },
  { id: 'path_stone',  name: 'Stone Path',   cat: 'paths', size: [1, 1], layer: 'ground', paint: true, parts: [{ m: 'town/road', s: 1 }] },
  { id: 'path_planks', name: 'Boardwalk',    cat: 'paths', size: [1, 1], layer: 'ground', paint: true, parts: [{ m: 'town/planks', s: 1 }] },
  { id: 'path_dirt',   name: 'Dirt Path',    cat: 'paths', size: [1, 1], layer: 'ground', paint: true, parts: [{ box: [1, 0.03, 1], color: '#a48460' }] },
];

export const ITEM_BY_ID = Object.fromEntries(ITEMS.map((it) => [it.id, it]));

export function footprint(item, rot) {
  const [w, d] = item.size;
  return rot % 2 === 0 ? [w, d] : [d, w];
}

export function allModelPaths() {
  const set = new Set();
  for (const it of ITEMS) {
    const parts = [...it.parts, ...(it.wall?.edge ?? []), ...(it.wall?.curve?.parts ?? []), ...(it.wall?.post ?? [])];
    for (const p of parts) if (p.m) set.add(p.m);
  }
  return [...set];
}
