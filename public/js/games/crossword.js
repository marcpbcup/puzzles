// Crossword: built from the word list, using each word's clue.
// Tap a square (tap again to switch between across and down), then type with the
// big letter keys on screen. A real keyboard works too.

import { h, showScreen, showDialog, confirmDialog, closeDialog } from '../ui.js';
import { generateCrossword, chooseEntries, entryCells, enumeration, CROSSWORD_SIZES } from './crossword-core.js';
import { loadWords, allTags, wordsWithTag } from '../wordbank.js';
import { openWordBank } from '../wordbank-screen.js';
import { encodeCode } from '../codes.js';
import { makeRng, newSeed } from '../rng.js';
import { openShare } from '../share.js';
import * as store from '../storage.js';

const SIZE_INFO = {
  small: { name: 'Small', desc: '5 words' },
  medium: { name: 'Medium', desc: '8 words' },
  large: { name: 'Large', desc: 'up to 12 words' },
};
const KEY_ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];

const withClue = (words) => words.filter((w) => w.clue && w.clue.trim());

// ---------------------------------------------------------------- setup

export async function crosswordSetup() {
  const words = await loadWords();
  const tags = allTags(words);
  const s = store.getSettings();
  let tag = tags.includes(s.cwTag) ? s.cwTag : '';
  let size = SIZE_INFO[s.cwSize] ? s.cwSize : 'medium';

  const render = () => {
    const choice = (on, label, sub, onclick) => h('button', {
      class: 'btn btn-toggle btn-option' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick,
    }, h('span', {}, label), sub && h('span', { class: 'option-sub' }, sub));
    const count = (t) => withClue(wordsWithTag(words, t)).length;

    showScreen(h('div', { class: 'narrow setup' },
      h('p', { class: 'lead' }, 'A crossword made from your word list, using each word’s clue.'),
      h('h2', {}, 'Which words?'),
      h('div', { class: 'toggle-row' },
        choice(tag === '', 'All words', `${count('')} with clues`, () => { tag = ''; render(); }),
        tags.map((t) => choice(tag === t, t, `${count(t)} with clues`, () => { tag = t; render(); })),
      ),
      h('h2', {}, 'Size'),
      h('div', { class: 'toggle-row' },
        Object.entries(SIZE_INFO).map(([k, v]) => choice(size === k, v.name, v.desc, () => { size = k; render(); }))),
      h('button', {
        class: 'btn btn-primary btn-wide',
        onclick: () => {
          store.setSetting('cwTag', tag);
          store.setSetting('cwSize', size);
          startNew({ tag, size });
        },
      }, 'Start crossword'),
      h('p', { class: 'note' }, 'Only words that have a clue are used. Add clues in the word list.'),
      h('button', { class: 'btn btn-quiet', onclick: () => openWordBank(crosswordSetup) }, 'Add or change words'),
    ), { title: 'Crossword' });
  };
  render();
}

async function startNew({ tag, size }) {
  const words = await loadWords();
  const pool = withClue(wordsWithTag(words, tag)).map((w) => ({ word: w.text, clue: w.clue }));
  const seed = newSeed();
  const entries = pool.length >= 3 ? chooseEntries(seed, pool, CROSSWORD_SIZES[size], makeRng(newSeed())) : [];
  if (entries.length < 3) {
    showDialog({
      title: 'Not enough words',
      body: h('p', {}, `A crossword needs at least 3 words with clues that cross each other${tag ? ` in “${tag}”` : ''}. Try “All words”, or add more words with clues.`),
      buttons: [
        { label: 'Add words', onclick: () => openWordBank(crosswordSetup) },
        { label: 'OK', kind: 'btn-primary' },
      ],
    });
    return;
  }
  const puzzle = { game: 'crossword', seed, entries };
  playCrossword(puzzle, encodeCode(puzzle), { tag });
}

function howToPlay() {
  showDialog({
    title: 'How to play the crossword',
    body: h('div', {},
      h('p', {}, 'Tap a square to choose a word. Its clue shows above the grid.'),
      h('p', {}, 'Tap the letter keys to fill it in. Each letter moves you to the next square.'),
      h('p', {}, 'Tap the same square again to switch between Across and Down. “Next clue” and “Back” step through the clues.'),
      h('p', {}, '“Hint” fills in one letter for you.'),
    ),
    buttons: [{ label: 'Got it', kind: 'btn-primary' }],
  });
}

// ---------------------------------------------------------------- play

export async function playCrossword(puzzle, code, meta = {}) {
  new CrosswordGame(puzzle, code, meta).start();
}

class CrosswordGame {
  constructor(puzzle, code, meta) {
    this.puzzle = puzzle;
    this.code = code;
    this.gen = generateCrossword(puzzle);
    this.W = this.gen.width;
    this.H = this.gen.height;
    this.solution = this.gen.grid.join(''); // '#' = black square
    const saved = store.loadSave(code);
    this.tag = meta.tag ?? saved?.state?.tag ?? '';
    this.title = saved?.title || `Crossword${this.tag ? ' — ' + this.tag : ''}`;
    const savedLetters = saved?.state?.letters;
    this.letters = savedLetters?.length === this.solution.length
      ? [...savedLetters].map((ch) => (ch === '.' ? '' : ch))
      : [...this.solution].map(() => '');
    this.hinted = new Set(saved?.state?.hinted || []);
    this.showMistakes = store.getSettings().cwMistakes !== false;
    // entries through each square
    this.cellEntries = Array.from({ length: this.solution.length }, () => ({}));
    this.gen.entries.forEach((e, ei) => {
      for (const [r, c] of entryCells(e)) this.cellEntries[r * this.W + c][e.dir] = ei;
    });
    this.current = 0;   // selected entry index
    this.pos = this.startOf(0);
  }

  idx(r, c) { return r * this.W + c; }
  isBlock(i) { return this.solution[i] === '#'; }
  cellsOf(ei) { return entryCells(this.gen.entries[ei]).map(([r, c]) => this.idx(r, c)); }
  startOf(ei) { return this.cellsOf(ei)[0]; }
  entryDone(ei) { return this.cellsOf(ei).every((i) => this.letters[i] === this.solution[i]); }
  get doneCount() { return this.gen.entries.filter((_, ei) => this.entryDone(ei)).length; }
  get done() { return [...this.solution].every((ch, i) => ch === '#' || this.letters[i] === ch); }
  isWrong(i) { return this.showMistakes && this.letters[i] && this.letters[i] !== this.solution[i]; }

  start() {
    this.save();
    this.buildDom();
    this.render();
    if (this.done) setTimeout(() => this.win(false), 50);
  }

  buildDom() {
    // number labels
    const numbers = new Map();
    for (const e of this.gen.entries) numbers.set(this.idx(e.row, e.col), e.number);

    this.cells = [];
    for (let i = 0; i < this.solution.length; i++) {
      if (this.isBlock(i)) { this.cells.push(h('div', { class: 'cw-cell block', 'aria-hidden': 'true' })); continue; }
      const letter = h('span', { class: 'cw-letter' });
      const cell = h('div', { class: 'cw-cell', role: 'gridcell', onclick: () => this.tapCell(i) },
        numbers.has(i) && h('span', { class: 'cw-num' }, String(numbers.get(i))), letter);
      cell._letter = letter;
      this.cells.push(cell);
    }
    this.gridEl = h('div', { class: 'cw-grid', role: 'grid', 'aria-label': 'Crossword grid' }, this.cells);
    this.gridEl.style.gridTemplateColumns = `repeat(${this.W}, var(--cell))`;
    this.wrap = h('div', { class: 'cw-board-wrap' }, this.gridEl);

    this.clueText = h('p', { class: 'cw-clue-text', 'aria-live': 'polite' });
    const clueBar = h('div', { class: 'cw-cluebar' }, this.clueText);

    // clue list (side panel on a wide screen, or the "All clues" dialog)
    this.clueItems = [];
    this.cluePanel = h('div', { class: 'cw-panel' }, this.clueListNodes());

    const keys = KEY_ROWS.map((row, ri) => h('div', { class: 'cw-krow' },
      [...row].map((ch) => h('button', { class: 'btn cw-key', onclick: () => this.type(ch) }, ch)),
      ri === 2 && h('button', { class: 'btn cw-key cw-key-wide', onclick: () => this.erase() }, 'Erase'),
    ));
    const tools = h('div', { class: 'cw-tools' },
      h('button', { class: 'btn sd-tool', onclick: () => this.step(-1) }, '◀ Back'),
      h('button', { class: 'btn sd-tool cw-all', onclick: () => this.allClues() }, 'All clues'),
      h('button', { class: 'btn sd-tool', onclick: () => this.hint() }, 'Hint'),
      h('button', { class: 'btn sd-tool', onclick: () => this.step(1) }, 'Next ▶'),
    );

    showScreen(h('div', { class: 'cw' },
      clueBar,
      h('div', { class: 'cw-main' },
        this.wrap,
        h('div', { class: 'cw-side' }, this.cluePanel, h('div', { class: 'cw-keyboard' }, tools, keys)),
      ),
    ), {
      title: this.title,
      className: 'screen-game',
      actions: [
        h('button', { class: 'btn', onclick: () => openShare(this.code, 'this crossword', 'The code carries the words and clues, so it’s long. Sending the link is easiest.') }, 'Share'),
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

  clueListNodes(onPick) {
    const items = [];
    const section = (dir, label) => {
      const list = this.gen.entries.map((e, ei) => [e, ei]).filter(([e]) => e.dir === dir);
      if (!list.length) return null;
      return h('div', { class: 'cw-clue-group' },
        h('h3', {}, label),
        h('ul', { class: 'cw-clues' }, list.map(([e, ei]) => {
          const li = h('li', {},
            h('button', {
              class: 'cw-clue-btn',
              onclick: () => { this.selectEntry(ei); onPick?.(); },
            }, h('strong', {}, `${e.number}. `), `${e.clue} ${enumeration(e.word)}`));
          li._ei = ei;
          items.push(li);
          return li;
        })),
      );
    };
    const nodes = [section('across', 'Across'), section('down', 'Down')];
    if (onPick) this.dialogItems = items; else this.clueItems = items;
    return nodes;
  }

  layout() {
    const w = this.wrap.clientWidth, hgt = this.wrap.clientHeight;
    if (!w || !hgt) return;
    const cell = Math.min(Math.floor((w - 8) / this.W), Math.floor((hgt - 8) / this.H), 72);
    if (cell === this.cellPx || cell < 18) return;
    this.cellPx = cell;
    this.gridEl.style.setProperty('--cell', cell + 'px');
  }

  // ---------- drawing ----------

  render() {
    const active = new Set(this.cellsOf(this.current));
    for (let i = 0; i < this.cells.length; i++) {
      if (this.isBlock(i)) continue;
      const cell = this.cells[i];
      const ch = this.letters[i];
      cell._letter.textContent = ch;
      cell.classList.toggle('word', active.has(i));
      cell.classList.toggle('cursor', i === this.pos);
      cell.classList.toggle('wrong', !!this.isWrong(i));
      cell.classList.toggle('hinted', this.hinted.has(i));
      cell.setAttribute('aria-label', ch ? ch : 'empty');
    }
    const e = this.gen.entries[this.current];
    this.clueText.replaceChildren(
      h('strong', {}, `${e.number} ${e.dir === 'across' ? 'Across' : 'Down'}: `),
      `${e.clue} `, h('span', { class: 'cw-enum' }, enumeration(e.word)),
    );
    for (const li of this.clueItems) {
      li.classList.toggle('current', li._ei === this.current);
      li.classList.toggle('done', this.entryDone(li._ei));
    }
    this.clueItems.find((li) => li._ei === this.current)?.scrollIntoView?.({ block: 'nearest' });
  }

  // ---------- actions ----------

  tapCell(i) {
    const ce = this.cellEntries[i];
    const curDir = this.gen.entries[this.current].dir;
    let ei;
    if (i === this.pos && ce.across != null && ce.down != null) {
      ei = curDir === 'across' ? ce.down : ce.across; // second tap switches direction
    } else {
      ei = ce[curDir] ?? ce.across ?? ce.down;
    }
    this.current = ei;
    this.pos = i;
    this.render();
  }

  selectEntry(ei) {
    this.current = ei;
    const cells = this.cellsOf(ei);
    this.pos = cells.find((i) => !this.letters[i]) ?? cells[0];
    this.render();
  }

  step(d) {
    const n = this.gen.entries.length;
    let ei = this.current;
    // skip finished words when stepping forward, unless everything is finished
    for (let k = 0; k < n; k++) {
      ei = (ei + d + n) % n;
      if (!this.entryDone(ei) || d < 0) break;
    }
    this.selectEntry(ei);
  }

  type(ch) {
    if (this.done) return;
    const cells = this.cellsOf(this.current);
    this.letters[this.pos] = ch;
    const at = cells.indexOf(this.pos);
    // simply move to the next square, so typing the whole word (crossing letters too) just works
    if (at < cells.length - 1) this.pos = cells[at + 1];
    this.afterChange();
    if (this.entryDone(this.current) && !this.done) {
      // a finished word: move on to the next one after a moment
      clearTimeout(this.stepTimer);
      const ei = this.current;
      this.stepTimer = setTimeout(() => { if (this.current === ei) this.step(1); }, 500);
    }
  }

  erase() {
    if (this.done) return;
    const cells = this.cellsOf(this.current);
    const at = cells.indexOf(this.pos);
    if (!this.letters[this.pos] && at > 0) this.pos = cells[at - 1];
    this.letters[this.pos] = '';
    this.hinted.delete(this.pos);
    this.afterChange();
  }

  hint() {
    if (this.done) return;
    let cells = this.cellsOf(this.current);
    let i = [this.pos, ...cells].find((k) => this.letters[k] !== this.solution[k]);
    if (i == null) {
      // this word is finished: help with the next unfinished one
      const ei = this.gen.entries.findIndex((_, k) => !this.entryDone(k));
      if (ei < 0) return;
      this.current = ei;
      cells = this.cellsOf(ei);
      i = cells.find((k) => this.letters[k] !== this.solution[k]);
    }
    this.letters[i] = this.solution[i];
    this.hinted.add(i);
    this.pos = i;
    this.afterChange();
  }

  afterChange() {
    this.save();
    this.render();
    if (this.done) setTimeout(() => this.win(true), 400);
  }

  key(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.overlay')) return;
    if (/^[a-z]$/i.test(e.key)) { this.type(e.key.toUpperCase()); e.preventDefault(); return; }
    if (e.key === 'Backspace' || e.key === 'Delete') { this.erase(); e.preventDefault(); return; }
    if (e.key === 'Tab' || e.key === 'Enter') { this.step(e.shiftKey ? -1 : 1); e.preventDefault(); return; }
    const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    let r = Math.floor(this.pos / this.W), c = this.pos % this.W;
    for (;;) {
      r += m[0]; c += m[1];
      if (r < 0 || r >= this.H || c < 0 || c >= this.W) return;
      const i = this.idx(r, c);
      if (!this.isBlock(i)) {
        const want = m[0] ? 'down' : 'across';
        const ce = this.cellEntries[i];
        this.current = ce[want] ?? ce.across ?? ce.down;
        this.pos = i;
        this.render();
        return;
      }
    }
  }

  allClues() {
    showDialog({
      title: 'All clues',
      className: 'dialog-clues',
      body: h('div', { class: 'cw-panel cw-panel-dialog' }, this.clueListNodes(() => closeDialog())),
      buttons: [{ label: 'Close', kind: 'btn-primary' }],
    });
    // mark progress in the dialog's list too
    this.dialogItems.forEach((li) => {
      li.classList.toggle('done', this.entryDone(li._ei));
      li.classList.toggle('current', li._ei === this.current);
    });
  }

  // ---------- saving & menus ----------

  save() {
    const total = this.gen.entries.length;
    store.writeSave(this.code, {
      game: 'crossword',
      title: this.title,
      progress: `${this.doneCount} of ${total} words`,
      done: this.done,
      state: { letters: this.letters.map((ch) => ch || '.').join(''), hinted: [...this.hinted], tag: this.tag },
    });
  }

  options() {
    showDialog({
      title: 'Options',
      className: 'dialog-menu',
      buttons: [
        { label: 'Fill in this whole word', onclick: () => {
          for (const i of this.cellsOf(this.current)) {
            if (this.letters[i] !== this.solution[i]) { this.letters[i] = this.solution[i]; this.hinted.add(i); }
          }
          this.afterChange();
        } },
        { label: this.showMistakes ? 'Stop showing wrong letters in red' : 'Show wrong letters in red', onclick: () => {
          this.showMistakes = !this.showMistakes;
          store.setSetting('cwMistakes', this.showMistakes);
          this.render();
        } },
        { label: 'How to play', onclick: howToPlay },
        { label: 'New crossword', onclick: crosswordSetup },
        { label: 'Start this crossword again', onclick: async () => {
          if (await confirmDialog('Start again?', 'All the letters you filled in will be cleared.', 'Start again')) {
            this.letters = this.letters.map(() => '');
            this.hinted.clear();
            this.selectEntry(0);
            this.afterChange();
          }
        } },
        { label: 'Close', kind: 'btn-primary' },
      ],
    });
  }

  win(fresh) {
    this.render();
    const n = this.hinted.size;
    showDialog({
      title: fresh ? 'You solved it! 🎉' : 'This crossword is solved',
      className: 'dialog-win',
      body: h('p', {}, n ? `All ${this.gen.entries.length} words, with ${n} letter${n === 1 ? '' : 's'} from hints.` : `All ${this.gen.entries.length} words, without any hints!`),
      buttons: [
        { label: 'Look at the crossword' },
        { label: 'New crossword', onclick: crosswordSetup },
        { label: 'Home', kind: 'btn-primary', onclick: () => window.goHome() },
      ],
    });
  }
}
