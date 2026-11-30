// Mission map: a winding trail of levels through the woods, level 1 at the bottom.
import { Progress, MAX_LIVES, fmtTime } from './progress.js';
import { Modal, goalIconURL, goalLabel } from './modal.js';
import { thumbnail } from '../base/thumbs.js';
import { ITEM_BY_ID } from '../base/catalog.js';
import { onTap } from '../core/tap.js';

const $ = (id) => document.getElementById(id);
const STEP = 96;          // vertical px between nodes

export class MapScreen {
  constructor({ batches, onPlay, onBack }) {
    this.batches = batches;           // [{ batch, name, levels }]
    this.levels = batches.flatMap((b) => b.levels);
    this.onPlay = onPlay;
    this.onBack = onBack;
    onTap($('btn-map-back'), () => this.onBack());
    Progress.onChange(() => this.visible && this.renderLives());
    setInterval(() => this.visible && this.renderLives(), 1000);
  }

  open() {
    this.visible = true;
    $('screen-map').classList.remove('hidden');
    this.render();
    this.renderLives();
    // scroll so the current level is in view
    requestAnimationFrame(() => {
      const cur = $('map-path').querySelector('.node.current') ?? $('map-path').querySelector('.node');
      const sc = $('map-scroll');
      if (cur) sc.scrollTop = cur.offsetTop - sc.clientHeight * 0.55;
    });
  }

  close() {
    this.visible = false;
    $('screen-map').classList.add('hidden');
  }

  renderLives() {
    const n = Progress.lives();
    const ms = Progress.msToNextLife();
    $('map-lives').innerHTML = `<span class="heart">♥</span><b>${n}</b>${n < MAX_LIVES ? `<small>${fmtTime(ms)}</small>` : '<small>Full</small>'}`;
  }

  render() {
    const path = $('map-path');
    path.innerHTML = '';
    const n = this.levels.length;
    const width = Math.min(window.innerWidth, 520);
    const height = n * STEP + 260;
    path.style.height = `${height}px`;
    const unlocked = Progress.unlocked();
    const pts = [];

    // Decorative trees along the trail
    const treeImgs = ['pine', 'tree', 'tree_autumn', 'pine', 'oak'].map((id) => thumbnail(ITEM_BY_ID[id]));
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n * 2.2; i++) {
      const img = document.createElement('img');
      img.className = 'map-tree';
      img.src = treeImgs[Math.floor(rand() * treeImgs.length)];
      const side = rand() < 0.5;
      const x = side ? rand() * 0.18 : 0.82 + rand() * 0.16;
      img.style.left = `${x * 100}%`;
      img.style.top = `${rand() * (height - 80)}px`;
      img.style.width = `${54 + rand() * 30}px`;
      path.appendChild(img);
    }

    this.levels.forEach((lv, i) => {
      const y = height - 150 - i * STEP;
      const x = width / 2 + Math.sin(i * 0.9) * width * 0.24;
      pts.push([x, y]);
      const node = document.createElement('button');
      const done = Progress.stars(lv.id) > 0;
      const state = lv.id < unlocked || done ? 'done' : lv.id === unlocked ? 'current' : 'locked';
      node.className = `node ${state}` + (lv.boards.length > 1 ? ' multi' : '') + (lv.id % 10 === 0 ? ' boss' : '');
      node.style.left = `${x}px`;
      node.style.top = `${y}px`;
      const st = Progress.stars(lv.id);
      node.innerHTML = state === 'locked'
        ? `<span class="num">${lv.id}</span>`
        : `<span class="num">${lv.id}</span>${state === 'done' ? `<span class="nstars">${'★'.repeat(st)}${'☆'.repeat(3 - st)}</span>` : ''}`;
      onTap(node, () => { if (state !== 'locked') this.showLevel(lv); });
      path.appendChild(node);
    });

    // Trail line
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'trail');
    svg.setAttribute('width', width);
    svg.setAttribute('height', height);
    let d = `M ${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      d += ` C ${x0} ${y0 - STEP / 2}, ${x1} ${y1 + STEP / 2}, ${x1} ${y1}`;
    }
    svg.innerHTML = `<path d="${d}" stroke="rgba(0,0,0,.25)" stroke-width="16" fill="none" stroke-linecap="round" transform="translate(0,3)"/>
                     <path d="${d}" stroke="#c9a26b" stroke-width="12" fill="none" stroke-linecap="round" stroke-dasharray="2 16"/>`;
    path.insertBefore(svg, path.firstChild);

    const banner = document.createElement('div');
    banner.className = 'map-banner';
    banner.style.top = `${height - 70}px`;
    banner.textContent = this.batches[0].name;
    path.appendChild(banner);
    const more = document.createElement('div');
    more.className = 'map-banner soon';
    more.style.top = `30px`;
    more.textContent = 'More missions coming soon';
    path.appendChild(more);
  }

  showLevel(lv) {
    const goals = [];
    lv.boards.forEach((b, bi) => {
      // count totals the same way the engine does
      for (const g of b.goals) {
        let n = g.n;
        if (n == null) {
          const flat = b.layout.join(' ').split(/\s+/);
          const count = (re) => flat.reduce((a, t) => a + t.split('+').filter((p) => re.test(p)).reduce((s, p) => s + (g.type === 'goo' ? +p[1] : 1), 0), 0);
          n = g.type === 'crate' ? count(/^c\d$/) : g.type === 'zombie' ? count(/^z\d$/) : g.type === 'goo' ? count(/^g\d$/) : count(/^w$/);
        }
        goals.push({ ...g, n, board: bi });
      }
    });
    const multi = lv.boards.length > 1;
    const goalHtml = goals.map((g) => `<div class="loot"><img src="${goalIconURL(g)}" alt=""><b>${g.n}</b><small>${goalLabel(g)}${multi ? ` · B${g.board + 1}` : ''}</small></div>`).join('');
    const lives = Progress.lives();
    Modal.show({
      dismissable: true,
      title: `Level ${lv.id}`,
      html: `<div class="lv-name">${lv.name}</div>
             ${lv.intro ? `<p class="intro">${lv.intro}</p>` : ''}
             <div class="loot-row">${goalHtml}</div>
             <p class="muted"><b>${lv.moves}</b> moves${multi ? ` · <b>${lv.boards.length}</b> boards` : ''}</p>
             ${lives <= 0 ? `<p class="warn">No lives left. Next life in ${fmtTime(Progress.msToNextLife())}. Work on your camp while you wait!</p>` : ''}`,
      buttons: [
        { label: 'Close', onClick: () => Modal.hide() },
        { label: 'Play', primary: true, disabled: lives <= 0, onClick: () => { Modal.hide(); this.onPlay(lv); } },
      ],
    });
  }
}
