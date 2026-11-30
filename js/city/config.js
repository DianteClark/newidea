// World scale and performance settings. Numbers tuned from the stress test on an iPhone.
import { Save } from '../core/save.js';

export const TILE = 5;              // metres per road tile (Kenney city kit x5)
export const CHUNK = 4 * TILE;      // one block: road row + road column + 3x3 lot = 20 m
export const WORLD = 40;            // world is WORLD x WORLD blocks (800 m square)
export const LANE = 1.25;           // lane centre offset from road centre
export const ROAD_HALF = TILE / 2;

export const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]];   // 0:+z 1:+x 2:-z 3:-x

export const QUALITY = {
  high: { radius: 4, shadows: true, detail: 32, res: 1, cars: 5, peds: 8, label: 'High' },
  low:  { radius: 3, shadows: false, detail: 16, res: 0.75, cars: 4, peds: 6, label: 'Low' },
};

export const settings = {
  quality: Save.get('quality', 'high'),
  get q() { return QUALITY[this.quality] ?? QUALITY.high; },
  set(name) { this.quality = name; Save.set('quality', name); },
};
