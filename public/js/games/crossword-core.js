// Crossword: pure logic, no DOM (also used by the Node tests).
//
// Words are placed one at a time, each crossing a word already on the board, with the
// usual crossword rules: no two words side by side, nothing touching end to end.
// Everything is decided by the seed, so the same code always gives the same grid.

import { makeRng } from '../rng.js';
import { gridLetters, displayForm } from '../words-util.js';

export const MAX_DIM = 12;        // keeps squares big enough on a phone
export const CROSSWORD_SIZES = { small: 5, medium: 8, large: 12 };
const ATTEMPTS = 30;

/**
 * entries: [{ word, clue }] (order matters). Returns
 * { width, height, grid: rows of letters or '#' for a black square,
 *   entries: [{ index, word, letters, clue, row, col, dir: 'across'|'down', number, length }] }
 * `index` is the entry's position in the input; entries that didn't fit are left out.
 */
export function generateCrossword({ seed, entries }) {
  const rng = makeRng(seed);
  const items = entries.map((e, index) => ({ index, letters: gridLetters(e.word) }))
    .filter((it) => it.letters.length >= 2);
  let best = null;
  for (let a = 0; a < ATTEMPTS; a++) {
    // longest words first (they're easiest to cross), random order among equals
    const order = rng.shuffle(items).sort((x, y) => y.letters.length - x.letters.length);
    // after the first attempt, sometimes start from a different long word for variety
    if (a > 0 && order.length > 2) {
      const k = rng.int(Math.min(3, order.length));
      order.unshift(order.splice(k, 1)[0]);
    }
    const res = tryLayout(order, rng);
    if (!best || better(res, best)) best = res;
  }
  return finish(best, entries);
}

function better(a, b) {
  if (a.placed.length !== b.placed.length) return a.placed.length > b.placed.length;
  // a smaller grid means bigger squares on screen
  const da = Math.max(a.maxR - a.minR, a.maxC - a.minC), db = Math.max(b.maxR - b.minR, b.maxC - b.minC);
  if (da !== db) return da < db;
  if (a.crossings !== b.crossings) return a.crossings > b.crossings;
  return a.area < b.area;
}

function tryLayout(order, rng) {
  // cells: Map "r,c" -> { ch, across: bool, down: bool }
  const cells = new Map();
  const key = (r, c) => r + ',' + c;
  const placed = [];
  let minR = 0, maxR = 0, minC = 0, maxC = 0, crossings = 0;

  const put = (it, r, c, dir) => {
    const [dr, dc] = dir === 'across' ? [0, 1] : [1, 0];
    for (let i = 0; i < it.letters.length; i++) {
      const k = key(r + dr * i, c + dc * i);
      const cell = cells.get(k) || { ch: it.letters[i], across: false, down: false };
      cell[dir] = true;
      cells.set(k, cell);
    }
    if (placed.length === 0) { minR = maxR = r; minC = maxC = c; }
    minR = Math.min(minR, r); minC = Math.min(minC, c);
    maxR = Math.max(maxR, r + dr * (it.letters.length - 1));
    maxC = Math.max(maxC, c + dc * (it.letters.length - 1));
    placed.push({ index: it.index, letters: it.letters, row: r, col: c, dir });
  };

  /** Returns the number of crossings if the word can go here, or -1. */
  const fits = (letters, r, c, dir) => {
    const [dr, dc] = dir === 'across' ? [0, 1] : [1, 0];
    const other = dir === 'across' ? 'down' : 'across';
    const n = letters.length;
    // bounding box limit
    const r2 = r + dr * (n - 1), c2 = c + dc * (n - 1);
    if (Math.max(maxR, r2) - Math.min(minR, r) + 1 > MAX_DIM) return -1;
    if (Math.max(maxC, c2) - Math.min(minC, c) + 1 > MAX_DIM) return -1;
    // squares just before and after the word must be empty
    if (cells.has(key(r - dr, c - dc)) || cells.has(key(r2 + dr, c2 + dc))) return -1;
    let cross = 0;
    for (let i = 0; i < n; i++) {
      const rr = r + dr * i, cc = c + dc * i;
      const cell = cells.get(key(rr, cc));
      if (cell) {
        if (cell.ch !== letters[i] || cell[dir] || !cell[other]) return -1;
        cross++;
      } else {
        // a new square: nothing may touch it from the sides
        if (cells.has(key(rr + dc, cc + dr)) || cells.has(key(rr - dc, cc - dr))) return -1;
      }
    }
    return cross === n ? -1 : cross;
  };

  const tryPlace = (it) => {
    if (placed.length === 0) {
      put(it, 0, 0, rng.bool() ? 'across' : 'down');
      return true;
    }
    const options = [];
    for (const [k, cell] of cells) {
      const [cr, cc] = k.split(',').map(Number);
      for (let i = 0; i < it.letters.length; i++) {
        if (it.letters[i] !== cell.ch) continue;
        for (const dir of ['across', 'down']) {
          if (cell[dir]) continue;
          const r = dir === 'down' ? cr - i : cr;
          const c = dir === 'across' ? cc - i : cc;
          const cross = fits(it.letters, r, c, dir);
          if (cross < 1) continue;
          const n = it.letters.length;
          const r2 = dir === 'down' ? r + n - 1 : r, c2 = dir === 'across' ? c + n - 1 : c;
          const h = Math.max(maxR, r2) - Math.min(minR, r) + 1;
          const w = Math.max(maxC, c2) - Math.min(minC, c) + 1;
          // prefer more crossings, a squarer and smaller grid; a little randomness for variety
          const score = cross * 8 - Math.max(h, w) * 4 - (h * w) / 6 + rng.int(3);
          options.push({ r, c, dir, cross, score });
        }
      }
    }
    if (!options.length) return false;
    options.sort((a, b) => b.score - a.score);
    const o = options[0];
    put(it, o.r, o.c, o.dir);
    crossings += o.cross;
    return true;
  };

  let pending = order.slice();
  // keep going round while words are still finding a place
  for (let pass = 0; pass < 3 && pending.length; pass++) {
    const left = [];
    for (const it of pending) if (!tryPlace(it)) left.push(it);
    if (left.length === pending.length) break;
    pending = left;
  }
  return { placed, crossings, area: (maxR - minR + 1) * (maxC - minC + 1), minR, minC, maxR, maxC };
}

function finish(res, entries) {
  const height = res.maxR - res.minR + 1, width = res.maxC - res.minC + 1;
  const grid = Array.from({ length: height }, () => new Array(width).fill('#'));
  const out = res.placed.map((p) => ({
    index: p.index,
    word: displayForm(entries[p.index].word),
    letters: p.letters,
    clue: entries[p.index].clue || '',
    row: p.row - res.minR,
    col: p.col - res.minC,
    dir: p.dir,
    length: p.letters.length,
  }));
  for (const e of out) {
    for (let i = 0; i < e.length; i++) {
      const r = e.row + (e.dir === 'down' ? i : 0), c = e.col + (e.dir === 'across' ? i : 0);
      grid[r][c] = e.letters[i];
    }
  }
  // standard numbering: reading order, one number per starting square
  const starts = new Map();
  for (const e of out) starts.set(e.row * width + e.col, true);
  const numbers = new Map();
  let n = 0;
  for (const pos of [...starts.keys()].sort((a, b) => a - b)) numbers.set(pos, ++n);
  for (const e of out) e.number = numbers.get(e.row * width + e.col);
  out.sort((a, b) => (a.dir === b.dir ? a.number - b.number : a.dir === 'across' ? -1 : 1));
  return { width, height, grid: grid.map((row) => row.join('')), entries: out };
}

/** Squares an entry covers, as [row, col] pairs. */
export function entryCells(e) {
  return Array.from({ length: e.length }, (_, i) => [e.row + (e.dir === 'down' ? i : 0), e.col + (e.dir === 'across' ? i : 0)]);
}

/** "(5 letters)" or "(2 words: 4, 5)" from the word as written. */
export function enumeration(word) {
  const parts = displayForm(word).split(' ');
  if (parts.length === 1) return `(${parts[0].length} letters)`;
  return `(${parts.length} words: ${parts.map((p) => p.length).join(', ')})`;
}

/**
 * Picks words for a new crossword so that every word in the code really fits.
 * Words are tried one at a time in a random order; a word is kept only if the layout
 * for the seed still places every kept word. Returns the entries to put in the code.
 */
export function chooseEntries(seed, pool, count, pickRng) {
  const chosen = [];
  for (const cand of pickRng.shuffle(pool)) {
    if (chosen.length >= count) break;
    if (chosen.some((c) => gridLetters(c.word) === gridLetters(cand.word))) continue;
    const trial = [...chosen, cand];
    if (generateCrossword({ seed, entries: trial }).entries.length === trial.length) chosen.push(cand);
  }
  return chosen;
}
