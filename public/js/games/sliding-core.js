// Sliding number puzzle: pure logic, no DOM (also used by the Node tests).
//
// A board is an array of length size*size, read row by row. 0 is the empty space.
// Solved: 1, 2, 3, ... with the empty space in the bottom-right corner.
//
// Puzzles are made by starting from the solved board and making random *legal* moves,
// so every puzzle can always be solved. (Half of all random arrangements can't be,
// which is why we never just shuffle the numbers.)

import { makeRng } from '../rng.js';
import { SLIDING_SIZES } from '../codes.js';

export { SLIDING_SIZES };

const SHUFFLE_MOVES = { 3: 200, 4: 600 };
// Don't hand out a board that is only a few moves from solved.
const MIN_DISTANCE = { 3: 12, 4: 30 };

export function solvedBoard(size) {
  const b = Array.from({ length: size * size }, (_, i) => i + 1);
  b[b.length - 1] = 0;
  return b;
}

export function isSolved(board) {
  for (let i = 0; i < board.length - 1; i++) if (board[i] !== i + 1) return false;
  return board[board.length - 1] === 0;
}

/** How many tiles are already where they belong. */
export function tilesInPlace(board) {
  let n = 0;
  for (let i = 0; i < board.length - 1; i++) if (board[i] === i + 1) n++;
  return n;
}

/** Sum of each tile's distance from home (a rough "how scrambled" score). */
export function manhattan(board, size) {
  let d = 0;
  board.forEach((t, i) => {
    if (!t) return;
    const home = t - 1;
    d += Math.abs(Math.floor(i / size) - Math.floor(home / size)) + Math.abs((i % size) - (home % size));
  });
  return d;
}

/** Positions of the tiles that can move straight into the empty space (its neighbours). */
export function neighbours(index, size) {
  const r = Math.floor(index / size), c = index % size, out = [];
  if (r > 0) out.push(index - size);
  if (r < size - 1) out.push(index + size);
  if (c > 0) out.push(index - 1);
  if (c < size - 1) out.push(index + 1);
  return out;
}

/**
 * Standard solvability test (inversion parity). Our generator never makes an unsolvable
 * board; this is here so the tests can prove it.
 */
export function isSolvable(board, size) {
  const tiles = board.filter((t) => t !== 0);
  let inversions = 0;
  for (let i = 0; i < tiles.length; i++) {
    for (let j = i + 1; j < tiles.length; j++) if (tiles[i] > tiles[j]) inversions++;
  }
  if (size % 2 === 1) return inversions % 2 === 0;
  const blankRowFromBottom = size - Math.floor(board.indexOf(0) / size);
  return (inversions + blankRowFromBottom) % 2 === 1;
}

export function generateSliding({ seed, size }) {
  if (!SLIDING_SIZES.includes(size)) throw new Error('bad size ' + size);
  const rng = makeRng(seed);
  const board = solvedBoard(size);
  let blank = board.length - 1;
  let prev = -1;
  const step = () => {
    // pick a random neighbour of the empty space, but never just undo the last move
    const options = neighbours(blank, size).filter((p) => p !== prev);
    const p = rng.pick(options);
    board[blank] = board[p];
    board[p] = 0;
    prev = blank;
    blank = p;
  };
  for (let i = 0; i < SHUFFLE_MOVES[size]; i++) step();
  // Very rarely the walk ends close to solved: keep going until it's properly mixed.
  let guard = 0;
  while ((isSolved(board) || manhattan(board, size) < MIN_DISTANCE[size]) && guard++ < 1000) step();
  return { size, board };
}

/**
 * Tap a tile: if it's in the same row or column as the empty space, it slides toward it,
 * pushing any tiles in between. Returns { board, moved } or null if that tile can't move.
 * `moved` is the number of tiles that slid (each counts as one move).
 */
export function slide(board, size, index) {
  const blank = board.indexOf(0);
  if (index === blank || index < 0 || index >= board.length) return null;
  const br = Math.floor(blank / size), bc = blank % size;
  const r = Math.floor(index / size), c = index % size;
  let stride;
  if (r === br) stride = c < bc ? -1 : 1;
  else if (c === bc) stride = r < br ? -size : size;
  else return null;
  const next = board.slice();
  let pos = blank, moved = 0;
  while (pos !== index) {
    next[pos] = next[pos + stride];
    pos += stride;
    moved++;
  }
  next[index] = 0;
  return { board: next, moved };
}

/** For arrow keys: the tile that would move into the empty space when pushed in direction (dr, dc). */
export function tileForDirection(board, size, dr, dc) {
  const blank = board.indexOf(0);
  const r = Math.floor(blank / size) - dr, c = (blank % size) - dc;
  if (r < 0 || r >= size || c < 0 || c >= size) return -1;
  return r * size + c;
}
