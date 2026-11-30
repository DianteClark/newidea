// Match-3 rules engine. Pure logic — no DOM — so it runs in the browser and in Node (for level bots).
//
// Every player action returns a list of "steps" (swap, clear, fall, shuffle, nextBoard...) with a board
// snapshot after each one. The renderer just animates the steps in order.

export const RES = ['wood', 'stone', 'food', 'water', 'scrap', 'ammo'];

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SPECIAL_CHARS = { h: 'rocketH', v: 'rocketV', b: 'grenade', f: 'flare' };

export class Engine {
  constructor(level, { seed = (Math.random() * 1e9) | 0 } = {}) {
    this.level = level;
    this.rng = mulberry32(seed);
    this.movesLeft = level.moves;
    this.nextId = 1;
    this.loot = Object.fromEntries(RES.map((r) => [r, 0]));
    this.won = false;
    this.lost = false;
    this.loadBoard(0);
  }

  // ------------------------------------------------------------------ setup
  loadBoard(i) {
    this.boardIndex = i;
    const b = this.level.boards[i];
    this.board = b;
    this.colors = (b.colors ?? this.level.colors).map((c) => RES.indexOf(c));
    const rows = b.layout.map((r) => r.trim().split(/\s+/));
    this.H = rows.length;
    this.W = Math.max(...rows.map((r) => r.length));
    this.cells = [];
    const totals = { crate: 0, zombie: 0, wire: 0, goo: 0 };
    for (let y = 0; y < this.H; y++) {
      const row = [];
      for (let x = 0; x < this.W; x++) {
        const tok = rows[y][x] ?? '#';
        if (tok === '#') { row.push(null); continue; }
        const c = { x, y, tile: null, blocker: null, wire: false, goo: 0, portalTo: null, portalFrom: null, fixed: null };
        for (const t of tok.split('+')) {
          if (t === '.') continue;
          if (/^c[1-3]$/.test(t)) { c.blocker = { kind: 'crate', hp: +t[1] }; totals.crate++; }
          else if (/^z[1-3]$/.test(t)) { c.blocker = { kind: 'zombie', hp: +t[1] }; totals.zombie++; }
          else if (t === 'w') { c.wire = true; totals.wire++; }
          else if (/^g[1-2]$/.test(t)) { c.goo = +t[1]; totals.goo += +t[1]; }
          else if (/^[0-5]$/.test(t)) c.fixed = { color: this.colors[+t] };
          else if (t === 'S') c.fixed = { survivor: true };
          else if (SPECIAL_CHARS[t]) c.fixed = { special: SPECIAL_CHARS[t] };
          else if (/^[0-5][hvb]$/.test(t)) c.fixed = { color: this.colors[+t[0]], special: SPECIAL_CHARS[t[1]] };
        }
        row.push(c);
      }
      this.cells.push(row);
    }
    for (const [x1, y1, x2, y2] of b.portals ?? []) {
      this.cell(x1, y1).portalTo = [x2, y2];
      this.cell(x2, y2).portalFrom = [x1, y1];
    }
    // Spawners: top-most cell of each column with only void above. Exits: bottom-most.
    for (let x = 0; x < this.W; x++) {
      for (let y = 0; y < this.H; y++) {
        const c = this.cell(x, y);
        if (!c) continue;
        c.spawner = !c.portalFrom && [...Array(y).keys()].every((yy) => !this.cell(x, yy));
        c.exit = !this.cell(x, y + 1) && !c.portalTo;
      }
    }
    this.surv = { total: b.survivors?.total ?? 0, max: b.survivors?.max ?? 2, spawned: 0 };
    this.goals = (b.goals ?? []).map((g) => ({ ...g, n: g.n ?? totals[g.type] ?? 0, have: 0 }));
    this.stats = { crate: 0, zombie: 0, wire: 0, goo: 0, survivor: 0, collect: Object.fromEntries(RES.map((r) => [r, 0])) };
    this.initialFill();
  }

  initialFill() {
    for (let attempt = 0; attempt < 50; attempt++) {
      this.forCells((c) => {
        c.tile = null;
        if (c.blocker) return;
        if (c.fixed?.survivor) { c.tile = this.newSurvivor(); this.surv.spawned++; return; }
        if (c.fixed) { c.tile = this.newTile(c.fixed.color ?? -1, c.fixed.special ?? null); return; }
        c.tile = this.newTile(this.safeColor(c.x, c.y));
      });
      if (this.findMoves().length) return;
    }
  }

  safeColor(x, y) {
    const bad = new Set();
    const col = (xx, yy) => this.cell(xx, yy)?.tile?.color;
    if (col(x - 1, y) != null && col(x - 1, y) === col(x - 2, y)) bad.add(col(x - 1, y));
    if (col(x, y - 1) != null && col(x, y - 1) === col(x, y - 2)) bad.add(col(x, y - 1));
    const ok = this.colors.filter((c) => !bad.has(c));
    return ok[Math.floor(this.rng() * ok.length)] ?? this.colors[0];
  }

  newTile(color, special = null) {
    return { id: this.nextId++, kind: 'res', color: special === 'flare' ? -1 : color, special };
  }
  newSurvivor() { return { id: this.nextId++, kind: 'survivor', color: -1, special: null }; }
  randomColor() { return this.colors[Math.floor(this.rng() * this.colors.length)]; }

  // ------------------------------------------------------------------ helpers
  cell(x, y) { return y >= 0 && y < this.H && x >= 0 && x < this.W ? this.cells[y][x] : null; }
  forCells(fn) { for (const row of this.cells) for (const c of row) if (c) fn(c); }
  movable(c) { return !!(c && c.tile && !c.wire && !c.blocker); }
  matchable(t) { return t && t.kind === 'res' && t.color >= 0; }

  snapshot() {
    return {
      W: this.W, H: this.H, boardIndex: this.boardIndex,
      cells: this.cells.map((row) => row.map((c) => c && ({
        t: c.tile && { ...c.tile }, b: c.blocker && { ...c.blocker }, w: c.wire, g: c.goo,
        pt: c.portalTo, pf: c.portalFrom, ex: c.exit,
      }))),
      goals: this.goals.map((g) => ({ ...g })),
      movesLeft: this.movesLeft,
    };
  }

  // ------------------------------------------------------------------ matching
  findRuns() {
    const runs = [];
    const scan = (horiz) => {
      const outer = horiz ? this.H : this.W, inner = horiz ? this.W : this.H;
      for (let o = 0; o < outer; o++) {
        let run = [];
        for (let i = 0; i <= inner; i++) {
          const c = i < inner ? (horiz ? this.cell(i, o) : this.cell(o, i)) : null;
          const t = c?.tile;
          const same = c && !c.blocker && this.matchable(t) && run.length && t.color === run[0].tile.color;
          if (same) run.push(c);
          else {
            if (run.length >= 3) runs.push({ cells: run, horiz });
            run = c && !c.blocker && this.matchable(t) ? [c] : [];
          }
        }
      }
    };
    scan(true); scan(false);
    return runs;
  }

  // Group overlapping runs into shapes and decide what special each creates.
  findMatches(preferred = []) {
    const runs = this.findRuns();
    if (!runs.length) return [];
    const parent = runs.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const owner = new Map();
    runs.forEach((r, i) => r.cells.forEach((c) => {
      const k = `${c.x},${c.y}`;
      if (owner.has(k)) parent[find(i)] = find(owner.get(k)); else owner.set(k, i);
    }));
    const groups = new Map();
    runs.forEach((r, i) => { const g = find(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); });

    const prefKeys = preferred.map(([x, y]) => `${x},${y}`);
    const out = [];
    for (const gr of groups.values()) {
      const cellMap = new Map();
      gr.forEach((r) => r.cells.forEach((c) => cellMap.set(`${c.x},${c.y}`, c)));
      const cells = [...cellMap.values()];
      const color = cells[0].tile.color;
      const maxLen = Math.max(...gr.map((r) => r.cells.length));
      const hasH = gr.some((r) => r.horiz), hasV = gr.some((r) => !r.horiz);
      let special = null;
      if (maxLen >= 5) special = 'flare';
      else if (hasH && hasV) special = 'grenade';
      else if (maxLen === 4) special = gr[0].horiz ? 'rocketH' : 'rocketV';

      let at = null;
      if (special) {
        const pk = prefKeys.find((k) => cellMap.has(k));
        if (pk) at = cellMap.get(pk);
        else if (hasH && hasV) {
          const counts = new Map();
          gr.forEach((r) => r.cells.forEach((c) => counts.set(c, (counts.get(c) ?? 0) + 1)));
          at = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
        } else {
          const longest = gr.reduce((a, b) => (b.cells.length > a.cells.length ? b : a));
          at = longest.cells[Math.floor(longest.cells.length / 2)];
        }
      }
      out.push({ cells, color, special, at });
    }
    return out;
  }

  // Does swapping a<->b produce a match? (no state change)
  swapMakesMatch(a, b) {
    [a.tile, b.tile] = [b.tile, a.tile];
    const ok = this.matchAt(a) || this.matchAt(b);
    [a.tile, b.tile] = [b.tile, a.tile];
    return ok;
  }

  matchAt(c) {
    const t = c.tile;
    if (!this.matchable(t)) return false;
    const same = (x, y) => { const n = this.cell(x, y); return n && !n.blocker && this.matchable(n.tile) && n.tile.color === t.color; };
    let h = 1, v = 1;
    for (let x = c.x - 1; same(x, c.y); x--) h++;
    for (let x = c.x + 1; same(x, c.y); x++) h++;
    for (let y = c.y - 1; same(c.x, y); y--) v++;
    for (let y = c.y + 1; same(c.x, y); y++) v++;
    return h >= 3 || v >= 3;
  }

  isSpecial(t) { return t && t.kind === 'res' && !!t.special; }

  findMoves() {
    const moves = [];
    this.forCells((a) => {
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const b = this.cell(a.x + dx, a.y + dy);
        if (!this.movable(a) || !this.movable(b)) continue;
        if ((this.isSpecial(a.tile) && b.tile.kind === 'res') || (this.isSpecial(b.tile) && a.tile.kind === 'res') || this.swapMakesMatch(a, b)) {
          moves.push([[a.x, a.y], [b.x, b.y]]);
        }
      }
    });
    // A lone special can also be tapped
    this.forCells((c) => { if (this.movable(c) && this.isSpecial(c.tile)) moves.push([[c.x, c.y]]); });
    return moves;
  }

  // ------------------------------------------------------------------ player actions
  canAct() { return !this.won && !this.lost && this.movesLeft > 0; }

  trySwap(ax, ay, bx, by) {
    const a = this.cell(ax, ay), b = this.cell(bx, by);
    if (!this.canAct() || !a || !b || Math.abs(ax - bx) + Math.abs(ay - by) !== 1) return { ok: false, steps: [] };
    if (!this.movable(a) || !this.movable(b)) return { ok: false, steps: [{ t: 'nudge', a: [ax, ay], b: [bx, by] }] };

    const steps = [];
    [a.tile, b.tile] = [b.tile, a.tile];
    steps.push({ t: 'swap', a: [ax, ay], b: [bx, by], snap: this.snapshot() });

    const ta = b.tile, tb = a.tile; // ta = tile that moved from a to b
    const specA = this.isSpecial(ta), specB = this.isSpecial(tb);
    const survivorInvolved = ta.kind === 'survivor' || tb.kind === 'survivor';

    if ((specA || specB) && !survivorInvolved) {
      this.movesLeft--;
      this.comboSwap(b, a, steps);
    } else {
      const matches = this.findMatches([[bx, by], [ax, ay]]);
      if (!matches.length) {
        [a.tile, b.tile] = [b.tile, a.tile];
        steps.push({ t: 'swapBack', a: [ax, ay], b: [bx, by], snap: this.snapshot() });
        return { ok: false, steps };
      }
      this.movesLeft--;
      this.resolve(matches, [], steps);
    }
    this.afterTurn(steps);
    return { ok: true, steps };
  }

  tapSpecial(x, y) {
    const c = this.cell(x, y);
    if (!this.canAct() || !this.movable(c) || !this.isSpecial(c.tile)) return { ok: false, steps: [] };
    const steps = [];
    this.movesLeft--;
    this.resolve([], [{ cell: c, tile: c.tile }], steps);
    this.afterTurn(steps);
    return { ok: true, steps };
  }

  // moved = cell where the dragged tile landed, other = the other cell
  comboSwap(moved, other, steps) {
    const t1 = moved.tile, t2 = other.tile;
    const s1 = t1.special, s2 = t2.special;
    const at = moved;
    const fx = [];
    let area = [];
    const activations = [];
    const kinds = [s1, s2].filter(Boolean).sort().join('+');

    const consume = (c) => { c.tile = null; };

    if (s1 === 'flare' || s2 === 'flare') {
      const flareCell = s1 === 'flare' ? moved : other;
      const otherCell = flareCell === moved ? other : moved;
      const ot = otherCell.tile;
      consume(flareCell);
      if (ot.special === 'flare') {
        consume(otherCell);
        this.forCells((c) => area.push(c));
        fx.push({ kind: 'flareAll', x: at.x, y: at.y });
      } else {
        const color = ot.color;
        const targets = [];
        this.forCells((c) => { if (c.tile && c.tile.kind === 'res' && c.tile.color === color && !c.blocker) targets.push(c); });
        fx.push({ kind: 'flare', x: flareCell.x, y: flareCell.y, targets: targets.map((c) => [c.x, c.y]) });
        if (ot.special === 'rocketH' || ot.special === 'rocketV' || ot.special === 'grenade') {
          for (const c of targets) {
            const sp = ot.special === 'grenade' ? 'grenade' : (this.rng() < 0.5 ? 'rocketH' : 'rocketV');
            c.tile.special = sp;
            activations.push({ cell: c, tile: c.tile });
          }
          steps.push({ t: 'convert', cells: targets.map((c) => [c.x, c.y]), snap: this.snapshot() });
        } else {
          area = targets;
        }
      }
    } else if (kinds === 'rocketH+rocketH' || kinds === 'rocketV+rocketV' || kinds === 'rocketH+rocketV') {
      consume(moved); consume(other);
      area = this.lineCells(at.x, at.y, true).concat(this.lineCells(at.x, at.y, false));
      fx.push({ kind: 'row', x: at.x, y: at.y }, { kind: 'col', x: at.x, y: at.y });
    } else if (kinds === 'grenade+rocketH' || kinds === 'grenade+rocketV') {
      consume(moved); consume(other);
      for (let d = -1; d <= 1; d++) {
        area.push(...this.lineCells(at.x, at.y + d, true), ...this.lineCells(at.x + d, at.y, false));
        fx.push({ kind: 'row', x: at.x, y: at.y + d }, { kind: 'col', x: at.x + d, y: at.y });
      }
    } else if (kinds === 'grenade+grenade') {
      consume(moved); consume(other);
      area = this.blastCells(at.x, at.y, 3);
      fx.push({ kind: 'blast', x: at.x, y: at.y, r: 3 });
    } else {
      // Special + normal tile: matches first if any, otherwise the special just fires
      const matches = this.findMatches([[moved.x, moved.y], [other.x, other.y]]);
      const spCell = this.isSpecial(t1) ? moved : other;
      this.resolve(matches, matches.length ? [] : [{ cell: spCell, tile: spCell.tile }], steps);
      return;
    }
    this.resolve([], activations, steps, { area, fx });
  }

  lineCells(x, y, horiz) {
    const out = [];
    if (horiz) { for (let i = 0; i < this.W; i++) { const c = this.cell(i, y); if (c) out.push(c); } }
    else { for (let i = 0; i < this.H; i++) { const c = this.cell(x, i); if (c) out.push(c); } }
    return out;
  }

  blastCells(x, y, r) {
    const out = [];
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (r === 2 && Math.abs(dx) === 2 && Math.abs(dy) === 2) continue;
      const c = this.cell(x + dx, y + dy);
      if (c) out.push(c);
    }
    return out;
  }

  // ------------------------------------------------------------------ resolution
  // matches: from findMatches. activations: specials to fire. extra: { area: cells to hit, fx }
  resolve(matches, activations, steps, extra = null) {
    let moved = [];
    let first = true;
    for (let guard = 0; guard < 60; guard++) {
      if (!first) {
        matches = this.findMatches(moved);
        activations = [];
        extra = null;
      }
      first = false;
      if (!matches.length && !activations.length && !extra) break;
      this.clearPhase(matches, activations, extra, steps);
      moved = this.settle(steps);
    }
  }

  clearPhase(matches, activations, extra, steps) {
    const step = { t: 'clear', cleared: [], hits: [], fx: extra?.fx ? [...extra.fx] : [], created: [], rescued: [] };
    const queue = [...activations];
    const fired = new Set(activations.map((a) => a.tile.id));
    const creating = new Map();   // cell key -> new special tile

    const hitCell = (c, cause) => {
      if (c.blocker) {
        c.blocker.hp--;
        step.hits.push({ x: c.x, y: c.y, kind: c.blocker.kind, hp: c.blocker.hp });
        if (c.blocker.hp <= 0) { this.stats[c.blocker.kind]++; c.blocker = null; }
        return;
      }
      const t = c.tile;
      if (c.goo > 0 && (t || cause !== 'adjacent')) {
        c.goo--;
        this.stats.goo++;
        step.hits.push({ x: c.x, y: c.y, kind: 'goo', hp: c.goo });
      }
      if (!t) return;
      if (t.kind === 'survivor') return;           // survivors can't be destroyed
      if (creating.get(`${c.x},${c.y}`) === t) return; // just-made specials survive this phase
      if (c.wire) {
        c.wire = false;
        this.stats.wire++;
        step.hits.push({ x: c.x, y: c.y, kind: 'wire', hp: 0 });
      }
      if (t.special && !fired.has(t.id) && !creating.has(`${c.x},${c.y}`)) {
        fired.add(t.id);
        queue.push({ cell: c, tile: t });
      }
      if (t.color >= 0) {
        const res = RES[t.color];
        this.loot[res]++;
        this.stats.collect[res]++;
      }
      step.cleared.push({ id: t.id, x: c.x, y: c.y, color: t.color, special: t.special, cause });
      c.tile = null;
    };

    // 1) matches
    for (const m of matches) {
      const adj = new Set();
      for (const c of m.cells) {
        hitCell(c, 'match');
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const n = this.cell(c.x + dx, c.y + dy);
          if (n && n.blocker && !adj.has(n)) adj.add(n);
        }
      }
      for (const n of adj) hitCell(n, 'adjacent');
      if (m.special && m.at) {
        const tile = this.newTile(m.color, m.special);
        m.at.tile = tile;
        creating.set(`${m.at.x},${m.at.y}`, tile);
        step.created.push({ x: m.at.x, y: m.at.y, tile: { ...tile }, from: m.cells.map((c) => [c.x, c.y]) });
      }
    }

    // 2) explicit area (combos)
    if (extra?.area) for (const c of extra.area) hitCell(c, 'special');

    // 3) chain-fire specials
    while (queue.length) {
      const { cell, tile } = queue.shift();
      if (cell.tile === tile) cell.tile = null;
      if (tile.color >= 0 && !step.cleared.some((e) => e.id === tile.id)) {
        this.loot[RES[tile.color]]++; this.stats.collect[RES[tile.color]]++;
        step.cleared.push({ id: tile.id, x: cell.x, y: cell.y, color: tile.color, special: tile.special, cause: 'fire' });
      } else if (!step.cleared.some((e) => e.id === tile.id)) {
        step.cleared.push({ id: tile.id, x: cell.x, y: cell.y, color: tile.color, special: tile.special, cause: 'fire' });
      }
      let area = [];
      if (tile.special === 'rocketH') { area = this.lineCells(cell.x, cell.y, true); step.fx.push({ kind: 'row', x: cell.x, y: cell.y }); }
      else if (tile.special === 'rocketV') { area = this.lineCells(cell.x, cell.y, false); step.fx.push({ kind: 'col', x: cell.x, y: cell.y }); }
      else if (tile.special === 'grenade') { area = this.blastCells(cell.x, cell.y, 2); step.fx.push({ kind: 'blast', x: cell.x, y: cell.y, r: 2 }); }
      else if (tile.special === 'flare') {
        const counts = {};
        this.forCells((c) => { if (c.tile && c.tile.kind === 'res' && c.tile.color >= 0 && !c.blocker) counts[c.tile.color] = (counts[c.tile.color] ?? 0) + 1; });
        const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
        if (best) {
          const color = +best[0];
          this.forCells((c) => { if (c.tile && c.tile.kind === 'res' && c.tile.color === color && !c.blocker) area.push(c); });
          step.fx.push({ kind: 'flare', x: cell.x, y: cell.y, targets: area.map((c) => [c.x, c.y]) });
        }
      }
      for (const c of area) if (c !== cell || c.blocker || c.goo) hitCell(c, 'special');
    }

    this.updateGoals();
    step.snap = this.snapshot();
    steps.push(step);
  }

  // Gravity + refill + survivor exits, repeated until stable. Returns cells that received tiles.
  settle(steps) {
    const landed = [];
    for (let round = 0; round < 10; round++) {
      const paths = this.gravity();
      if (paths.size) {
        steps.push({ t: 'fall', paths: [...paths.values()], snap: this.snapshot() });
        for (const p of paths.values()) landed.push(p[p.length - 1].slice(1, 3));
      }
      // Survivors reaching an exit are rescued
      const rescued = [];
      this.forCells((c) => {
        if (c.exit && c.tile?.kind === 'survivor') {
          rescued.push({ id: c.tile.id, x: c.x, y: c.y });
          c.tile = null;
          this.stats.survivor++;
        }
      });
      if (rescued.length) {
        this.updateGoals();
        steps.push({ t: 'clear', cleared: [], hits: [], fx: [], created: [], rescued, snap: this.snapshot() });
        continue;
      }
      break;
    }
    return landed;
  }

  // One cell per pass so tiles move in lockstep. Returns Map(tileId -> [[pass, x, y, portal?], ...])
  gravity() {
    const paths = new Map();
    const track = (tile, pass, x, y, portal = false) => {
      if (!paths.has(tile.id)) paths.set(tile.id, []);
      paths.get(tile.id).push([pass, x, y, portal]);
    };
    for (let pass = 1; pass < 200; pass++) {
      let changed = false;
      const movedThisPass = new Set();
      for (let y = this.H - 1; y >= 0; y--) {
        for (let x = 0; x < this.W; x++) {
          const c = this.cell(x, y);
          if (!c || c.tile || c.blocker) continue;
          const up = this.cell(x, y - 1);
          const take = (src, portal = false) => {
            const t = src.tile;
            if (!paths.has(t.id)) track(t, pass - 1, src.x, src.y);
            src.tile = null;
            c.tile = t;
            track(t, pass, x, y, portal);
            movedThisPass.add(t.id);
            changed = true;
          };
          if (up && this.movable(up) && !movedThisPass.has(up.tile.id)) { take(up); continue; }
          if (up && !up.blocker && !up.wire && !up.tile) continue; // wait for the cell above to fill
          if (c.portalFrom) {
            const src = this.cell(...c.portalFrom);
            if (this.movable(src) && !movedThisPass.has(src.tile.id)) take(src, true);
            continue;
          }
          if (!up && c.spawner) {
            const t = this.spawnTile();
            track(t, pass - 1, x, y - 1);
            c.tile = t;
            track(t, pass, x, y);
            movedThisPass.add(t.id);
            changed = true;
            continue;
          }
          // Blocked from above: slide in diagonally
          for (const dx of this.rng() < 0.5 ? [-1, 1] : [1, -1]) {
            const d = this.cell(x + dx, y - 1);
            if (!this.movable(d) || movedThisPass.has(d.tile.id)) continue;
            const below = this.cell(x + dx, y);
            if (below && !below.tile && !below.blocker) continue; // it can fall straight instead
            take(d);
            break;
          }
        }
      }
      if (!changed) break;
    }
    return paths;
  }

  spawnTile() {
    const s = this.surv;
    if (s.spawned < s.total) {
      let onBoard = 0;
      this.forCells((c) => { if (c.tile?.kind === 'survivor') onBoard++; });
      // More likely as moves run low, so rescue goals stay fair
      const pending = s.total - s.spawned;
      const chance = this.movesLeft <= pending * 5 ? 0.6 : 0.2;
      if (onBoard < s.max && this.rng() < chance) { s.spawned++; return this.newSurvivor(); }
    }
    return this.newTile(this.randomColor());
  }

  updateGoals() {
    for (const g of this.goals) {
      g.have = g.type === 'collect' ? this.stats.collect[g.res] : this.stats[g.type];
    }
  }

  goalsDone() { return this.goals.every((g) => g.have >= g.n); }

  afterTurn(steps) {
    if (this.goalsDone()) {
      if (this.boardIndex < this.level.boards.length - 1) {
        this.loadBoard(this.boardIndex + 1);
        steps.push({ t: 'nextBoard', boardIndex: this.boardIndex, snap: this.snapshot() });
      } else {
        this.won = true;
        steps.push({ t: 'win', snap: this.snapshot() });
        return;
      }
    }
    if (this.movesLeft <= 0) {
      this.lost = true;
      steps.push({ t: 'lose', snap: this.snapshot() });
      return;
    }
    if (!this.findMoves().length) this.shuffle(steps);
  }

  shuffle(steps) {
    const cells = [];
    this.forCells((c) => { if (this.movable(c) && c.tile.kind === 'res') cells.push(c); });
    const tiles = cells.map((c) => c.tile);
    for (let attempt = 0; attempt < 80; attempt++) {
      for (let i = tiles.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
      }
      cells.forEach((c, i) => { c.tile = tiles[i]; });
      if (!this.findRuns().length && this.findMoves().length) break;
      if (attempt > 40) {
        // Too constrained: recolor non-special tiles
        cells.forEach((c) => { if (!c.tile.special) c.tile.color = this.safeColor(c.x, c.y); });
      }
    }
    steps.push({ t: 'shuffle', snap: this.snapshot() });
  }

  // Deep copy for bots/simulation (shares the level definition)
  clone(seed) {
    const e = Object.create(Engine.prototype);
    Object.assign(e, this);
    e.rng = mulberry32(seed ?? ((this.rng() * 1e9) | 0));
    e.cells = this.cells.map((row) => row.map((c) => c && { ...c, tile: c.tile && { ...c.tile }, blocker: c.blocker && { ...c.blocker } }));
    e.goals = this.goals.map((g) => ({ ...g }));
    e.stats = { ...this.stats, collect: { ...this.stats.collect } };
    e.loot = { ...this.loot };
    e.surv = { ...this.surv };
    return e;
  }

  // End of level: leftover moves become rockets that fire for bonus loot.
  bonusRound() {
    const steps = [];
    let guard = 0;
    while (this.movesLeft > 0 && guard++ < 40) {
      const pool = [];
      this.forCells((c) => { if (this.movable(c) && c.tile.kind === 'res' && !c.tile.special) pool.push(c); });
      if (!pool.length) break;
      const n = Math.min(this.movesLeft, 3);
      const picks = [];
      for (let i = 0; i < n && pool.length; i++) picks.push(pool.splice(Math.floor(this.rng() * pool.length), 1)[0]);
      this.movesLeft -= picks.length;
      for (const c of picks) c.tile.special = this.rng() < 0.5 ? 'rocketH' : 'rocketV';
      steps.push({ t: 'convert', cells: picks.map((c) => [c.x, c.y]), snap: this.snapshot() });
      this.resolve([], picks.map((c) => ({ cell: c, tile: c.tile })), steps);
    }
    // Fire any specials left on the board
    const left = [];
    this.forCells((c) => { if (this.movable(c) && this.isSpecial(c.tile)) left.push({ cell: c, tile: c.tile }); });
    if (left.length) this.resolve([], left, steps);
    return steps;
  }
}
