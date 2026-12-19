// Sudoku generator and solver. Pure logic, no DOM: loaded by the app and by the Node tests.
//
// How a puzzle is made from a seed:
//  1. Fill a complete valid grid, trying digits in a seeded random order.
//  2. Visit the squares in a seeded random order and empty each one, but only if the
//     puzzle still has exactly one solution (and, for Easy/Medium, can still be solved
//     by simple logic alone: no guessing needed). Stop at the level's number of clues.
// Grids are arrays of 81 numbers, 0 = empty, read row by row.

import { makeRng } from '../rng.js';

export { SUDOKU_LEVELS } from '../codes.js';

/** Clues left in the puzzle; Easy and Medium must also be solvable with simple logic. */
const LEVEL_RULES = {
  easy: { clues: 40, logicOnly: true },
  medium: { clues: 32, logicOnly: true },
  hard: { clues: 26, logicOnly: false },
};

export const rowOf = (i) => Math.floor(i / 9);
export const colOf = (i) => i % 9;
export const boxOf = (i) => Math.floor(rowOf(i) / 3) * 3 + Math.floor(colOf(i) / 3);

/** The 27 rows, columns and boxes, each a list of 9 square indexes. */
export const UNITS = [];
for (let r = 0; r < 9; r++) UNITS.push(Array.from({ length: 9 }, (_, c) => r * 9 + c));
for (let c = 0; c < 9; c++) UNITS.push(Array.from({ length: 9 }, (_, r) => r * 9 + c));
for (let b = 0; b < 9; b++) {
  const r0 = Math.floor(b / 3) * 3, c0 = (b % 3) * 3;
  UNITS.push(Array.from({ length: 9 }, (_, k) => (r0 + Math.floor(k / 3)) * 9 + c0 + (k % 3)));
}

/** For each square, the 20 other squares in its row, column and box. */
export const PEERS = Array.from({ length: 81 }, (_, i) => {
  const s = new Set();
  for (let k = 0; k < 81; k++) {
    if (k !== i && (rowOf(k) === rowOf(i) || colOf(k) === colOf(i) || boxOf(k) === boxOf(i))) s.add(k);
  }
  return [...s];
});

const ALL = 0x3fe; // bits 1..9
const bit = (d) => 1 << d;
const popcount = (m) => { let n = 0; while (m) { m &= m - 1; n++; } return n; };
const digitsOf = (m) => { const out = []; for (let d = 1; d <= 9; d++) if (m & bit(d)) out.push(d); return out; };

/** Bitmask of digits still allowed in square i. */
export function candidates(grid, i) {
  let used = 0;
  for (const p of PEERS[i]) used |= bit(grid[p]);
  return ALL & ~used;
}

/** Count solutions, stopping at `limit`. Returns 0 if the grid already breaks a rule. */
export function countSolutions(input, limit = 2) {
  const grid = Array.from(input);
  for (let i = 0; i < 81; i++) {
    if (grid[i] && !(candidates(grid, i) & bit(grid[i]))) return 0;
  }
  let count = 0;
  const search = () => {
    // pick the empty square with the fewest options
    let best = -1, bestMask = 0, bestN = 10;
    for (let i = 0; i < 81; i++) {
      if (grid[i]) continue;
      const m = candidates(grid, i);
      const n = popcount(m);
      if (n < bestN) { best = i; bestMask = m; bestN = n; if (n <= 1) break; }
    }
    if (best < 0) { count++; return; }
    if (bestN === 0) return;
    for (const d of digitsOf(bestMask)) {
      grid[best] = d;
      search();
      if (count >= limit) break;
    }
    grid[best] = 0;
  };
  search();
  return count;
}

/** Solve using only "naked singles" and "hidden singles" (no guessing). Returns the grid or null. */
export function solveWithLogic(input) {
  const grid = Array.from(input);
  for (;;) {
    let changed = false;
    // naked single: a square with only one possible digit
    for (let i = 0; i < 81; i++) {
      if (grid[i]) continue;
      const m = candidates(grid, i);
      if (!m) return null;
      if (popcount(m) === 1) { grid[i] = digitsOf(m)[0]; changed = true; }
    }
    // hidden single: a digit that fits in only one square of a row, column or box
    for (const unit of UNITS) {
      for (let d = 1; d <= 9; d++) {
        let spot = -1, n = 0, present = false;
        for (const i of unit) {
          if (grid[i] === d) { present = true; break; }
          if (!grid[i] && candidates(grid, i) & bit(d)) { spot = i; n++; }
        }
        if (present) continue;
        if (n === 0) return null;
        if (n === 1) { grid[spot] = d; changed = true; }
      }
    }
    if (!changed) break;
  }
  return grid.every((v) => v) ? grid : null;
}

function fillGrid(rng) {
  const grid = new Array(81).fill(0);
  const fill = (i) => {
    if (i === 81) return true;
    const opts = rng.shuffle(digitsOf(candidates(grid, i)));
    for (const d of opts) {
      grid[i] = d;
      if (fill(i + 1)) return true;
    }
    grid[i] = 0;
    return false;
  };
  fill(0);
  return grid;
}

/** generateSudoku({ seed, level }) -> { puzzle: number[81], solution: number[81], clues } */
export function generateSudoku({ seed, level }) {
  const rules = LEVEL_RULES[level] || LEVEL_RULES.easy;
  const rng = makeRng(seed);
  const solution = fillGrid(rng);
  const puzzle = solution.slice();
  let clues = 81;
  for (const i of rng.shuffle(Array.from({ length: 81 }, (_, k) => k))) {
    if (clues <= rules.clues) break;
    const keep = puzzle[i];
    puzzle[i] = 0;
    const ok = countSolutions(puzzle, 2) === 1 && (!rules.logicOnly || solveWithLogic(puzzle));
    if (ok) clues--;
    else puzzle[i] = keep;
  }
  return { puzzle, solution, clues };
}

/** A square that simple logic can fill next, for hints: { index, digit } or null. */
export function nextLogicalStep(grid, solution) {
  for (let i = 0; i < 81; i++) {
    if (!grid[i] && popcount(candidates(grid, i)) === 1) return { index: i, digit: solution[i] };
  }
  for (const unit of UNITS) {
    for (let d = 1; d <= 9; d++) {
      const spots = unit.filter((i) => !grid[i] && candidates(grid, i) & bit(d));
      if (spots.length === 1 && !unit.some((i) => grid[i] === d)) return { index: spots[0], digit: solution[spots[0]] };
    }
  }
  return null;
}
