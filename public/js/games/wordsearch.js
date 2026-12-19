// Word search: choose words / size / difficulty, then find the words.
// Tap the first letter, then the last letter (or slide a finger across the word).

import { h, showScreen, showDialog, confirmDialog } from '../ui.js';
import { generateWordSearch, pickWords, lineCells, matchSelection, WORDSEARCH_SIZES, WORD_COUNTS } from './wordsearch-core.js';
import { loadWords, allTags, wordsWithTag } from '../wordbank.js';
import { openWordBank } from '../wordbank-screen.js';
import { encodeCode } from '../codes.js';
import { makeRng, newSeed } from '../rng.js';
import { openShare } from '../share.js';
import * as store from '../storage.js';

const SIZE_NAMES = { 8: 'Small', 10: 'Medium', 12: 'Large' };
const LEVELS = {
  easy: { name: 'Easy', desc: 'Words go across and down', diagonal: false, backwards: false },
  medium: { name: 'Medium', desc: 'Also corner to corner', diagonal: true, backwards: false },
  hard: { name: 'Hard', desc: 'Also backwards', diagonal: true, backwards: true },
};
const COLORS = ['#f59f00', '#37b24d', '#1c7ed6', '#e64980', '#7048e8', '#0ca678', '#f76707', '#ae3ec9', '#74b816', '#1098ad'];

function levelOf(p) {
  if (p.diagonal && p.backwards) return 'hard';
  if (p.diagonal) return 'medium';
  return p.backwards ? 'hard' : 'easy';
}

// ---------------------------------------------------------------- setup

export async function wordsearchSetup() {
  const words = await loadWords();
  const tags = allTags(words);
  const s = store.getSettings();
  let tag = tags.some((t) => t === s.wsTag) ? s.wsTag : '';
  let size = WORDSEARCH_SIZES.includes(s.wsSize) ? s.wsSize : 10;
  let level = LEVELS[s.wsLevel] ? s.wsLevel : 'easy';

  const render = () => {
    const choice = (on, label, sub, onclick) => h('button', {
      class: 'btn btn-toggle btn-option' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick,
    }, h('span', {}, label), sub && h('span', { class: 'option-sub' }, sub));

    showScreen(h('div', { class: 'narrow setup' },
      h('h2', {}, 'Which words?'),
      h('div', { class: 'toggle-row' },
        choice(tag === '', 'All words', `${words.length}`, () => { tag = ''; render(); }),
        tags.map((t) => choice(tag === t, t, `${wordsWithTag(words, t).length}`, () => { tag = t; render(); })),
      ),
      h('h2', {}, 'Size'),
      h('div', { class: 'toggle-row' },
        WORDSEARCH_SIZES.map((n) => choice(size === n, SIZE_NAMES[n], `${n}×${n}, ${WORD_COUNTS[n]} words`, () => { size = n; render(); }))),
      h('h2', {}, 'Difficulty'),
      h('div', { class: 'toggle-row' },
        Object.entries(LEVELS).map(([k, l]) => choice(level === k, l.name, l.desc, () => { level = k; render(); }))),
      h('button', {
        class: 'btn btn-primary btn-wide',
        onclick: () => {
          store.setSetting('wsTag', tag);
          store.setSetting('wsSize', size);
          store.setSetting('wsLevel', level);
          startNew({ tag, size, level });
        },
      }, 'Start puzzle'),
      h('button', { class: 'btn btn-quiet', onclick: () => openWordBank(wordsearchSetup) }, 'Add or change words'),
    ), { title: 'Word Search' });
  };
  render();
}

async function startNew({ tag, size, level }) {
  const words = await loadWords();
  const pool = wordsWithTag(words, tag).map((w) => w.word);
  const chosen = pickWords(makeRng(newSeed()), pool, size);
  if (chosen.length < 3) {
    showDialog({
      title: 'Not enough words',
      body: h('p', {}, `There aren't enough words${tag ? ` in “${tag}”` : ''} that fit a ${size}×${size} grid. Try “All words”, a bigger size, or add some words.`),
      buttons: [
        { label: 'Add words', onclick: () => openWordBank(wordsearchSetup) },
        { label: 'OK', kind: 'btn-primary' },
      ],
    });
    return;
  }
  const lv = LEVELS[level];
  const puzzle = { game: 'wordsearch', seed: newSeed(), size, diagonal: lv.diagonal, backwards: lv.backwards, words: chosen };
  playWordSearch(puzzle, encodeCode(puzzle), { tag });
}

// ---------------------------------------------------------------- play

export async function playWordSearch(puzzle, code, meta = {}) {
  new WordSearchGame(puzzle, code, meta).start();
}

class WordSearchGame {
  constructor(puzzle, code, meta) {
    this.puzzle = puzzle;
    this.code = code;
    this.gen = generateWordSearch(puzzle);
    this.n = this.gen.size;
    const saved = store.loadSave(code);
    this.title = saved?.title || `Word Search${meta.tag ? ' — ' + meta.tag : ''}`;
    this.tag = meta.tag ?? saved?.state?.tag ?? '';
    // found: [{ i, a: [r, c], b: [r, c] }]
    this.found = (saved?.state?.found || []).filter((f) => f.i < this.gen.placements.length);
    this.pending = null; // first tapped cell
    this.hintIndex = null;
    this.hintCursor = 0;
  }

  get foundSet() { return new Set(this.found.map((f) => f.i)); }
  get done() { return this.found.length === this.gen.placements.length; }

  start() {
    this.save();
    this.buildDom();
    // Draw the word list first: its height decides how much room the grid gets.
    this.render();
    this.updateStatus();
    requestAnimationFrame(() => {
      this.layout();
      if (this.done) this.win(false);
    });
  }

  buildDom() {
    const n = this.n;
    this.cells = [];
    this.gridEl = h('div', { class: 'ws-grid', role: 'grid', 'aria-label': 'Letter grid' });
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const cell = h('div', { class: 'ws-cell', role: 'gridcell' }, this.gen.grid[r][c]);
        this.cells.push(cell);
        this.gridEl.append(cell);
      }
    }
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'ws-lines');
    this.svg.setAttribute('viewBox', `0 0 ${n} ${n}`);
    this.svg.setAttribute('aria-hidden', 'true');
    this.board = h('div', { class: 'ws-board' }, this.svg, this.gridEl);
    this.boardWrap = h('div', { class: 'ws-board-wrap' }, this.board);
    this.statusText = h('p', { class: 'jig-status-text', role: 'status', 'aria-live': 'polite' });
    this.hintBtn = h('button', { class: 'btn btn-small', onclick: () => this.hint() }, 'Hint');
    this.countEl = h('p', { class: 'ws-count' });
    this.listEl = h('ul', { class: 'ws-words' });

    showScreen(h('div', { class: 'ws' },
      h('div', { class: 'jig-status' }, this.statusText, this.hintBtn),
      h('div', { class: 'ws-main' },
        this.boardWrap,
        h('div', { class: 'ws-panel' }, this.countEl, this.listEl),
      ),
    ), {
      title: this.title,
      className: 'screen-game',
      actions: [
        h('button', { class: 'btn', onclick: () => this.share() }, 'Share'),
        h('button', { class: 'btn', onclick: () => this.options() }, 'Options'),
      ],
      onLeave: () => this.resizeObserver?.disconnect(),
    });

    // Re-fit the grid whenever its space changes (rotation, longer messages, text size).
    this.resizeObserver = new ResizeObserver(() => this.layout());
    this.resizeObserver.observe(this.boardWrap);
    this.setupInput();
  }

  layout() {
    const w = this.boardWrap.clientWidth, hgt = this.boardWrap.clientHeight;
    if (!w || !hgt) return;
    const cell = Math.max(20, Math.floor(Math.min(w, hgt) / this.n));
    if (cell === this.cellPx) return;
    this.cellPx = cell;
    const side = cell * this.n;
    this.board.style.width = this.board.style.height = side + 'px';
    this.gridEl.style.gridTemplateColumns = `repeat(${this.n}, ${cell}px)`;
    this.gridEl.style.gridAutoRows = cell + 'px';
    this.gridEl.style.fontSize = Math.round(cell * 0.62) + 'px';
  }

  // ---------- drawing ----------

  render() {
    const n = this.n;
    const ns = 'http://www.w3.org/2000/svg';
    const line = (a, b, color, extra = {}) => {
      const l = document.createElementNS(ns, 'line');
      l.setAttribute('x1', a[1] + 0.5); l.setAttribute('y1', a[0] + 0.5);
      l.setAttribute('x2', b[1] + 0.5); l.setAttribute('y2', b[0] + 0.5);
      l.style.stroke = color; // style (not attribute) so CSS variables work
      l.setAttribute('stroke-width', '0.78');
      l.setAttribute('stroke-linecap', 'round');
      for (const [k, v] of Object.entries(extra)) l.setAttribute(k, v);
      return l;
    };
    this.svg.replaceChildren(...this.found.map((f) => line(f.a, f.b, COLORS[f.i % COLORS.length], { opacity: '0.45' })));
    if (this.preview) this.svg.append(line(this.preview.a, this.preview.b, 'var(--selected)', { opacity: '0.35' }));

    for (let k = 0; k < n * n; k++) this.cells[k].classList.remove('start', 'hint');
    if (this.pending) this.cells[this.pending[0] * n + this.pending[1]].classList.add('start');
    if (this.hintIndex != null) {
      const p = this.gen.placements[this.hintIndex];
      this.cells[p.row * n + p.col].classList.add('hint');
    }

    const found = this.foundSet;
    const order = this.gen.placements.map((p, i) => ({ p, i })).sort((a, b) => a.p.word.localeCompare(b.p.word));
    this.listEl.replaceChildren(...order.map(({ p, i }) => h('li', {
      class: (found.has(i) ? 'found' : '') + (this.hintIndex === i ? ' hinted' : ''),
    }, found.has(i) && h('span', { class: 'visually-hidden' }, 'Found: '), p.word)));
    this.countEl.textContent = `Found ${found.size} of ${this.gen.placements.length}`;
  }

  updateStatus(msg) {
    if (msg) { this.statusText.textContent = msg; return; }
    if (this.done) this.statusText.textContent = 'You found them all — well done!';
    else if (this.pending) this.statusText.textContent = 'Now tap the last letter of the word.';
    else if (!this.found.length) this.statusText.textContent = 'Tap the first letter of a word, then its last letter. Or slide your finger along it.';
    else this.statusText.textContent = 'Tap the first letter of another word.';
    this.hintBtn.hidden = this.done;
  }

  // ---------- input ----------

  cellAt(x, y) {
    const r = this.gridEl.getBoundingClientRect();
    const c = Math.floor((x - r.left) / this.cellPx), row = Math.floor((y - r.top) / this.cellPx);
    if (c < 0 || row < 0 || c >= this.n || row >= this.n) return null;
    return [row, c];
  }

  setupInput() {
    let down = null;
    const same = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
    this.gridEl.addEventListener('pointerdown', (e) => {
      if (this.done || e.button > 0) return;
      const cell = this.cellAt(e.clientX, e.clientY);
      if (!cell) return;
      e.preventDefault();
      this.gridEl.setPointerCapture?.(e.pointerId);
      down = { cell, last: cell, dragging: false };
    });
    this.gridEl.addEventListener('pointermove', (e) => {
      if (!down) return;
      const cell = this.cellAt(e.clientX, e.clientY);
      if (!cell || same(cell, down.last)) return;
      down.last = cell;
      if (!same(cell, down.cell)) down.dragging = true;
      if (down.dragging) {
        this.preview = lineCells(down.cell[0], down.cell[1], cell[0], cell[1]) ? { a: down.cell, b: cell } : null;
        this.render();
      }
    });
    const finish = (e, cancelled) => {
      if (!down) return;
      const d = down;
      down = null;
      this.preview = null;
      if (cancelled) { this.render(); return; }
      const end = this.cellAt(e.clientX, e.clientY) || d.last;
      if (d.dragging && !same(end, d.cell)) {
        this.pending = null;
        this.trySelect(d.cell, end);
      } else if (!this.pending) {
        this.pending = d.cell;
        this.render();
        this.updateStatus();
      } else if (same(this.pending, d.cell)) {
        this.pending = null; // tapping the first letter again cancels
        this.render();
        this.updateStatus();
      } else {
        const start = this.pending;
        this.pending = null;
        this.trySelect(start, d.cell);
      }
    };
    this.gridEl.addEventListener('pointerup', (e) => finish(e, false));
    this.gridEl.addEventListener('pointercancel', (e) => finish(e, true));
  }

  trySelect(a, b) {
    const cells = lineCells(a[0], a[1], b[0], b[1]);
    if (!cells) {
      this.render();
      this.updateStatus('Words go in a straight line — across, down or corner to corner. Try again.');
      return;
    }
    const i = matchSelection(this.gen, cells, this.foundSet);
    if (i < 0) {
      this.render();
      this.updateStatus('That isn’t one of the words. Try again.');
      return;
    }
    this.found.push({ i, a, b });
    if (this.hintIndex === i) this.hintIndex = null;
    this.save();
    this.render();
    if (navigator.vibrate) navigator.vibrate(15);
    if (this.done) {
      this.updateStatus();
      setTimeout(() => this.win(true), 400);
    } else {
      this.updateStatus(`You found ${this.gen.placements[i].word}!`);
    }
  }

  hint() {
    const found = this.foundSet;
    const order = this.gen.placements.map((p, i) => ({ p, i })).sort((x, y) => x.p.word.localeCompare(y.p.word))
      .filter(({ i }) => !found.has(i));
    if (!order.length) return;
    const pick = order[this.hintCursor++ % order.length];
    this.hintIndex = pick.i;
    this.render();
    this.updateStatus(`Look for ${pick.p.word} — it starts at the circled letter.`);
  }

  // ---------- saving & menus ----------

  save() {
    store.writeSave(this.code, {
      game: 'wordsearch',
      title: this.title,
      progress: `${this.found.length} of ${this.gen.placements.length} words`,
      done: this.done,
      state: { found: this.found, tag: this.tag },
    });
  }

  share() {
    openShare(this.code, 'this word search');
  }

  options() {
    showDialog({
      title: 'Options',
      className: 'dialog-menu',
      buttons: [
        { label: 'New puzzle, same settings', onclick: () => startNew({ tag: this.tag, size: this.n, level: levelOf(this.puzzle) }) },
        { label: 'Change words, size or difficulty', onclick: wordsearchSetup },
        { label: 'Start this puzzle again', onclick: async () => {
          if (await confirmDialog('Start again?', 'All the found words will be cleared.', 'Start again')) {
            this.found = [];
            this.pending = null;
            this.hintIndex = null;
            this.save();
            this.render();
            this.updateStatus();
          }
        } },
        { label: 'Close', kind: 'btn-primary' },
      ],
    });
  }

  win(fresh) {
    showDialog({
      title: fresh ? 'You found all the words! 🎉' : 'This puzzle is finished',
      className: 'dialog-win',
      body: h('p', {}, `All ${this.gen.placements.length} words found.`),
      buttons: [
        { label: 'Look at the puzzle' },
        { label: 'New puzzle, same settings', onclick: () => startNew({ tag: this.tag, size: this.n, level: levelOf(this.puzzle) }) },
        { label: 'Home', kind: 'btn-primary', onclick: () => window.goHome() },
      ],
    });
  }
}
