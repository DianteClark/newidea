// Plays levels with a greedy bot to check they're beatable and measure difficulty.
// usage: node tools/bot.mjs assets/levels/batch-01.json [runs] [levelId]
import { readFileSync } from 'node:fs';
import { Engine } from '../js/puzzle/engine.js';

const [file, runsArg = '40', only] = process.argv.slice(2);
const CASUAL = process.env.CASUAL ? +process.env.CASUAL : 0; // chance of a random move instead of the best one
const batch = JSON.parse(readFileSync(file, 'utf8'));
const RUNS = +runsArg;

function progress(e) {
  let p = e.boardIndex * 1000;
  for (const g of e.goals) p += Math.min(g.have, g.n) / Math.max(g.n, 1) * 100;
  return p;
}

function pickMove(e, rng) {
  const moves = e.findMoves();
  if (!moves.length) return null;
  if (rng() < CASUAL) {
    // random swap that is valid
    for (let i = 0; i < 20; i++) {
      const m = moves[Math.floor(rng() * moves.length)];
      if (m.length === 2 || rng() < 0.3) return m;
    }
  }
  let best = null, bestScore = -Infinity;
  for (const m of moves) {
    const sim = e.clone(1234);
    const r = m.length === 1 ? sim.tapSpecial(...m[0]) : sim.trySwap(...m[0], ...m[1]);
    if (!r.ok) continue;
    let score = progress(sim) - progress(e);
    // value making specials, slight penalty for spending specials early on nothing
    for (const s of r.steps) if (s.t === 'clear') score += s.created.length * 3;
    if (sim.won) score += 10000;
    score += rng() * 2;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best;
}

let rngState = 99;
const rng = () => ((rngState = (rngState * 1664525 + 1013904223) >>> 0) / 4294967296);

for (const level of batch.levels) {
  if (only && String(level.id) !== only) continue;
  let wins = 0, movesLeftSum = 0, usedSum = 0, usedRuns = 0, errors = 0, shuffles = 0, stuck = 0;
  for (let run = 0; run < RUNS; run++) {
    try {
      const e = new Engine(level, { seed: run * 7919 + 1 });
      let turns = 0;
      while (e.canAct() && turns++ < 200) {
        const m = pickMove(e, rng);
        if (!m) { stuck++; break; }
        const r = m.length === 1 ? e.tapSpecial(...m[0]) : e.trySwap(...m[0], ...m[1]);
        shuffles += r.steps.filter((s) => s.t === 'shuffle').length;
      }
      if (e.won) { wins++; movesLeftSum += e.movesLeft; usedSum += level.moves - e.movesLeft; usedRuns++; }
    } catch (err) { errors++; if (errors === 1) console.error(`L${level.id}:`, err.stack.split('\n').slice(0, 3).join(' | ')); }
  }
  const pct = Math.round((wins / RUNS) * 100);
  console.log(`L${String(level.id).padStart(2)} ${level.name.padEnd(22)} win ${String(pct).padStart(3)}%  used ${usedRuns ? (usedSum / usedRuns).toFixed(1) : '-'}/${level.moves}  shuffles ${shuffles}  stuck ${stuck}  errors ${errors}`);
}
