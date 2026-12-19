// Word search generator. Pure logic, no DOM: loaded by the app and by the Node tests.
// The share code carries the word list itself, so a puzzle is the same on every device
// even if their word banks differ.

import { makeRng } from '../rng.js';
import { displayForm, gridLetters } from '../words-util.js';

export { WORDSEARCH_SIZES } from '../codes.js';

/** How many words go in each grid size. */
export const WORD_COUNTS = { 8: 6, 10: 8, 12: 10 };

const FORWARD = [[0, 1], [1, 0]]; // across, down
const DIAGONAL = [[1, 1], [-1, 1]]; // down-right, up-right
const BACKWARD = [[0, -1], [-1, 0]]; // right-to-left, bottom-to-top
const BACKWARD_DIAGONAL = [[-1, -1], [1, -1]];

export function directionsFor({ diagonal, backwards }) {
  return [
    ...FORWARD,
    ...(diagonal ? DIAGONAL : []),
    ...(backwards ? BACKWARD : []),
    ...(diagonal && backwards ? BACKWARD_DIAGONAL : []),
  ];
}

// Common letters more often, so the filler looks like English and isn't full of Q/Z/X.
const FILL = 'EEEEEEEAAAAAARRRRRIIIIIOOOOOTTTTTNNNNNSSSSSLLLLCCCUUUDDDPPPMMMHHHGGBBFFYYWWKVXJQZ';

/** Pick words for a new puzzle (used when creating, not when replaying a code). */
export function pickWords(rng, pool, size) {
  const seen = new Set();
  const usable = [];
  for (const w of pool) {
    const d = displayForm(w);
    const l = gridLetters(d);
    if (l.length < 3 || l.length > size || seen.has(l)) continue;
    seen.add(l);
    usable.push(d);
  }
  return rng.shuffle(usable).slice(0, WORD_COUNTS[size]);
}

/**
 * generateWordSearch({ seed, size, diagonal, backwards, words }) ->
 *   { size, grid: [rowString...], placements: [{ word, letters, row, col, dr, dc }] }
 * Words that can't fit are left out (rare: it retries with fresh layouts first).
 */
export function generateWordSearch({ seed, size, diagonal, backwards, words }) {
  const rng = makeRng(seed);
  const dirs = directionsFor({ diagonal, backwards });
  const seen = new Set();
  const entries = [];
  for (const w of words) {
    const word = displayForm(w);
    const letters = gridLetters(word);
    if (letters.length < 1 || letters.length > size || seen.has(letters)) continue;
    seen.add(letters);
    entries.push({ word, letters });
  }
  // longest first: they're hardest to fit
  entries.sort((a, b) => b.letters.length - a.letters.length || (a.word < b.word ? -1 : 1));

  let best = null;
  for (let attempt = 0; attempt < 40; attempt++) {
    const cells = new Array(size * size).fill(null);
    const placements = [];
    let skipped = 0;
    for (const e of entries) {
      const cands = [];
      for (const [dr, dc] of dirs) {
        for (let row = 0; row < size; row++) {
          for (let col = 0; col < size; col++) {
            const endR = row + dr * (e.letters.length - 1), endC = col + dc * (e.letters.length - 1);
            if (endR < 0 || endR >= size || endC < 0 || endC >= size) continue;
            let fits = true;
            for (let k = 0; k < e.letters.length && fits; k++) {
              const cell = cells[(row + dr * k) * size + col + dc * k];
              if (cell !== null && cell !== e.letters[k]) fits = false;
            }
            if (fits) cands.push([row, col, dr, dc]);
          }
        }
      }
      if (!cands.length) { skipped++; continue; }
      const [row, col, dr, dc] = rng.pick(cands);
      for (let k = 0; k < e.letters.length; k++) cells[(row + dr * k) * size + col + dc * k] = e.letters[k];
      placements.push({ word: e.word, letters: e.letters, row, col, dr, dc });
    }
    if (!best || skipped < best.skipped) best = { cells, placements, skipped };
    if (skipped === 0) break;
  }

  const cells = best.cells.map((c) => c ?? FILL[rng.int(FILL.length)]);
  const grid = [];
  for (let r = 0; r < size; r++) grid.push(cells.slice(r * size, (r + 1) * size).join(''));
  return { size, grid, placements: best.placements };
}

/** Cells from (r1,c1) to (r2,c2) if they form a straight line (across, down or diagonal), else null. */
export function lineCells(r1, c1, r2, c2) {
  const dr = Math.sign(r2 - r1), dc = Math.sign(c2 - c1);
  const len = Math.max(Math.abs(r2 - r1), Math.abs(c2 - c1));
  if (r1 !== r2 && c1 !== c2 && Math.abs(r2 - r1) !== Math.abs(c2 - c1)) return null;
  const out = [];
  for (let k = 0; k <= len; k++) out.push([r1 + dr * k, c1 + dc * k]);
  return out;
}

/**
 * Which not-yet-found word does a selection spell (forwards or backwards)?
 * Matching by letters means a word that accidentally appears twice still counts.
 * Returns the placement index, or -1.
 */
export function matchSelection(gen, cells, found) {
  const s = cells.map(([r, c]) => gen.grid[r][c]).join('');
  const rev = [...s].reverse().join('');
  let fallback = -1;
  for (let i = 0; i < gen.placements.length; i++) {
    if (found.has(i)) continue;
    const p = gen.placements[i];
    if (p.letters !== s && p.letters !== rev) continue;
    const [r0, c0] = cells[0], [r1, c1] = cells[cells.length - 1];
    const er = p.row + p.dr * (p.letters.length - 1), ec = p.col + p.dc * (p.letters.length - 1);
    const exact = (r0 === p.row && c0 === p.col && r1 === er && c1 === ec) || (r1 === p.row && c1 === p.col && r0 === er && c0 === ec);
    if (exact) return i;
    if (fallback < 0) fallback = i;
  }
  return fallback;
}
