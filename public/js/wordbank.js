// The shared word bank: words with an optional tag (group) and clue.
// Starts from words.json, then lives in localStorage so it can be edited in the app.
// Export/import as a JSON file for backups or moving to another device.

import { displayForm, gridLetters, checkWord } from './words-util.js';

const KEY = 'mp.words';
const VERSION_KEY = 'mp.wordsVersion';

let cache = null;

function clean(w) {
  return {
    word: String(w.word ?? '').trim().replace(/\s+/g, ' ').slice(0, 30),
    tag: String(w.tag ?? '').trim().replace(/\s+/g, ' ').slice(0, 30),
    clue: String(w.clue ?? '').trim().replace(/\s+/g, ' ').slice(0, 120),
  };
}

const sameWord = (a, b) => gridLetters(a.word) === gridLetters(b.word) && a.tag.toLowerCase() === b.tag.toLowerCase();

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch {}
}

/** Load the bank. First run copies words.json; a newer words.json adds its new words. */
export async function loadWords() {
  if (cache) return cache;
  try { cache = JSON.parse(localStorage.getItem(KEY)); } catch { cache = null; }
  let starter = null;
  try {
    const res = await fetch('words.json', { cache: 'no-cache' });
    starter = await res.json();
  } catch {}
  const storedVersion = Number(localStorage.getItem(VERSION_KEY) || 0);
  if (!Array.isArray(cache)) {
    cache = (starter?.words || []).map(clean).filter((w) => !checkWord(w.word));
    localStorage.setItem(VERSION_KEY, String(starter?.version || 0));
    persist();
  } else if (starter && (starter.version || 0) > storedVersion) {
    for (const w of (starter.words || []).map(clean)) {
      if (!checkWord(w.word) && !cache.some((c) => sameWord(c, w))) cache.push(w);
    }
    localStorage.setItem(VERSION_KEY, String(starter.version));
    persist();
  }
  return cache;
}

export function allTags(words) {
  const seen = new Map();
  for (const w of words) {
    const t = w.tag || '';
    if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export function wordsWithTag(words, tag) {
  if (!tag) return words;
  return words.filter((w) => (w.tag || '').toLowerCase() === tag.toLowerCase());
}

/** Returns '' on success, or a friendly error message. */
export async function addWord(entry) {
  await loadWords();
  const w = clean(entry);
  const err = checkWord(w.word);
  if (err) return err;
  if (cache.some((c) => sameWord(c, w))) return `"${w.word}" is already in the list.`;
  cache.push(w);
  persist();
  return '';
}

export async function removeWord(entry) {
  await loadWords();
  const i = cache.findIndex((c) => sameWord(c, entry));
  if (i >= 0) cache.splice(i, 1);
  persist();
}

export async function replaceAll(words) {
  cache = words.map(clean).filter((w) => !checkWord(w.word));
  persist();
}

/** Adds words that aren't already there; returns how many were added. */
export async function mergeWords(words) {
  await loadWords();
  let added = 0;
  for (const w of words.map(clean)) {
    if (!checkWord(w.word) && !cache.some((c) => sameWord(c, w))) { cache.push(w); added++; }
  }
  persist();
  return added;
}

export function exportJson(words) {
  return JSON.stringify({ app: 'puzzles-for-mom', version: 1, words }, null, 2);
}

/** Accepts our export format, a words.json, or a plain array. Throws a friendly Error. */
export function parseImport(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('That file isn’t a word list from this app.'); }
  const list = Array.isArray(data) ? data : data?.words;
  if (!Array.isArray(list)) throw new Error('That file doesn’t contain any words.');
  const words = list
    .map((w) => (typeof w === 'string' ? { word: w } : w))
    .filter((w) => w && typeof w === 'object')
    .map(clean)
    .filter((w) => !checkWord(w.word));
  if (!words.length) throw new Error('That file doesn’t contain any usable words.');
  return words;
}

export { displayForm, gridLetters, checkWord };
