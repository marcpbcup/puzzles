// Run: npm test   (Node 18+, no extra packages)
import test from 'node:test';
import assert from 'node:assert/strict';

import { mulberry32, makeRng, SEED_MAX } from '../public/js/rng.js';
import { encodeCode, decodeCode, CodeError } from '../public/js/codes.js';
import { generateJigsaw, gridFor, pieceEdges, JIGSAW_PIECES } from '../public/js/games/jigsaw-core.js';

// ---------- RNG ----------

test('same seed gives the same random sequence', () => {
  const a = mulberry32(12345), b = mulberry32(12345);
  for (let i = 0; i < 1000; i++) assert.equal(a(), b());
});

test('different seeds give different sequences', () => {
  const a = mulberry32(1), b = mulberry32(2);
  const sa = Array.from({ length: 10 }, a), sb = Array.from({ length: 10 }, b);
  assert.notDeepEqual(sa, sb);
});

test('known values never change (protects old share codes)', () => {
  const r = mulberry32(42);
  assert.deepEqual([r(), r(), r()].map((x) => x.toFixed(8)), ['0.60110375', '0.44829056', '0.85246579']);
});

test('shuffle is a permutation and deterministic', () => {
  const arr = Array.from({ length: 50 }, (_, i) => i);
  const s1 = makeRng(9).shuffle(arr), s2 = makeRng(9).shuffle(arr);
  assert.deepEqual(s1, s2);
  assert.deepEqual([...s1].sort((x, y) => x - y), arr);
});

// ---------- share codes ----------

test('jigsaw codes round-trip', () => {
  for (const pieces of JIGSAW_PIECES) {
    for (const own of [false, true]) {
      const p = { game: 'jigsaw', seed: SEED_MAX - 1, pieces, photo: { id: 'grandma-garden', own } };
      assert.deepEqual(decodeCode(encodeCode(p)), p);
    }
  }
});

test('codes are short and URL-safe', () => {
  const code = encodeCode({ game: 'jigsaw', seed: 123456, pieces: 48, photo: { id: 'beach-2019', own: false } });
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  assert.ok(code.length <= 24, `code too long: ${code} (${code.length})`);
});

test('a whole share link decodes too', () => {
  const p = { game: 'jigsaw', seed: 5, pieces: 12, photo: { id: 'x', own: false } };
  assert.deepEqual(decodeCode('https://example.test/puzzles/#' + encodeCode(p)), p);
});

test('bad codes give a friendly CodeError', () => {
  const good = encodeCode({ game: 'jigsaw', seed: 77, pieces: 24, photo: { id: 'dog', own: false } });
  const typo = good.slice(0, 5) + (good[5] === 'A' ? 'B' : 'A') + good.slice(6);
  for (const bad of ['', '   ', 'hello!', 'abc', typo, good.toLowerCase(), good.slice(0, -2)]) {
    assert.throws(() => decodeCode(bad), CodeError, `should reject ${JSON.stringify(bad)}`);
  }
});

// ---------- jigsaw ----------

test('grid sizes multiply to the piece count and suit the photo shape', () => {
  for (const n of JIGSAW_PIECES) {
    for (const aspect of [4 / 3, 3 / 4, 1, 16 / 9]) {
      const { cols, rows } = gridFor(n, aspect);
      assert.equal(cols * rows, n);
    }
  }
  assert.deepEqual(gridFor(12, 4 / 3), { cols: 4, rows: 3 });
  assert.deepEqual(gridFor(12, 3 / 4), { cols: 3, rows: 4 });
  assert.deepEqual(gridFor(100, 1), { cols: 10, rows: 10 });
});

test('same seed gives the identical jigsaw', () => {
  const a = generateJigsaw({ seed: 31337, pieces: 48, aspect: 4 / 3 });
  const b = generateJigsaw({ seed: 31337, pieces: 48, aspect: 4 / 3 });
  assert.deepEqual(a, b);
  const c = generateJigsaw({ seed: 31338, pieces: 48, aspect: 4 / 3 });
  assert.notDeepEqual(a.order, c.order);
});

test('every piece appears once in the tray, and neighbours share edges', () => {
  const g = generateJigsaw({ seed: 1, pieces: 24, aspect: 1.5 });
  assert.deepEqual([...g.order].sort((x, y) => x - y), Array.from({ length: 24 }, (_, i) => i));
  for (let i = 0; i < 24; i++) {
    const e = pieceEdges(g, i);
    if (e.row === 0) assert.equal(e.top, null);
    if (e.col === g.cols - 1) assert.equal(e.right, null);
    if (e.right) assert.equal(e.right, pieceEdges(g, i + 1).left); // same edge object => shapes fit
    if (e.bottom) assert.equal(e.bottom, pieceEdges(g, i + g.cols).top);
  }
});

// ---------- word search ----------

import { generateWordSearch, pickWords, directionsFor, lineCells, matchSelection, WORDSEARCH_SIZES, WORD_COUNTS } from '../public/js/games/wordsearch-core.js';
import { displayForm, gridLetters, checkWord } from '../public/js/words-util.js';

const BANK = ['Emma', 'Liam', 'Sophie', 'Noah', 'Grandpa', 'Biscuit', 'Whiskers', 'Lake House', 'Florida',
  'Roses', 'Tulip', 'Daisy', 'Tomato', 'Sunflower', 'Cookies', 'Apple Pie', 'Teapot', 'Snowman', 'Reindeer', 'Wreath'];

function readPlacement(gen, p) {
  let s = '';
  for (let k = 0; k < p.letters.length; k++) s += gen.grid[p.row + p.dr * k][p.col + p.dc * k];
  return s;
}

test('word helpers clean up words', () => {
  assert.equal(displayForm('  Lake  house! '), 'LAKE HOUSE');
  assert.equal(displayForm('Zoë'), 'ZOE');
  assert.equal(gridLetters("O'Brien-Smith"), 'OBRIENSMITH');
});

test('word search codes round-trip, including the word list', () => {
  for (const size of WORDSEARCH_SIZES) {
    for (const [diagonal, backwards] of [[false, false], [true, false], [true, true], [false, true]]) {
      const p = { game: 'wordsearch', seed: 4321, size, diagonal, backwards, words: ['EMMA', 'LAKE HOUSE', 'ZOE', 'QUIZ'] };
      assert.deepEqual(decodeCode(encodeCode(p)), p);
    }
  }
});

test('word search code with 10 words stays reasonably short', () => {
  const words = pickWords(makeRng(1), BANK, 12);
  assert.equal(words.length, WORD_COUNTS[12]);
  const code = encodeCode({ game: 'wordsearch', seed: 99, size: 12, diagonal: true, backwards: true, words });
  assert.ok(code.length < 90, `code too long: ${code.length}`);
});

test('same code gives the identical word search', () => {
  const p = { seed: 2024, size: 10, diagonal: true, backwards: false, words: pickWords(makeRng(5), BANK, 10) };
  assert.deepEqual(generateWordSearch(p), generateWordSearch(p));
  assert.notDeepEqual(generateWordSearch(p).grid, generateWordSearch({ ...p, seed: 2025 }).grid);
});

test('every word is placed, readable in the grid, in an allowed direction', () => {
  for (let seed = 0; seed < 200; seed++) {
    for (const size of WORDSEARCH_SIZES) {
      for (const [diagonal, backwards] of [[false, false], [true, false], [true, true]]) {
        const words = pickWords(makeRng(seed + 1000), BANK, size);
        const gen = generateWordSearch({ seed, size, diagonal, backwards, words });
        assert.equal(gen.placements.length, words.length, `seed ${seed} size ${size}: a word was left out`);
        assert.equal(gen.grid.length, size);
        for (const row of gen.grid) assert.match(row, new RegExp(`^[A-Z]{${size}}$`));
        const allowed = directionsFor({ diagonal, backwards }).map((d) => d.join());
        for (const p of gen.placements) {
          assert.equal(readPlacement(gen, p), p.letters);
          assert.ok(allowed.includes([p.dr, p.dc].join()), `direction ${p.dr},${p.dc} not allowed`);
        }
      }
    }
  }
});

test('selecting a word forwards or backwards finds it; other lines do not', () => {
  const gen = generateWordSearch({ seed: 7, size: 10, diagonal: true, backwards: true, words: ['ROSES', 'TULIP', 'DAISY'] });
  const found = new Set();
  for (const [i, p] of gen.placements.entries()) {
    const end = [p.row + p.dr * (p.letters.length - 1), p.col + p.dc * (p.letters.length - 1)];
    assert.equal(matchSelection(gen, lineCells(p.row, p.col, end[0], end[1]), found), i);
    assert.equal(matchSelection(gen, lineCells(end[0], end[1], p.row, p.col), found), i);
  }
  assert.equal(lineCells(0, 0, 1, 2), null); // not a straight line
  assert.deepEqual(lineCells(2, 2, 0, 0), [[2, 2], [1, 1], [0, 0]]);
});

// ---------- sudoku ----------

import { generateSudoku, countSolutions, solveWithLogic, nextLogicalStep, UNITS, SUDOKU_LEVELS } from '../public/js/games/sudoku-core.js';

const isValidSolution = (g) => g.length === 81 && UNITS.every((u) => new Set(u.map((i) => g[i])).size === 9 && u.every((i) => g[i] >= 1 && g[i] <= 9));

test('sudoku codes round-trip', () => {
  for (const level of SUDOKU_LEVELS) {
    const p = { game: 'sudoku', seed: 123, level };
    const code = encodeCode(p);
    assert.deepEqual(decodeCode(code), p);
    assert.ok(code.length <= 8, `sudoku code too long: ${code}`);
  }
});

test('same seed gives the identical sudoku', () => {
  for (const level of SUDOKU_LEVELS) {
    assert.deepEqual(generateSudoku({ seed: 555, level }), generateSudoku({ seed: 555, level }));
  }
  assert.notDeepEqual(generateSudoku({ seed: 1, level: 'easy' }).puzzle, generateSudoku({ seed: 2, level: 'easy' }).puzzle);
});

test('every sudoku has exactly one solution, matching the stored one', () => {
  const clueTarget = { easy: 40, medium: 32, hard: 26 };
  for (const level of SUDOKU_LEVELS) {
    for (let seed = 0; seed < 60; seed++) {
      const { puzzle, solution, clues } = generateSudoku({ seed: seed * 7919, level });
      assert.ok(isValidSolution(solution), `bad solution, seed ${seed}`);
      assert.equal(countSolutions(puzzle, 2), 1, `${level} seed ${seed} is not unique`);
      assert.equal(puzzle.filter((v) => v).length, clues);
      assert.ok(clues <= clueTarget[level] + 4, `${level} seed ${seed} has ${clues} clues`);
      puzzle.forEach((v, i) => { if (v) assert.equal(v, solution[i]); });
    }
  }
});

test('easy and medium sudokus can be solved without guessing', () => {
  for (const level of ['easy', 'medium']) {
    for (let seed = 0; seed < 60; seed++) {
      const { puzzle, solution } = generateSudoku({ seed, level });
      assert.deepEqual(solveWithLogic(puzzle), solution, `${level} seed ${seed} needs guessing`);
    }
  }
});

test('solver counts zero for broken grids and many for empty ones', () => {
  const broken = new Array(81).fill(0);
  broken[0] = 5; broken[1] = 5;
  assert.equal(countSolutions(broken), 0);
  assert.equal(countSolutions(new Array(81).fill(0), 2), 2);
});

test('hint finds a correct next step on an easy puzzle', () => {
  const { puzzle, solution } = generateSudoku({ seed: 42, level: 'easy' });
  const step = nextLogicalStep(puzzle, solution);
  assert.ok(step);
  assert.equal(puzzle[step.index], 0);
  assert.equal(step.digit, solution[step.index]);
});

// ---------- sliding numbers ----------

import {
  generateSliding, isSolvable, isSolved, slide, solvedBoard, neighbours, manhattan, tileForDirection, SLIDING_SIZES,
} from '../public/js/games/sliding-core.js';

test('sliding codes round-trip', () => {
  for (const size of SLIDING_SIZES) {
    const p = { game: 'sliding', seed: 0xabcdef, size };
    const code = encodeCode(p);
    assert.deepEqual(decodeCode(code), p);
    assert.ok(code.length <= 8, `sliding code too long: ${code}`);
  }
});

test('same seed gives the identical sliding puzzle', () => {
  for (const size of SLIDING_SIZES) {
    assert.deepEqual(generateSliding({ seed: 77, size }), generateSliding({ seed: 77, size }));
  }
  assert.notDeepEqual(generateSliding({ seed: 1, size: 4 }).board, generateSliding({ seed: 2, size: 4 }).board);
});

test('the solvability check agrees with known boards', () => {
  assert.ok(isSolvable(solvedBoard(3), 3));
  assert.ok(isSolvable(solvedBoard(4), 4));
  // swapping two tiles makes any board unsolvable (the famous 14-15 puzzle)
  const b3 = solvedBoard(3); [b3[0], b3[1]] = [b3[1], b3[0]];
  assert.ok(!isSolvable(b3, 3));
  const b4 = solvedBoard(4); [b4[13], b4[14]] = [b4[14], b4[13]];
  assert.ok(!isSolvable(b4, 4));
});

/** Breadth-first search over every 3×3 position: proves a board can really be solved. */
function bfsDistance(start) {
  const goal = solvedBoard(3).join('');
  const key = start.join('');
  if (key === goal) return 0;
  const seen = new Set([key]);
  let frontier = [start];
  for (let depth = 1; frontier.length; depth++) {
    const next = [];
    for (const b of frontier) {
      const blank = b.indexOf(0);
      for (const p of neighbours(blank, 3)) {
        const nb = b.slice(); nb[blank] = nb[p]; nb[p] = 0;
        const k = nb.join('');
        if (k === goal) return depth;
        if (!seen.has(k)) { seen.add(k); next.push(nb); }
      }
    }
    frontier = next;
  }
  return -1;
}

test('every sliding puzzle is solvable, scrambled, and a proper permutation', () => {
  for (const size of SLIDING_SIZES) {
    for (let seed = 0; seed < 500; seed++) {
      const { board } = generateSliding({ seed: seed * 104729 % 0x1000000, size });
      assert.deepEqual([...board].sort((a, b) => a - b), solvedBoard(size).slice().sort((a, b) => a - b));
      assert.ok(isSolvable(board, size), `size ${size} seed ${seed} unsolvable`);
      assert.ok(!isSolved(board));
      assert.ok(manhattan(board, size) >= (size === 3 ? 12 : 30));
    }
  }
});

test('3×3 puzzles are actually solved by search (not just the parity rule)', () => {
  for (let seed = 0; seed < 5; seed++) {
    const d = bfsDistance(generateSliding({ seed, size: 3 }).board);
    assert.ok(d > 0 && d <= 31, `seed ${seed}: distance ${d}`); // 31 is the hardest possible 3×3
  }
});

test('sliding tiles: single, whole-row and whole-column moves', () => {
  const b = solvedBoard(3); // blank at index 8
  assert.equal(slide(b, 3, 0), null, 'not in line with the gap');
  assert.equal(slide(b, 3, 8), null, 'the gap itself');
  assert.deepEqual(slide(b, 3, 7), { board: [1, 2, 3, 4, 5, 6, 7, 0, 8], moved: 1 });
  assert.deepEqual(slide(b, 3, 6), { board: [1, 2, 3, 4, 5, 6, 0, 7, 8], moved: 2 });
  assert.deepEqual(slide(b, 3, 2), { board: [1, 2, 0, 4, 5, 3, 7, 8, 6], moved: 2 });
  assert.deepEqual(slide([0, 1, 2, 3, 4, 5, 6, 7, 8], 3, 2), { board: [1, 2, 0, 3, 4, 5, 6, 7, 8], moved: 2 });
  assert.equal(tileForDirection(b, 3, 0, 1), 7, 'right arrow pushes the tile on the left');
  assert.equal(tileForDirection(b, 3, 1, 0), 5, 'down arrow pushes the tile above');
  assert.equal(tileForDirection(b, 3, 0, -1), -1);
});

test('sliding moves keep a board solvable', () => {
  let { board } = generateSliding({ seed: 4242, size: 4 });
  const rng = makeRng(1);
  for (let i = 0; i < 300; i++) {
    const res = slide(board, 4, rng.int(16));
    if (res) board = res.board;
    assert.ok(isSolvable(board, 4));
  }
});

// ---------- crossword ----------

import { generateCrossword, chooseEntries, entryCells, enumeration, MAX_DIM, CROSSWORD_SIZES } from '../public/js/games/crossword-core.js';
import { normalizeClue } from '../public/js/codes.js';
import { readFileSync } from 'node:fs';

const STARTER_FILE = JSON.parse(readFileSync(new URL('../public/data/words.json', import.meta.url)));
const STARTER = STARTER_FILE.filter((w) => w.clue).map((w) => ({ word: w.text, clue: w.clue }));

test('crossword codes round-trip words and clues, including odd characters', () => {
  const entries = [
    { word: 'EMMA', clue: 'Granddaughter who loves horses' },
    { word: 'LAKE HOUSE', clue: 'Summer spot, 1990s - "the best"!' },
    { word: 'NOAH', clue: 'iPad fan; plays (and wins) at chess? Yes: 100%' },
    { word: 'CAFE', clue: 'Café au lait 🎉 with Grandpa' },
  ];
  const code = encodeCode({ game: 'crossword', seed: 4321, entries });
  const back = decodeCode(code);
  assert.equal(back.game, 'crossword');
  assert.equal(back.seed, 4321);
  assert.deepEqual(back.entries.map((e) => e.word), ['EMMA', 'LAKE HOUSE', 'NOAH', 'CAFE']);
  assert.deepEqual(back.entries.map((e) => e.clue), entries.map((e) => normalizeClue(e.clue)));
  assert.equal(normalizeClue('Mom’s “famous” pie — yum'), 'Mom\'s "famous" pie - yum');
});

test('crossword codes are reasonably short', () => {
  const entries = STARTER.slice(0, 8);
  const plain = entries.reduce((n, e) => n + e.word.length + e.clue.length, 0);
  const code = encodeCode({ game: 'crossword', seed: 1, entries });
  // 5- and 6-bit packing should beat plain text sent as base64 by a good margin
  const plainBase64 = Math.ceil(plain * 4 / 3);
  assert.ok(code.length < plainBase64 * 0.85, `code ${code.length} vs plain base64 ${plainBase64}`);
});

test('crossword codes reject tampering', () => {
  const code = encodeCode({ game: 'crossword', seed: 9, entries: STARTER.slice(0, 4) });
  const bad = code.slice(0, 20) + (code[20] === 'A' ? 'B' : 'A') + code.slice(21);
  assert.throws(() => decodeCode(bad), CodeError);
  assert.throws(() => decodeCode(code.slice(0, -3)), CodeError);
});

test('same seed and words give the identical crossword', () => {
  const entries = STARTER.slice(0, 10);
  assert.deepEqual(generateCrossword({ seed: 55, entries }), generateCrossword({ seed: 55, entries }));
});

/** Checks every rule of a valid crossword grid. */
function checkCrossword(gen, entries) {
  const { width, height, grid } = gen;
  assert.ok(width <= MAX_DIM && height <= MAX_DIM, `grid ${width}×${height} too big`);
  const used = new Set();
  for (const e of gen.entries) {
    assert.equal(e.letters, gridLetters(entries[e.index].word));
    // the word reads correctly in the grid
    const cells = entryCells(e);
    assert.equal(cells.map(([r, c]) => grid[r][c]).join(''), e.letters);
    // nothing directly before or after it
    const [dr, dc] = e.dir === 'across' ? [0, 1] : [1, 0];
    const before = grid[e.row - dr]?.[e.col - dc];
    const [lr, lc] = cells[cells.length - 1];
    const after = grid[lr + dr]?.[lc + dc];
    assert.ok(before == null || before === '#', 'letter before word');
    assert.ok(after == null || after === '#', 'letter after word');
    for (const [r, c] of cells) used.add(r * width + c);
  }
  // every run of 2+ letters in the grid is one of the entries (no accidental words)
  const runs = [];
  for (let r = 0; r < height; r++) for (const m of grid[r].matchAll(/[A-Z]{2,}/g)) runs.push(`a${r},${m.index}`);
  for (let c = 0; c < width; c++) {
    const col = grid.map((row) => row[c]).join('');
    for (const m of col.matchAll(/[A-Z]{2,}/g)) runs.push(`d${m.index},${c}`);
  }
  const starts = new Set(gen.entries.map((e) => `${e.dir[0]}${e.row},${e.col}`));
  assert.deepEqual(new Set(runs), starts, 'stray letters form a word that has no clue');
  // every letter belongs to a word, and the whole grid is connected
  for (let i = 0; i < width * height; i++) {
    if (grid[Math.floor(i / width)][i % width] !== '#') assert.ok(used.has(i));
  }
  const first = [...used][0], seen = new Set([first]), stack = [first];
  while (stack.length) {
    const i = stack.pop(), r = Math.floor(i / width), c = i % width;
    for (const [nr, nc] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
      const j = nr * width + nc;
      if (nr >= 0 && nr < height && nc >= 0 && nc < width && used.has(j) && !seen.has(j)) { seen.add(j); stack.push(j); }
    }
  }
  assert.equal(seen.size, used.size, 'grid is in separate pieces');
  // numbering: unique per start square, in reading order
  const nums = gen.entries.map((e) => [e.row * width + e.col, e.number]);
  for (const [p1, n1] of nums) for (const [p2, n2] of nums) {
    if (p1 === p2) assert.equal(n1, n2);
    else assert.equal(p1 < p2, n1 < n2);
  }
}

test('crosswords follow the rules and use every chosen word', () => {
  for (const [size, count] of Object.entries(CROSSWORD_SIZES)) {
    for (let seed = 0; seed < 60; seed++) {
      const s = seed * 7919 + 13;
      const entries = chooseEntries(s, STARTER, count, makeRng(s + 1));
      assert.ok(entries.length >= Math.min(count, 5), `${size} seed ${seed}: only ${entries.length} words`);
      const gen = generateCrossword({ seed: s, entries });
      assert.equal(gen.entries.length, entries.length, 'every word in the code is placed');
      checkCrossword(gen, entries);
      // and the code rebuilds exactly the same grid
      const back = decodeCode(encodeCode({ game: 'crossword', seed: s, entries }));
      assert.deepEqual(generateCrossword(back).grid, gen.grid);
    }
  }
});

test('crossword clue lengths', () => {
  assert.equal(enumeration('Emma'), '(4 letters)');
  assert.equal(enumeration('Lake House'), '(2 words: 4, 5)');
});


test('fill-in-the-blank clues stay short in codes', () => {
  const blank = encodeCode({ game: 'crossword', seed: 1, entries: [{ word: 'GAMES', clue: 'Video ___' }, { word: 'YARN', clue: 'x' }, { word: 'DOGS', clue: 'y' }] });
  assert.deepEqual(decodeCode(blank).entries[0].clue, 'Video ___');
  assert.ok(blank.length < 40, `code with underscores too long: ${blank.length}`);
});

// ---------- word bank ----------

import { cleanEntry, syncStarter, parseImport, mergeInto, allTags, wordsWithTag } from '../public/js/wordbank.js';

test('starter word list is valid', () => {
  const starter = STARTER_FILE.map(cleanEntry);
  assert.equal(starter.length, STARTER_FILE.length);
  for (const w of starter) {
    assert.equal(checkWord(w.text), '', w.text);
    assert.ok(w.clue, `${w.text} has no clue`);
    assert.ok(w.tags.length, `${w.text} has no group`);
  }
  assert.equal(new Set(starter.map((w) => gridLetters(w.text))).size, starter.length, 'duplicate words');
  assert.deepEqual(allTags(starter), ['Both', 'Charlotte', 'Family', 'New Year', 'Samuel']);
  assert.equal(wordsWithTag(starter, 'samuel').length, 7);
});

test('nice form is kept for display; grids use plain capitals', () => {
  assert.equal(cleanEntry({ text: '  Pokémon ', tags: ['Samuel'] }).text, 'Pokémon');
  assert.equal(displayForm('Pokémon'), 'POKEMON');
  assert.equal(gridLetters('Lake House'), 'LAKEHOUSE');
  assert.match(checkWord('R2D2'), /letters/);
});

test('old word entries (word + tag) become text + tags', () => {
  assert.deepEqual(cleanEntry({ word: 'Emma', tag: 'Family', clue: 'x' }), { text: 'Emma', tags: ['Family'], clue: 'x' });
  assert.deepEqual(cleanEntry({ text: 'Dogs', tags: ['Family', 'family', ' Both '] }).tags, ['Family', 'Both']);
});

test('a new starter list replaces the old placeholder words but keeps added ones', () => {
  const starter = STARTER_FILE.map(cleanEntry);
  const legacyDevice = [
    cleanEntry({ word: 'Emma', tag: 'Family', clue: 'Granddaughter who loves horses' }),
    cleanEntry({ word: 'Lake House', tag: 'Places', clue: 'Summer weekends' }),
    cleanEntry({ word: 'Aunt Rosie', tag: 'Family', clue: 'Added by Mom' }),
  ];
  const out = syncStarter(legacyDevice, null, starter);
  const texts = out.map((w) => w.text);
  assert.ok(!texts.includes('Emma') && !texts.includes('Lake House'));
  assert.ok(texts.includes('Aunt Rosie'));
  assert.ok(texts.includes('Pokémon'));
  assert.equal(out.length, starter.length + 1);
});

test('a changed starter list updates unedited starter words and keeps edits', () => {
  const v1 = [cleanEntry({ text: 'Yarn', tags: ['Charlotte'], clue: 'Crochet material' }), cleanEntry({ text: 'Books', tags: ['Charlotte'], clue: 'Found in a library' })];
  const v2 = [cleanEntry({ text: 'Yarn', tags: ['Charlotte'], clue: 'Ball of wool' }), cleanEntry({ text: 'Hoops', tags: ['Both'], clue: 'Basketball nickname' })];
  // on this device someone edited "Books" and added "Tea"
  const device = [v1[0], cleanEntry({ text: 'Books', tags: ['Charlotte'], clue: 'Her favourite thing' }), cleanEntry({ text: 'Tea', tags: [], clue: '' })];
  const out = syncStarter(device, v1, v2);
  assert.deepEqual(out.map((w) => `${w.text}:${w.clue}`).sort(), ['Books:Her favourite thing', 'Hoops:Basketball nickname', 'Tea:', 'Yarn:Ball of wool']);
});

test('importing accepts old and new files, and merging adds groups', () => {
  const old = parseImport(JSON.stringify({ app: 'puzzles-for-mom', version: 1, words: [{ word: 'Dogs', tag: 'Pets', clue: '' }] }));
  assert.deepEqual(old, [{ text: 'Dogs', tags: ['Pets'], clue: '' }]);
  const plain = parseImport(JSON.stringify(['Hoops', '12', 'ab']));
  assert.deepEqual(plain.map((w) => w.text), ['Hoops']);
  assert.throws(() => parseImport('not json'), /isn’t a word list/);
  const list = [cleanEntry({ text: 'Dogs', tags: ['Family'], clue: 'Furry best friends' })];
  const added = mergeInto(list, [...old, { text: 'Cats', tags: [] }]);
  assert.equal(added, 1);
  assert.deepEqual(list[0].tags, ['Family', 'Pets']);
  assert.equal(list[0].clue, 'Furry best friends');
});

test('New Year words make every size of crossword and word search', () => {
  const ny = wordsWithTag(STARTER_FILE.map(cleanEntry), 'New Year');
  assert.equal(ny.length, 20);
  const pool = ny.map((w) => ({ word: w.text, clue: w.clue }));
  for (const [size, count] of Object.entries(CROSSWORD_SIZES)) {
    for (let seed = 1; seed <= 40; seed++) {
      const entries = chooseEntries(seed, pool, count, makeRng(seed + 1));
      assert.ok(entries.length >= Math.min(count, 5), `crossword ${size} seed ${seed}: only ${entries.length} words`);
      checkCrossword(generateCrossword({ seed, entries }), entries);
    }
  }
  for (const [n, count] of Object.entries(WORD_COUNTS)) {
    for (let seed = 1; seed <= 40; seed++) {
      const words = pickWords(makeRng(seed), ny.map((w) => w.text), Number(n));
      const gen = generateWordSearch({ seed, size: Number(n), diagonal: true, backwards: true, words });
      assert.ok(gen.placements.length >= Math.min(count, 5), `word search ${n} seed ${seed}: only ${gen.placements.length} words`);
    }
  }
});
