// Puzzle screen: runs one level from start to win/lose.
import { Engine, RES } from './engine.js';
import { BoardView } from './renderer.js';
import { sprites, buildSprites, RES_STYLE } from './sprites.js';
import { Progress } from '../meta/progress.js';
import { Modal, iconURL, goalIconURL } from '../meta/modal.js';
import { Sfx, haptic } from '../core/audio.js';
import { onTap } from '../core/tap.js';

const $ = (id) => document.getElementById(id);

export class PuzzleScreen {
  constructor({ onExit }) {
    this.onExit = onExit;        // (result) => void ; result = { won, levelId, stars, loot }
    this.view = new BoardView($('board'), {
      onSwap: (a, b) => this.swap(a, b),
      onTap: (x, y) => this.tap(x, y),
      goalAnchor: (kind) => this.goalAnchor(kind),
      onGoalPing: (kind) => this.pingGoal(kind),
      onInteract: () => this.resetHint(),
      topInset: () => $('pz-top').getBoundingClientRect().bottom + 12,
      bottomInset: () => 28 + this.safeBottom(),
    });
    onTap($('btn-pz-quit'), () => this.askQuit());
  }

  safeBottom() {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--sab');
    return parseFloat(v) || 0;
  }

  open(level) {
    buildSprites();
    this.level = level;
    this.engine = new Engine(level);
    this.movesMade = 0;
    this.busy = false;
    this.ended = false;
    $('screen-puzzle').classList.remove('hidden');
    $('pz-level').textContent = `Level ${level.id}`;
    this.view.hasSurvivors = level.boards.some((b) => b.survivors);
    // fresh board state (this used to stay locked after a win/loss)
    const v = this.view;
    v.inputLocked = true;
    v.pos.clear(); v.popping = []; v.fx = []; v.particles = []; v.flyers = []; v.texts = []; v.banners = [];
    v.boardShift = 0; v.shakeAmt = 0; v.highlight = null; v.pressed = null;
    v.setSnapshot(this.engine.snapshot());
    v.start();
    v.layout();
    this.renderHud(this.engine.snapshot());
    this.busy = true;
    v.introDrop().then(() => {
      if (this.level !== level) return;
      this.busy = false;
      v.inputLocked = false;
      this.resetHint();
    });
  }

  close() {
    clearTimeout(this.hintT);
    this.view.stop();
    $('screen-puzzle').classList.add('hidden');
  }

  // ---------------------------------------------------------------- HUD
  renderHud(snap) {
    $('pz-moves').textContent = snap.movesLeft;
    $('pz-moves').parentElement.classList.toggle('low', snap.movesLeft <= 5);
    const multi = this.level.boards.length > 1;
    $('pz-board').textContent = multi ? `Board ${snap.boardIndex + 1} of ${this.level.boards.length}` : this.level.name;
    const wrap = $('pz-goals');
    if (wrap.dataset.board !== String(snap.boardIndex) || wrap.dataset.level !== String(this.level.id)) {
      wrap.innerHTML = '';
      wrap.dataset.board = snap.boardIndex;
      wrap.dataset.level = this.level.id;
      snap.goals.forEach((g, i) => {
        const el = document.createElement('div');
        el.className = 'goal';
        el.dataset.kind = this.goalKind(g);
        el.innerHTML = `<img src="${goalIconURL(g)}" alt=""><span></span>`;
        wrap.appendChild(el);
      });
    }
    [...wrap.children].forEach((el, i) => {
      const g = snap.goals[i];
      const left = Math.max(g.n - g.have, 0);
      el.querySelector('span').textContent = left > 0 ? left : '✓';
      el.classList.toggle('done', left === 0);
    });
  }

  goalKind(g) { return g.type === 'collect' ? `res:${RES.indexOf(g.res)}` : g.type; }

  goalAnchor(kind) {
    const el = $('pz-goals').querySelector(`[data-kind="${kind}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 - 4 };
  }

  pingGoal(kind) {
    const el = $('pz-goals').querySelector(`[data-kind="${kind}"]`);
    if (!el) return;
    el.classList.remove('ping'); void el.offsetWidth; el.classList.add('ping');
    Sfx.play('goal', { vol: 0.25, minGap: 60, rate: 1 + Math.random() * 0.2 });
  }

  // ---------------------------------------------------------------- input
  async swap(a, b) {
    if (this.busy || this.ended) return;
    const r = this.engine.trySwap(a[0], a[1], b[0], b[1]);
    if (!r.steps.length) return;
    await this.run(r.steps, r.ok);
  }

  async tap(x, y) {
    if (this.busy || this.ended) return;
    const t = this.engine.cell(x, y)?.tile;
    if (!t?.special) return;
    const r = this.engine.tapSpecial(x, y);
    if (r.ok) await this.run(r.steps, true);
  }

  async run(steps, counted) {
    this.busy = true;
    this.view.inputLocked = true;
    this.clearHint();
    if (counted) this.movesMade++;
    // update moves immediately on a valid move
    if (counted) $('pz-moves').textContent = this.engine.movesLeft;
    await this.view.play(steps);
    const cascade = this.view.combo ?? 0;
    if (cascade >= 4) {
      this.view.bannerText(cascade >= 7 ? 'Unstoppable!' : cascade >= 5 ? 'Amazing!' : 'Great!', { size: 42, dur: 1000 });
      haptic([15, 30, 15]);
    }
    this.renderHud(this.engine.snapshot());
    this.busy = false;
    this.view.inputLocked = false;
    if (this.engine.won) return this.win();
    if (this.engine.lost) return this.lose();
    this.resetHint();
  }

  // ---------------------------------------------------------------- hints
  resetHint() {
    this.clearHint();
    this.hintT = setTimeout(() => {
      if (this.busy || this.ended) return;
      const moves = this.engine.findMoves().filter((m) => m.length === 2);
      if (!moves.length) return;
      this.view.highlight = moves[Math.floor(Math.random() * moves.length)];
    }, 6000);
  }

  clearHint() {
    clearTimeout(this.hintT);
    this.view.highlight = null;
  }

  // ---------------------------------------------------------------- endings
  async win() {
    this.ended = true;
    this.view.inputLocked = true;
    const frac = this.engine.movesLeft / this.level.moves;
    const stars = frac >= 0.3 ? 3 : frac >= 0.12 ? 2 : 1;
    this.view.bannerText('Supplies secured!', { size: 38, dur: 1600, color: '#7dffb0' });
    this.view.confetti(120);
    Sfx.play('win');
    haptic([30, 50, 30, 50, 60]);
    await this.view.wait(1300);
    if (this.engine.movesLeft > 0) {
      this.view.bannerText('Bonus round!', { size: 40, dur: 1000 });
      await this.view.wait(500);
      const steps = this.engine.bonusRound();
      $('pz-moves').textContent = 0;
      await this.view.play(steps);
    }
    const loot = Object.fromEntries(Object.entries(this.engine.loot).filter(([, v]) => v > 0));
    Progress.completeLevel(this.level.id, stars);
    Progress.addRes(loot);
    await this.view.wait(300);
    const lootHtml = Object.entries(loot).map(([r, v]) =>
      `<div class="loot"><img src="${iconURL(r)}" alt=""><b>+${v}</b><small>${RES_STYLE[r].name}</small></div>`).join('');
    Modal.show({
      title: 'Level complete!',
      html: `<div class="stars">${[1, 2, 3].map((i) => `<span class="star ${i <= stars ? 'on' : ''}" style="animation-delay:${i * 0.15}s">★</span>`).join('')}</div>
             <p class="muted">Supplies brought back to camp</p>
             <div class="loot-row">${lootHtml || '<p class="muted">Nothing this time</p>'}</div>`,
      buttons: [{ label: 'Continue', primary: true, onClick: () => this.exit({ won: true, stars, loot }) }],
    });
  }

  lose() {
    this.ended = true;
    this.view.inputLocked = true;
    Progress.loseLife();
    Sfx.play('lose');
    haptic([60, 40, 60]);
    const left = this.engine.goals.filter((g) => g.have < g.n).map((g) =>
      `<div class="loot"><img src="${goalIconURL(g)}" alt=""><b>${g.n - g.have}</b><small>left</small></div>`).join('');
    const lives = Progress.lives();
    Modal.show({
      title: 'Out of moves',
      html: `<p class="muted">${this.engine.goals.every((g) => g.have >= g.n * 0.75) ? 'So close! ' : ''}Still needed:</p><div class="loot-row">${left}</div>
             <p class="muted">You lost a life. Lives left: <b>${lives}</b></p>`,
      buttons: [
        { label: 'Back to map', onClick: () => this.exit({ won: false }) },
        { label: 'Try again', primary: true, disabled: lives <= 0, onClick: () => { Modal.hide(); this.open(this.level); } },
      ],
    });
  }

  askQuit() {
    if (this.ended) return;
    if (this.movesMade === 0) { this.exit({ won: false }); return; }
    Modal.show({
      title: 'Leave this level?',
      html: '<p class="muted">You will lose a life.</p>',
      buttons: [
        { label: 'Keep playing', primary: true, onClick: () => Modal.hide() },
        { label: 'Leave', danger: true, onClick: () => { Progress.loseLife(); this.exit({ won: false }); } },
      ],
    });
  }

  exit(result) {
    Modal.hide();
    this.close();
    this.onExit({ levelId: this.level.id, ...result });
  }
}
