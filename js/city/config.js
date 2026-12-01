// World scale and performance settings. Numbers tuned from the stress test on an iPhone.
import { Save } from '../core/save.js';

export const TILE = 8;              // road width in metres (Kenney road tile x8: two 4 m lanes)
export const LOT = 16;              // building lot between roads
export const CHUNK = TILE + LOT;    // one block: road row + road column + lot = 24 m
export const WORLD = 36;            // world is WORLD x WORLD blocks (864 m square)
export const LANE = 2.0;            // lane centre offset from road centre
export const ROAD_HALF = TILE / 2;
export const SIDEWALK = ROAD_HALF + 0.9;   // where people walk, from the road centre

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
