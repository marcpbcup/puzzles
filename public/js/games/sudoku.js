// Sudoku: choose a level, then tap a square and tap a number.
// Notes mode for pencil marks, mistakes shown in red (can be turned off), hints, and undo.

import { h, showScreen, showDialog, confirmDialog } from '../ui.js';
import { generateSudoku, nextLogicalStep, PEERS, rowOf, colOf, boxOf } from './sudoku-core.js';
import { encodeCode } from '../codes.js';
import { newSeed } from '../rng.js';
import { openShare } from '../share.js';
import * as store from '../storage.js';

const LEVELS = {
  easy: { name: 'Easy', desc: 'A gentle start: 40 numbers are filled in' },
  medium: { name: 'Medium', desc: 'A bit more thinking: 32 numbers filled in' },
  hard: { name: 'Hard', desc: 'A real challenge: 26 numbers filled in' },
};

// ---------------------------------------------------------------- setup

export function sudokuSetup() {
  showScreen(h('div', { class: 'narrow' },
    h('p', { class: 'lead' }, 'Fill every row, column and 3×3 box with the numbers 1 to 9.'),
    h('div', { class: 'choice-list' },
      Object.entries(LEVELS).map(([k, l]) => h('button', {
        class: 'btn btn-choice btn-choice-stack',
        onclick: () => startNew(k),
      }, h('strong', {}, l.name), h('span', {}, l.desc))),
    ),
    h('button', { class: 'btn btn-quiet', onclick: howToPlay }, 'How to play'),
  ), { title: 'Sudoku' });
}

function startNew(level) {
  const puzzle = { game: 'sudoku', seed: newSeed(), level };
  playSudoku(puzzle, encodeCode(puzzle));
}

function howToPlay() {
  showDialog({
    title: 'How to play Sudoku',
    body: h('div', {},
      h('p', {}, 'Each row, each column and each 3×3 box must have the numbers 1 to 9, once each.'),
      h('p', {}, 'Tap an empty square, then tap a number below.'),
      h('p', {}, 'Not sure? Turn on “Notes” to pencil in small numbers. Tap them again to remove them.'),
      h('p', {}, '“Hint” fills in a square for you. “Undo” takes back your last move.'),
    ),
    buttons: [{ label: 'Got it', kind: 'btn-primary' }],
  });
}

// ---------------------------------------------------------------- play

export async function playSudoku(puzzle, code) {
  new SudokuGame(puzzle, code).start();
}

class SudokuGame {
  constructor(puzzle, code) {
    this.puzzle = puzzle;
    this.code = code;
    const gen = generateSudoku(puzzle);
    this.solution = gen.solution;
    this.given = gen.puzzle.map((v) => v !== 0);
    const saved = store.loadSave(code)?.state;
    this.values = saved?.values ? [...saved.values].map(Number) : gen.puzzle.slice();
    this.notes = saved?.notes?.length === 81 ? saved.notes.slice() : new Array(81).fill(0);
    this.hinted = new Set(saved?.hinted || []);
    this.selected = null;
    this.notesMode = false;
    this.undoStack = [];
    this.showMistakes = store.getSettings().sudokuMistakes !== false;
  }

  get done() { return this.values.every((v, i) => v === this.solution[i]); }
  get filled() { return this.values.filter((v) => v).length; }

  start() {
    this.save();
    this.buildDom();
    this.render();
    this.updateStatus();
    if (this.done) setTimeout(() => this.win(false), 50);
  }

  buildDom() {
    this.cells = Array.from({ length: 81 }, (_, i) => {
      const r = rowOf(i), c = colOf(i);
      const cell = h('div', {
        class: 'sd-cell' + (c === 2 || c === 5 ? ' bR' : '') + (r === 2 || r === 5 ? ' bB' : ''),
        role: 'gridcell',
        onclick: () => this.select(i),
      });
      return cell;
    });
    this.gridEl = h('div', { class: 'sd-grid', role: 'grid', 'aria-label': 'Sudoku grid' }, this.cells);
    this.wrap = h('div', { class: 'sd-board-wrap' }, this.gridEl);
    this.statusText = h('p', { class: 'jig-status-text', role: 'status', 'aria-live': 'polite' });

    this.padBtns = [];
    for (let d = 1; d <= 9; d++) {
      this.padBtns.push(h('button', { class: 'btn sd-num', 'aria-label': `Number ${d}`, onclick: () => this.enter(d) }, String(d)));
    }
    this.notesBtn = h('button', { class: 'btn sd-tool', 'aria-pressed': 'false', onclick: () => this.toggleNotes() }, 'Notes: Off');
    const pad = h('div', { class: 'sd-pad' },
      this.padBtns,
      h('button', { class: 'btn sd-num sd-erase', onclick: () => this.erase() }, 'Erase'),
    );
    const tools = h('div', { class: 'sd-tools' },
      this.notesBtn,
      h('button', { class: 'btn sd-tool', onclick: () => this.undo() }, '↶ Undo'),
      h('button', { class: 'btn sd-tool', onclick: () => this.hint() }, 'Hint'),
    );

    showScreen(h('div', { class: 'sd' },
      h('div', { class: 'jig-status' }, this.statusText),
      h('div', { class: 'sd-main' }, this.wrap, h('div', { class: 'sd-controls' }, pad, tools)),
    ), {
      title: `Sudoku — ${LEVELS[this.puzzle.level].name}`,
      className: 'screen-game',
      actions: [
        h('button', { class: 'btn', onclick: () => openShare(this.code, 'this Sudoku') }, 'Share'),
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
    const cell = Math.floor((Math.min(w, hgt) - 8) / 9);
    if (cell === this.cellPx || cell < 20) return;
    this.cellPx = cell;
    this.gridEl.style.setProperty('--cell', cell + 'px');
  }

  // ---------- drawing ----------

  isWrong(i) {
    return this.showMistakes && !this.given[i] && this.values[i] !== 0 && this.values[i] !== this.solution[i];
  }

  render() {
    const sel = this.selected;
    const selVal = sel != null ? this.values[sel] : 0;
    for (let i = 0; i < 81; i++) {
      const cell = this.cells[i];
      const v = this.values[i];
      const cls = cell.classList;
      cls.toggle('given', this.given[i]);
      cls.toggle('entry', !this.given[i] && v !== 0);
      cls.toggle('selected', i === sel);
      cls.toggle('peer', sel != null && i !== sel && (rowOf(i) === rowOf(sel) || colOf(i) === colOf(sel) || boxOf(i) === boxOf(sel)));
      cls.toggle('same', selVal !== 0 && i !== sel && v === selVal);
      cls.toggle('wrong', this.isWrong(i));
      cls.toggle('hinted', this.hinted.has(i) && !this.given[i]);
      if (v) {
        cell.replaceChildren(String(v));
        cell.setAttribute('aria-label', `${v}${this.isWrong(i) ? ', not right' : ''}`);
      } else if (this.notes[i]) {
        const notes = h('div', { class: 'sd-notes' });
        for (let d = 1; d <= 9; d++) notes.append(h('span', {}, this.notes[i] & (1 << d) ? String(d) : ''));
        cell.replaceChildren(notes);
        cell.setAttribute('aria-label', 'Empty, notes');
      } else {
        cell.replaceChildren();
        cell.setAttribute('aria-label', 'Empty');
      }
    }
    // dim numbers that are all placed correctly
    for (let d = 1; d <= 9; d++) {
      const complete = this.values.filter((v, i) => v === d && v === this.solution[i]).length === 9;
      this.padBtns[d - 1].classList.toggle('complete', complete);
    }
    this.notesBtn.textContent = this.notesMode ? 'Notes: On' : 'Notes: Off';
    this.notesBtn.classList.toggle('on', this.notesMode);
    this.notesBtn.setAttribute('aria-pressed', String(this.notesMode));
  }

  updateStatus(msg) {
    if (msg) { this.statusText.textContent = msg; return; }
    if (this.done) this.statusText.textContent = 'Solved — well done!';
    else if (this.selected == null) this.statusText.textContent = 'Tap an empty square, then tap a number.';
    else if (this.given[this.selected]) this.statusText.textContent = 'That number was there from the start. Tap an empty square.';
    else if (this.notesMode) this.statusText.textContent = 'Notes are on: numbers you tap go in small. Tap again to remove.';
    else this.statusText.textContent = 'Now tap a number below.';
  }

  // ---------- actions ----------

  select(i) {
    this.selected = i;
    this.render();
    this.updateStatus();
  }

  pushUndo() {
    this.undoStack.push({ values: this.values.slice(), notes: this.notes.slice(), hinted: [...this.hinted] });
    if (this.undoStack.length > 300) this.undoStack.shift();
  }

  canEdit() {
    if (this.done) return false;
    if (this.selected == null) { this.updateStatus('First tap an empty square.'); return false; }
    if (this.given[this.selected]) { this.updateStatus('That number was there from the start. Tap an empty square.'); return false; }
    return true;
  }

  enter(d) {
    if (!this.canEdit()) return;
    const i = this.selected;
    if (this.notesMode) {
      if (this.values[i]) { this.updateStatus('Notes go in empty squares. Tap “Erase” first to clear this one.'); return; }
      this.pushUndo();
      this.notes[i] ^= 1 << d;
    } else {
      this.pushUndo();
      if (this.values[i] === d) {
        this.values[i] = 0; // tapping the same number again takes it out
      } else {
        this.values[i] = d;
        this.notes[i] = 0;
        for (const p of PEERS[i]) this.notes[p] &= ~(1 << d); // tidy pencil marks
      }
    }
    this.afterChange();
    if (!this.notesMode && this.values[i] && this.isWrong(i)) this.updateStatus('That number doesn’t fit there. Try another, or tap “Erase”.');
  }

  erase() {
    if (!this.canEdit()) return;
    const i = this.selected;
    if (!this.values[i] && !this.notes[i]) return;
    this.pushUndo();
    this.values[i] = 0;
    this.notes[i] = 0;
    this.afterChange();
  }

  undo() {
    const prev = this.undoStack.pop();
    if (!prev) { this.updateStatus('Nothing to undo.'); return; }
    this.values = prev.values;
    this.notes = prev.notes;
    this.hinted = new Set(prev.hinted);
    this.afterChange();
    this.updateStatus('Took back the last move.');
  }

  toggleNotes() {
    this.notesMode = !this.notesMode;
    this.render();
    this.updateStatus();
  }

  hint() {
    if (this.done) return;
    let i = this.selected;
    if (i == null || this.given[i] || this.values[i] === this.solution[i]) {
      // pick a square simple logic can fill next (or any wrong/empty square)
      const correctSoFar = this.values.map((v, k) => (v === this.solution[k] ? v : 0));
      const wrong = this.values.findIndex((v, k) => v && v !== this.solution[k]);
      const step = nextLogicalStep(correctSoFar, this.solution);
      i = wrong >= 0 && this.showMistakes ? wrong : step ? step.index : this.values.findIndex((v, k) => v !== this.solution[k]);
    }
    if (i < 0) return;
    this.pushUndo();
    const d = this.solution[i];
    this.values[i] = d;
    this.notes[i] = 0;
    for (const p of PEERS[i]) this.notes[p] &= ~(1 << d);
    this.hinted.add(i);
    this.selected = i;
    this.afterChange();
    if (!this.done) this.updateStatus(`Hint: the highlighted square is ${d}.`);
  }

  afterChange() {
    this.save();
    this.render();
    this.updateStatus();
    if (this.done) setTimeout(() => this.win(true), 350);
  }

  key(e) {
    if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.overlay')) return;
    if (/^[1-9]$/.test(e.key)) { this.enter(Number(e.key)); e.preventDefault(); return; }
    if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') { this.erase(); e.preventDefault(); return; }
    if (e.key === 'n' || e.key === 'N') { this.toggleNotes(); return; }
    const moves = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 };
    if (moves[e.key]) {
      e.preventDefault();
      const cur = this.selected ?? 40;
      let next = cur + moves[e.key];
      if (e.key === 'ArrowLeft' && colOf(cur) === 0) next = cur + 8;
      if (e.key === 'ArrowRight' && colOf(cur) === 8) next = cur - 8;
      this.select((next + 81) % 81);
    }
  }

  // ---------- saving & menus ----------

  save() {
    store.writeSave(this.code, {
      game: 'sudoku',
      title: `Sudoku — ${LEVELS[this.puzzle.level].name}`,
      progress: `${this.filled} of 81 squares`,
      done: this.done,
      state: { values: this.values.join(''), notes: this.notes, hinted: [...this.hinted] },
    });
  }

  options() {
    showDialog({
      title: 'Options',
      className: 'dialog-menu',
      buttons: [
        { label: this.showMistakes ? 'Stop showing mistakes in red' : 'Show mistakes in red', onclick: () => {
          this.showMistakes = !this.showMistakes;
          store.setSetting('sudokuMistakes', this.showMistakes);
          this.render();
        } },
        { label: 'How to play', onclick: howToPlay },
        { label: 'New puzzle, same level', onclick: () => startNew(this.puzzle.level) },
        { label: 'Choose another level', onclick: sudokuSetup },
        { label: 'Start this puzzle again', onclick: async () => {
          if (await confirmDialog('Start again?', 'Everything you filled in will be cleared.', 'Start again')) {
            this.values = this.values.map((v, i) => (this.given[i] ? v : 0));
            this.notes.fill(0);
            this.hinted.clear();
            this.undoStack = [];
            this.selected = null;
            this.afterChange();
          }
        } },
        { label: 'Close', kind: 'btn-primary' },
      ],
    });
  }

  win(fresh) {
    this.selected = null;
    this.render();
    this.updateStatus();
    showDialog({
      title: fresh ? 'You solved it! 🎉' : 'This puzzle is solved',
      className: 'dialog-win',
      body: h('p', {}, this.hinted.size ? `Solved, with ${this.hinted.size} hint${this.hinted.size === 1 ? '' : 's'}.` : 'Solved, without any hints!'),
      buttons: [
        { label: 'Look at the puzzle' },
        { label: 'New puzzle, same level', onclick: () => startNew(this.puzzle.level) },
        { label: 'Home', kind: 'btn-primary', onclick: () => window.goHome() },
      ],
    });
  }
}
