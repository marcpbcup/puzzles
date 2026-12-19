// Sliding numbers: tap a tile next to (or in line with) the empty space to slide it.
// Move counter, undo, tiles in the right place shown in a soft colour (can be turned off).

import { h, showScreen, showDialog, confirmDialog } from '../ui.js';
import { generateSliding, slide, isSolved, tilesInPlace, tileForDirection, solvedBoard } from './sliding-core.js';
import { encodeCode } from '../codes.js';
import { newSeed } from '../rng.js';
import { openShare } from '../share.js';
import * as store from '../storage.js';

const SIZES = {
  3: { name: '3 × 3', desc: 'Easier: the numbers 1 to 8' },
  4: { name: '4 × 4', desc: 'Harder: the numbers 1 to 15' },
};

// ---------------------------------------------------------------- setup

export function slidingSetup() {
  showScreen(h('div', { class: 'narrow' },
    h('p', { class: 'lead' }, 'Slide the tiles until the numbers are in order.'),
    h('div', { class: 'choice-list' },
      Object.entries(SIZES).map(([k, s]) => h('button', {
        class: 'btn btn-choice btn-choice-stack',
        onclick: () => startNew(Number(k)),
      }, h('strong', {}, s.name), h('span', {}, s.desc))),
    ),
    h('button', { class: 'btn btn-quiet', onclick: howToPlay }, 'How to play'),
  ), { title: 'Sliding Numbers' });
}

function startNew(size) {
  const puzzle = { game: 'sliding', seed: newSeed(), size };
  playSliding(puzzle, encodeCode(puzzle));
}

function howToPlay() {
  showDialog({
    title: 'How to play Sliding Numbers',
    body: h('div', {},
      h('p', {}, 'Put the numbers in order, 1, 2, 3… reading across each row like a book. The empty space ends up in the bottom-right corner.'),
      h('p', {}, 'Tap a tile next to the empty space to slide it in. Tapping a tile further along the same row or column slides the whole line.'),
      h('p', {}, 'Tiles in their right place turn green. “Undo” takes back your last move.'),
      h('p', {}, 'Tip: put the top row in order first, then the next row, and finish the last two rows together.'),
    ),
    buttons: [{ label: 'Got it', kind: 'btn-primary' }],
  });
}

function showGoal(size) {
  const goal = solvedBoard(size);
  showDialog({
    title: 'This is how it should look',
    body: h('div', { class: 'sl-goal', style: { gridTemplateColumns: `repeat(${size}, 1fr)` } },
      goal.map((t) => h('span', { class: t ? 'sl-goal-tile' : 'sl-goal-gap' }, t ? String(t) : ''))),
    buttons: [{ label: 'Close', kind: 'btn-primary' }],
  });
}

// ---------------------------------------------------------------- play

export async function playSliding(puzzle, code) {
  new SlidingGame(puzzle, code).start();
}

class SlidingGame {
  constructor(puzzle, code) {
    this.puzzle = puzzle;
    this.code = code;
    this.size = puzzle.size;
    this.initial = generateSliding(puzzle).board;
    const saved = store.loadSave(code)?.state;
    const savedBoard = saved?.board && saved.board.split(',').map(Number);
    this.board = savedBoard?.length === this.initial.length ? savedBoard : this.initial.slice();
    this.moves = saved?.moves || 0;
    this.undoStack = [];
    this.highlight = store.getSettings().slidingHighlight !== false;
  }

  get done() { return isSolved(this.board); }
  get title() { return `Sliding Numbers — ${SIZES[this.size].name}`; }

  start() {
    this.save();
    this.buildDom();
    this.render();
    this.updateStatus();
    if (this.done) setTimeout(() => this.win(false), 50);
  }

  buildDom() {
    const n = this.size * this.size;
    // one element per tile number, so a tile glides when its position changes
    this.tileEls = [];
    for (let t = 1; t < n; t++) {
      this.tileEls[t] = h('button', {
        class: 'sl-tile',
        onclick: () => this.tap(this.board.indexOf(t)),
      }, String(t));
    }
    this.boardEl = h('div', { class: 'sl-board', role: 'group', 'aria-label': 'Sliding puzzle' }, this.tileEls.slice(1));
    this.wrap = h('div', { class: 'sl-board-wrap' }, this.boardEl);
    this.statusText = h('p', { class: 'jig-status-text', role: 'status', 'aria-live': 'polite' });
    this.movesEl = h('p', { class: 'sl-moves' });
    this.inPlaceEl = h('p', { class: 'sl-inplace' });

    showScreen(h('div', { class: 'sl' },
      h('div', { class: 'jig-status' }, this.statusText),
      h('div', { class: 'sl-main' },
        this.wrap,
        h('div', { class: 'sl-side' },
          h('div', { class: 'sl-counts' }, this.movesEl, this.inPlaceEl),
          h('div', { class: 'sl-tools' },
            h('button', { class: 'btn sd-tool', onclick: () => this.undo() }, '↶ Undo'),
            h('button', { class: 'btn sd-tool', onclick: () => showGoal(this.size) }, 'How it should look'),
          ),
        ),
      ),
    ), {
      title: this.title,
      className: 'screen-game',
      actions: [
        h('button', { class: 'btn', onclick: () => openShare(this.code, 'this sliding puzzle') }, 'Share'),
        h('button', { class: 'btn', onclick: () => this.options() }, 'Options'),
      ],
      onLeave: () => {
        this.resizeObserver.disconnect();
        document.removeEventListener('keydown', this.onKey);
      },
    });

    this.resizeObserver = new ResizeObserver(() => this.layout());
    this.resizeObserver.observe(this.wrap);
    this.onKey = (e) => this.key(e);
    document.addEventListener('keydown', this.onKey);
  }

  layout() {
    const w = this.wrap.clientWidth, hgt = this.wrap.clientHeight;
    if (!w || !hgt) return;
    // tiles stop growing at 180px (3×3) / 150px (4×4) so the board doesn't look like a billboard
    const cell = Math.min(Math.floor((Math.min(w, hgt) - 16) / this.size), this.size === 3 ? 180 : 150);
    if (cell === this.cellPx || cell < 30) return;
    this.cellPx = cell;
    this.boardEl.style.setProperty('--cell', cell + 'px');
    this.boardEl.style.setProperty('--n', this.size);
    // first sizing: place tiles without the slide animation
    this.boardEl.classList.add('no-anim');
    this.render();
    requestAnimationFrame(() => requestAnimationFrame(() => this.boardEl.classList.remove('no-anim')));
  }

  // ---------- drawing ----------

  render() {
    const blank = this.board.indexOf(0);
    const br = Math.floor(blank / this.size), bc = blank % this.size;
    this.board.forEach((t, i) => {
      if (!t) return;
      const el = this.tileEls[t];
      const r = Math.floor(i / this.size), c = i % this.size;
      el.style.transform = `translate(calc(${c} * var(--cell)), calc(${r} * var(--cell)))`;
      el.classList.toggle('home', this.highlight && t === i + 1);
      // tiles that would move if tapped get a slightly stronger look
      el.classList.toggle('movable', !this.done && (r === br) !== (c === bc));
      el.setAttribute('aria-label', `${t}${t === i + 1 ? ', in the right place' : ''}`);
    });
    this.boardEl.classList.toggle('solved', this.done);
    this.movesEl.textContent = `Moves: ${this.moves}`;
    const total = this.board.length - 1;
    this.inPlaceEl.textContent = `${tilesInPlace(this.board)} of ${total} in place`;
  }

  updateStatus(msg) {
    if (msg) { this.statusText.textContent = msg; return; }
    if (this.done) this.statusText.textContent = 'All in order — well done!';
    else if (this.moves === 0) this.statusText.textContent = 'Tap a tile next to the empty space to slide it.';
    else this.statusText.textContent = 'Keep going! Put the numbers in order, reading across.';
  }

  // ---------- actions ----------

  tap(index) {
    if (this.done) return;
    const res = slide(this.board, this.size, index);
    if (!res) {
      this.updateStatus('That tile can’t move. Tap a tile in the same row or column as the empty space.');
      this.flashBlank();
      return;
    }
    this.undoStack.push({ board: this.board, moves: this.moves });
    if (this.undoStack.length > 500) this.undoStack.shift();
    this.board = res.board;
    this.moves += res.moved;
    this.afterChange();
  }

  flashBlank() {
    const blank = this.board.indexOf(0);
    const r = Math.floor(blank / this.size), c = blank % this.size;
    const mark = h('div', { class: 'sl-gap-flash', style: { transform: `translate(calc(${c} * var(--cell)), calc(${r} * var(--cell)))` } });
    this.boardEl.append(mark);
    setTimeout(() => mark.remove(), 1300);
  }

  undo() {
    const prev = this.undoStack.pop();
    if (!prev) { this.updateStatus('Nothing to undo.'); return; }
    this.board = prev.board;
    this.moves = prev.moves;
    this.afterChange();
    this.updateStatus('Took back the last move.');
  }

  afterChange() {
    this.save();
    this.render();
    this.updateStatus();
    if (this.done) setTimeout(() => this.win(true), 450);
  }

  key(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.overlay')) return;
    const dirs = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const d = dirs[e.key];
    if (!d) return;
    e.preventDefault();
    const i = tileForDirection(this.board, this.size, d[0], d[1]);
    if (i >= 0) this.tap(i);
  }

  // ---------- saving & menus ----------

  save() {
    store.writeSave(this.code, {
      game: 'sliding',
      title: this.title,
      progress: this.moves ? `${this.moves} moves, ${tilesInPlace(this.board)} tiles in place` : 'Not started yet',
      done: this.done,
      state: { board: this.board.join(','), moves: this.moves },
    });
  }

  options() {
    showDialog({
      title: 'Options',
      className: 'dialog-menu',
      buttons: [
        { label: this.highlight ? 'Stop colouring tiles in the right place' : 'Colour tiles in the right place', onclick: () => {
          this.highlight = !this.highlight;
          store.setSetting('slidingHighlight', this.highlight);
          this.render();
        } },
        { label: 'How to play', onclick: howToPlay },
        { label: 'New puzzle, same size', onclick: () => startNew(this.size) },
        { label: 'Choose another size', onclick: slidingSetup },
        { label: 'Start this puzzle again', onclick: async () => {
          if (await confirmDialog('Start again?', 'The tiles go back to how they started, and moves go back to 0.', 'Start again')) {
            this.board = this.initial.slice();
            this.moves = 0;
            this.undoStack = [];
            this.afterChange();
          }
        } },
        { label: 'Close', kind: 'btn-primary' },
      ],
    });
  }

  win(fresh) {
    this.render();
    this.updateStatus();
    showDialog({
      title: fresh ? 'You solved it! 🎉' : 'This puzzle is solved',
      className: 'dialog-win',
      body: h('p', {}, `All in order, in ${this.moves} move${this.moves === 1 ? '' : 's'}.`),
      buttons: [
        { label: 'Look at the puzzle' },
        { label: 'New puzzle, same size', onclick: () => startNew(this.size) },
        { label: 'Home', kind: 'btn-primary', onclick: () => window.goHome() },
      ],
    });
  }
}
