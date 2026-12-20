// Share codes: a short base64url string that rebuilds the exact same puzzle.
//
// Binary layout (then base64url, no padding):
//   byte 0      : (FORMAT_VERSION << 5) | gameId
//   bytes 1..3  : 24-bit seed (big-endian)
//   ...         : game-specific fields (see GAME_SPECS)
//   last byte   : checksum, so typos give a friendly error instead of a wrong puzzle
//
// No DOM use here: this file is also loaded by the Node tests.

import { SEED_MAX } from './rng.js';
import { displayForm } from './words-util.js';

export const FORMAT_VERSION = 1;

export class CodeError extends Error {}

const FRIENDLY = {
  empty: 'Please type or paste a puzzle code first.',
  garbled: "That code doesn't look quite right. Please check it and try again — capital and small letters matter.",
  newer: 'That code was made by a newer version of this app. Please reload the app and try again.',
  unknown: "That code is for a puzzle this app doesn't have yet.",
};

// ---------- clue text ----------

// 0–25 a–z, 26 space, 27–36 digits, then common punctuation. 50–52 are markers (never
// characters), then more punctuation, e.g. "_" for fill-in-the-blank clues like "Video ___".
const CLUE_SYMBOLS = 'abcdefghijklmnopqrstuvwxyz 0123456789.,\'?!-():"&/;' + '\u0000\u0000\u0000' + '_#+*=@$%';
const SYM_CASE = 50, SYM_ESCAPE = 51, SYM_END = 52;

/** Curly quotes and long dashes become plain ones, so they pack small. */
export function normalizeClue(s) {
  return String(s ?? '')
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------- byte writer / reader ----------

class Writer {
  constructor() { this.bytes = []; }
  u8(n) { this.bytes.push(n & 0xff); }
  u24(n) { this.u8(n >> 16); this.u8(n >> 8); this.u8(n); }
  varint(n) {
    do {
      let b = n & 0x7f;
      n >>>= 7;
      if (n) b |= 0x80;
      this.u8(b);
    } while (n);
  }
  raw(arr) { for (const b of arr) this.u8(b); }
  str(s) {
    const b = new TextEncoder().encode(s);
    this.varint(b.length);
    this.raw(b);
  }
  /**
   * Word lists are packed 5 bits per letter (A–Z = 0–25, space = 26, end of word = 27),
   * about 40% smaller than plain text. Real compression (deflate) doesn't help on lists this short.
   */
  words(list) {
    this.varint(list.length);
    let acc = 0, bits = 0;
    const put = (sym) => {
      acc = (acc << 5) | sym;
      bits += 5;
      while (bits >= 8) { bits -= 8; this.u8(acc >> bits); acc &= (1 << bits) - 1; }
    };
    for (const w of list) {
      for (const ch of displayForm(w)) put(ch === ' ' ? 26 : ch.charCodeAt(0) - 65);
      put(27);
    }
    if (bits) this.u8(acc << (8 - bits));
  }
  /**
   * Clues are packed 6 bits per character (see CLUE_SYMBOLS). Letters are small unless
   * marked; the first letter of a clue is a capital unless marked. Anything unusual
   * (accents, emoji) is spelled out as an escape plus its 24-bit code point.
   */
  clues(list) {
    let acc = 0, bits = 0;
    const put = (sym) => {
      acc = (acc << 6) | sym;
      bits += 6;
      while (bits >= 8) { bits -= 8; this.u8(acc >> bits); acc &= (1 << bits) - 1; }
    };
    for (const clue of list) {
      let first = true;
      for (const ch of normalizeClue(clue)) {
        const lower = ch.toLowerCase();
        const li = CLUE_SYMBOLS.indexOf(lower);
        if (li >= 0 && li < 26 && ch !== lower) {
          // a capital letter: expected at the very start, marked anywhere else
          if (!first) put(SYM_CASE);
          put(li);
        } else if (li >= 0 && li < 26) {
          if (first) put(SYM_CASE); // a small letter where a capital was expected
          put(li);
        } else if (li >= 0) {
          put(li);
        } else {
          const cp = ch.codePointAt(0);
          put(SYM_ESCAPE); put((cp >> 18) & 63); put((cp >> 12) & 63); put((cp >> 6) & 63); put(cp & 63);
        }
        if (/[a-z]/i.test(ch) || li < 0) first = false;
      }
      put(SYM_END);
    }
    if (bits) this.u8(acc << (8 - bits));
  }
}

class Reader {
  constructor(bytes) { this.b = bytes; this.i = 0; }
  u8() {
    if (this.i >= this.b.length) throw new CodeError(FRIENDLY.garbled);
    return this.b[this.i++];
  }
  u24() { return (this.u8() << 16) | (this.u8() << 8) | this.u8(); }
  varint() {
    let n = 0, shift = 0, b;
    do {
      b = this.u8();
      n |= (b & 0x7f) << shift;
      shift += 7;
      if (shift > 28) throw new CodeError(FRIENDLY.garbled);
    } while (b & 0x80);
    return n >>> 0;
  }
  raw(len) {
    if (this.i + len > this.b.length) throw new CodeError(FRIENDLY.garbled);
    const out = this.b.slice(this.i, this.i + len);
    this.i += len;
    return out;
  }
  str() {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(this.raw(this.varint()));
    } catch (e) {
      if (e instanceof CodeError) throw e;
      throw new CodeError(FRIENDLY.garbled);
    }
  }
  words() {
    const count = this.varint();
    if (count > 200) throw new CodeError(FRIENDLY.garbled);
    const out = [];
    let acc = 0, bits = 0, cur = '';
    while (out.length < count) {
      if (bits < 5) { acc = (acc << 8) | this.u8(); bits += 8; }
      bits -= 5;
      const sym = (acc >> bits) & 31;
      acc &= (1 << bits) - 1;
      if (sym < 26) cur += String.fromCharCode(65 + sym);
      else if (sym === 26) cur += ' ';
      else if (sym === 27) {
        if (!cur.trim()) throw new CodeError(FRIENDLY.garbled);
        out.push(cur); cur = '';
      } else throw new CodeError(FRIENDLY.garbled);
    }
    if (acc !== 0) throw new CodeError(FRIENDLY.garbled); // leftover padding bits must be zero
    return out;
  }
  clues(count) {
    const out = [];
    let acc = 0, bits = 0;
    const sym = () => {
      if (bits < 6) { acc = (acc << 8) | this.u8(); bits += 8; }
      bits -= 6;
      const v = (acc >> bits) & 63;
      acc &= (1 << bits) - 1;
      return v;
    };
    while (out.length < count) {
      let cur = '', first = true, flip = false;
      for (;;) {
        const v = sym();
        if (v === SYM_END) break;
        if (v === SYM_CASE) { flip = true; continue; }
        let ch;
        if (v === SYM_ESCAPE) {
          const cp = (sym() << 18) | (sym() << 12) | (sym() << 6) | sym();
          if (cp > 0x10ffff) throw new CodeError(FRIENDLY.garbled);
          ch = String.fromCodePoint(cp);
        } else if (v < CLUE_SYMBOLS.length) {
          ch = CLUE_SYMBOLS[v];
          if (v < 26 && first !== flip) ch = ch.toUpperCase();
        } else throw new CodeError(FRIENDLY.garbled);
        if (flip && v >= 26) throw new CodeError(FRIENDLY.garbled);
        flip = false;
        if (/[a-z]/i.test(ch) || v === SYM_ESCAPE) first = false;
        cur += ch;
        if (cur.length > 200) throw new CodeError(FRIENDLY.garbled);
      }
      out.push(cur);
    }
    if (acc !== 0) throw new CodeError(FRIENDLY.garbled);
    return out;
  }
  done() { return this.i === this.b.length; }
}

// ---------- base64url ----------

export function toBase64Url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(s) {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) throw new CodeError(FRIENDLY.garbled);
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  let bin;
  try { bin = atob(b64); } catch { throw new CodeError(FRIENDLY.garbled); }
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function checksum(bytes) {
  // FNV-1a, folded to one byte
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193);
  return (h ^ (h >>> 8) ^ (h >>> 16) ^ (h >>> 24)) & 0xff;
}

// ---------- per-game fields ----------

export const JIGSAW_PIECES = [12, 24, 48, 100];
export const WORDSEARCH_SIZES = [8, 10, 12];
export const SUDOKU_LEVELS = ['easy', 'medium', 'hard'];
export const SLIDING_SIZES = [3, 4];

const GAME_SPECS = {
  jigsaw: {
    id: 1,
    // flags: bits 0-1 piece-count index, bit 2 = photo is only on the maker's device
    write(w, p) {
      const idx = JIGSAW_PIECES.indexOf(p.pieces);
      if (idx < 0) throw new Error('bad piece count ' + p.pieces);
      w.u8(idx | (p.photo.own ? 4 : 0));
      w.str(p.photo.id);
    },
    read(r) {
      const flags = r.u8();
      const pieces = JIGSAW_PIECES[flags & 3];
      const own = !!(flags & 4);
      return { pieces, photo: { id: r.str(), own } };
    },
  },
  wordsearch: {
    id: 2,
    // flags: bits 0-1 grid-size index, bit 2 = diagonals, bit 3 = backwards
    write(w, p) {
      const idx = WORDSEARCH_SIZES.indexOf(p.size);
      if (idx < 0) throw new Error('bad grid size ' + p.size);
      w.u8(idx | (p.diagonal ? 4 : 0) | (p.backwards ? 8 : 0));
      w.words(p.words);
    },
    read(r) {
      const flags = r.u8();
      if (flags & ~15 || (flags & 3) >= WORDSEARCH_SIZES.length) throw new CodeError(FRIENDLY.garbled);
      return {
        size: WORDSEARCH_SIZES[flags & 3],
        diagonal: !!(flags & 4),
        backwards: !!(flags & 8),
        words: r.words(),
      };
    },
  },
  sudoku: {
    id: 3,
    write(w, p) {
      const idx = SUDOKU_LEVELS.indexOf(p.level);
      if (idx < 0) throw new Error('bad level ' + p.level);
      w.u8(idx);
    },
    read(r) {
      const level = SUDOKU_LEVELS[r.u8()];
      if (!level) throw new CodeError(FRIENDLY.garbled);
      return { level };
    },
  },
  sliding: {
    id: 4,
    write(w, p) {
      const idx = SLIDING_SIZES.indexOf(p.size);
      if (idx < 0) throw new Error('bad size ' + p.size);
      w.u8(idx);
    },
    read(r) {
      const size = SLIDING_SIZES[r.u8()];
      if (!size) throw new CodeError(FRIENDLY.garbled);
      return { size };
    },
  },
  crossword: {
    id: 5,
    // flags byte is reserved (always 0 for now); then the words, then one clue per word
    write(w, p) {
      if (!p.entries.length) throw new Error('no words');
      w.u8(0);
      w.words(p.entries.map((e) => e.word));
      w.clues(p.entries.map((e) => e.clue));
    },
    read(r) {
      if (r.u8() !== 0) throw new CodeError(FRIENDLY.garbled);
      const words = r.words();
      if (!words.length) throw new CodeError(FRIENDLY.garbled);
      const clues = r.clues(words.length);
      return { entries: words.map((word, i) => ({ word, clue: clues[i] })) };
    },
  },
};

const BY_ID = Object.fromEntries(Object.entries(GAME_SPECS).map(([name, s]) => [s.id, name]));

// ---------- public API ----------

/** puzzle = { game: 'jigsaw', seed, ...game fields } -> code string */
export function encodeCode(puzzle) {
  const spec = GAME_SPECS[puzzle.game];
  if (!spec) throw new Error('unknown game ' + puzzle.game);
  if (!(puzzle.seed >= 0 && puzzle.seed < SEED_MAX)) throw new Error('seed out of range');
  const w = new Writer();
  w.u8((FORMAT_VERSION << 5) | spec.id);
  w.u24(puzzle.seed);
  spec.write(w, puzzle);
  w.u8(checksum(w.bytes));
  return toBase64Url(w.bytes);
}

/** Accepts a bare code, "#code", or a whole share link. Throws CodeError with a friendly message. */
export function decodeCode(input) {
  let s = String(input ?? '').trim();
  if (s.includes('#')) s = s.slice(s.lastIndexOf('#') + 1);
  s = s.replace(/\s+/g, '');
  if (!s) throw new CodeError(FRIENDLY.empty);
  const bytes = fromBase64Url(s);
  if (bytes.length < 5) throw new CodeError(FRIENDLY.garbled);
  const body = bytes.slice(0, -1);
  if (checksum(body) !== bytes[bytes.length - 1]) throw new CodeError(FRIENDLY.garbled);
  const r = new Reader(body);
  const head = r.u8();
  const version = head >> 5;
  if (version > FORMAT_VERSION) throw new CodeError(FRIENDLY.newer);
  if (version < 1) throw new CodeError(FRIENDLY.garbled);
  const game = BY_ID[head & 31];
  if (!game) throw new CodeError(FRIENDLY.unknown);
  const seed = r.u24();
  const fields = GAME_SPECS[game].read(r);
  if (!r.done()) throw new CodeError(FRIENDLY.garbled);
  return { game, seed, ...fields };
}
