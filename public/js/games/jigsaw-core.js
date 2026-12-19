// Jigsaw puzzle generator: grid, piece shapes and tray order, all from a seed.
// Pure logic, no DOM: loaded by the app and by the Node tests.

import { makeRng } from '../rng.js';

export { JIGSAW_PIECES } from '../codes.js';

/** Pick columns × rows = n with pieces as close to square as the photo allows. */
export function gridFor(n, aspect) {
  let best = null;
  for (let cols = 1; cols <= n; cols++) {
    if (n % cols) continue;
    const rows = n / cols;
    const cellAspect = aspect * rows / cols; // width/height of one piece
    const score = Math.abs(Math.log(cellAspect));
    if (!best || score < best.score) best = { cols, rows, score };
  }
  return { cols: best.cols, rows: best.rows };
}

/**
 * Every inner edge gets a tab that bulges one way or the other.
 * sign +1: bulges down (horizontal edge) or right (vertical edge); -1 the opposite way.
 * pos: where along the edge the tab sits (0.5 = middle), size: tab scale.
 */
function makeEdge(rng) {
  return { sign: rng.bool() ? 1 : -1, pos: rng.range(0.42, 0.58), size: rng.range(0.9, 1.08) };
}

/**
 * generateJigsaw({ seed, pieces, aspect }) ->
 *   { cols, rows, hEdges[r][c] (edge below row r), vEdges[r][c] (edge right of col c), order }
 * order = piece indices in the order they appear in the tray.
 */
export function generateJigsaw({ seed, pieces, aspect }) {
  const { cols, rows } = gridFor(pieces, aspect);
  const rng = makeRng(seed);
  const hEdges = [];
  for (let r = 0; r < rows - 1; r++) hEdges.push(Array.from({ length: cols }, () => makeEdge(rng)));
  const vEdges = [];
  for (let r = 0; r < rows; r++) vEdges.push(Array.from({ length: cols - 1 }, () => makeEdge(rng)));
  const order = rng.shuffle(Array.from({ length: cols * rows }, (_, i) => i));
  return { cols, rows, hEdges, vEdges, order };
}

/** The four edges of piece i; null means a flat border edge. */
export function pieceEdges(gen, i) {
  const r = Math.floor(i / gen.cols);
  const c = i % gen.cols;
  return {
    row: r,
    col: c,
    top: r > 0 ? gen.hEdges[r - 1][c] : null,
    bottom: r < gen.rows - 1 ? gen.hEdges[r][c] : null,
    left: c > 0 ? gen.vEdges[r][c - 1] : null,
    right: c < gen.cols - 1 ? gen.vEdges[r][c] : null,
  };
}

export function isEdgePiece(gen, i) {
  const r = Math.floor(i / gen.cols);
  const c = i % gen.cols;
  return r === 0 || c === 0 || r === gen.rows - 1 || c === gen.cols - 1;
}

/**
 * The tab outline for one edge, as a list of drawing commands in edge space:
 * u runs along the edge (0..len), v is sideways (+ is the edge's bulge side before sign).
 * Commands: ['L', u, v] or ['C', u1, v1, u2, v2, u, v]. Starts at (0, 0), ends at (len, 0).
 * s = the shorter side of a piece, so tabs are the same size across and down.
 */
export function edgeCommands(edge, len, s) {
  if (!edge) return [['L', len, 0]];
  const k = s * edge.size;
  const c = len * edge.pos;
  const g = edge.sign;
  const P = (du, dv) => [c + du * k, dv * k * g];
  return [
    ['L', ...P(-0.1, 0)],
    ['C', ...P(-0.04, 0.07), ...P(-0.22, 0.1), ...P(-0.15, 0.2)],
    ['C', ...P(-0.1, 0.27), ...P(0.1, 0.27), ...P(0.15, 0.2)],
    ['C', ...P(0.22, 0.1), ...P(0.04, 0.07), ...P(0.1, 0)],
    ['L', len, 0],
  ];
}

/** How far a tab can stick out past the cell, as a fraction of s. */
export const TAB_REACH = 0.3;
