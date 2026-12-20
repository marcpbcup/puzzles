// The shared word bank. Each word is { text, tags: [...], clue }.
//   text: the nice form shown in the word list, e.g. "Pokémon" (grids use POKEMON)
//   tags: groups such as "Charlotte", "Samuel", "Both", "Family"; a word can be in several
//   clue: used by the crossword
// Starts from data/words.json, then lives in localStorage so it can be edited in the app.
// Export/import as a JSON file for backups or moving to another device.
//
// The pure functions here (cleanEntry, syncStarter, parseImport, ...) are also used by the Node tests.

import { displayForm, gridLetters, checkWord } from './words-util.js';

const KEY = 'mp.words';
const STARTER_KEY = 'mp.wordsStarter';   // the starter list this device last saw
const LEGACY_VERSION_KEY = 'mp.wordsVersion';
export const STARTER_URL = 'data/words.json';
export const MAX_TAGS = 6;

// The placeholder starter words from the first version of the app. Devices that still
// have them get them swapped for the new starter list.
const LEGACY_STARTER = new Set(['EMMA', 'LIAM', 'SOPHIE', 'NOAH', 'GRANDPA', 'BISCUIT', 'WHISKERS', 'GOLDIE',
  'LAKEHOUSE', 'FLORIDA', 'CHURCH', 'BEACH', 'ROSES', 'TULIP', 'DAISY', 'TOMATO', 'BASIL', 'ROBIN', 'SUNFLOWER',
  'WATERINGCAN', 'COOKIES', 'APPLEPIE', 'TEAPOT', 'RECIPE', 'OVEN', 'CINNAMON', 'SNOWMAN', 'CANDLE', 'PRESENTS',
  'CAROLS', 'WREATH', 'REINDEER', 'STOCKING']);

let cache = null;

const tidy = (s, max) => String(s ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
export const sameLetters = (a, b) => gridLetters(a.text) === gridLetters(b.text);

/** Accepts the current shape or the old { word, tag } shape. */
export function cleanEntry(w) {
  const rawTags = Array.isArray(w.tags) ? w.tags : w.tag ? [w.tag] : [];
  const tags = [];
  for (const t of rawTags.map((t) => tidy(t, 30)).filter(Boolean)) {
    if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
  }
  return { text: tidy(w.text ?? w.word, 30), tags: tags.slice(0, MAX_TAGS), clue: tidy(w.clue, 120) };
}

function sameEntry(a, b) {
  return sameLetters(a, b) && a.clue === b.clue &&
    a.tags.map((t) => t.toLowerCase()).sort().join('|') === b.tags.map((t) => t.toLowerCase()).sort().join('|');
}

/**
 * Bring a device's list up to date with a new starter list:
 * starter words that changed or were dropped are removed (unless someone edited them),
 * new starter words are added, and words people added themselves are always kept.
 * prevStarter null = this device has the very first app version's placeholder words.
 */
export function syncStarter(current, prevStarter, newStarter) {
  const isOldStarterWord = (w) => prevStarter
    ? prevStarter.some((p) => sameEntry(p, w)) && !newStarter.some((n) => sameEntry(n, w))
    : LEGACY_STARTER.has(gridLetters(w.text));
  const list = current.filter((w) => !isOldStarterWord(w));
  for (const n of newStarter) {
    if (!checkWord(n.text) && !list.some((w) => sameLetters(w, n))) list.push(n);
  }
  return list;
}

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch {}
}

/** Load the bank. First run copies the starter list; a changed starter list is merged in. */
export async function loadWords() {
  if (cache) return cache;
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem(KEY)); } catch {}
  let starter = null;
  try {
    const res = await fetch(STARTER_URL, { cache: 'no-cache' });
    starter = (await res.json()).map(cleanEntry).filter((w) => !checkWord(w.text));
  } catch {}

  if (!Array.isArray(stored)) {
    cache = starter || [];
  } else {
    cache = stored.map(cleanEntry).filter((w) => !checkWord(w.text));
    if (starter) {
      let prev = null;
      try { prev = JSON.parse(localStorage.getItem(STARTER_KEY)); } catch {}
      const legacy = !Array.isArray(prev) && localStorage.getItem(LEGACY_VERSION_KEY) != null;
      if (legacy || JSON.stringify(prev) !== JSON.stringify(starter)) {
        cache = syncStarter(cache, legacy ? null : (prev || []).map(cleanEntry), starter);
      }
    }
  }
  if (starter) {
    try { localStorage.setItem(STARTER_KEY, JSON.stringify(starter)); } catch {}
  }
  try { localStorage.removeItem(LEGACY_VERSION_KEY); } catch {}
  persist();
  return cache;
}

/** Every group name, A–Z, with the spelling first used. */
export function allTags(words) {
  const seen = new Map();
  for (const w of words) for (const t of w.tags) if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/** Words in a group ('' = all words). */
export function wordsWithTag(words, tag) {
  if (!tag) return words;
  const t = tag.toLowerCase();
  return words.filter((w) => w.tags.some((x) => x.toLowerCase() === t));
}

/** Use the existing spelling of a group if it's already in the list ("charlotte" -> "Charlotte"). */
function matchTagSpelling(entry) {
  const known = allTags(cache);
  entry.tags = entry.tags.map((t) => known.find((k) => k.toLowerCase() === t.toLowerCase()) || t);
  return entry;
}

/** Returns '' on success, or a friendly error message. */
export async function addWord(entry) {
  await loadWords();
  const w = matchTagSpelling(cleanEntry(entry));
  const err = checkWord(w.text);
  if (err) return err;
  const dup = cache.find((c) => sameLetters(c, w));
  if (dup) return `“${dup.text}” is already in the list. Tap “Change” next to it to add a group or clue.`;
  cache.push(w);
  persist();
  return '';
}

/** Replace `original` with `entry`. Returns '' on success, or a friendly error message. */
export async function updateWord(original, entry) {
  await loadWords();
  const w = matchTagSpelling(cleanEntry(entry));
  const err = checkWord(w.text);
  if (err) return err;
  const i = cache.findIndex((c) => sameLetters(c, original));
  if (i < 0) return 'That word isn’t in the list any more.';
  const dup = cache.find((c, k) => k !== i && sameLetters(c, w));
  if (dup) return `“${dup.text}” is already in the list.`;
  cache[i] = w;
  persist();
  return '';
}

export async function removeWord(entry) {
  await loadWords();
  const i = cache.findIndex((c) => sameLetters(c, entry));
  if (i >= 0) cache.splice(i, 1);
  persist();
}

export async function replaceAll(words) {
  cache = words.map(cleanEntry).filter((w) => !checkWord(w.text));
  persist();
}

/** Adds words that aren't there yet; for ones that are, adds any new groups and a missing clue. Returns how many were added. */
export function mergeInto(list, words) {
  let added = 0;
  for (const w of words.map(cleanEntry)) {
    if (checkWord(w.text)) continue;
    const have = list.find((c) => sameLetters(c, w));
    if (!have) { list.push(w); added++; continue; }
    for (const t of w.tags) {
      if (have.tags.length < MAX_TAGS && !have.tags.some((x) => x.toLowerCase() === t.toLowerCase())) have.tags.push(t);
    }
    if (!have.clue && w.clue) have.clue = w.clue;
  }
  return added;
}

export async function mergeWords(words) {
  await loadWords();
  const added = mergeInto(cache, words);
  persist();
  return added;
}

export function exportJson(words) {
  return JSON.stringify({ app: 'puzzles-for-mom', version: 2, words }, null, 2);
}

/** Accepts our backup files (old and new), a data/words.json, or a plain list. Throws a friendly Error. */
export function parseImport(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('That file isn’t a word list from this app.'); }
  const list = Array.isArray(data) ? data : data?.words;
  if (!Array.isArray(list)) throw new Error('That file doesn’t contain any words.');
  const words = list
    .map((w) => (typeof w === 'string' ? { text: w } : w))
    .filter((w) => w && typeof w === 'object')
    .map(cleanEntry)
    .filter((w) => !checkWord(w.text));
  if (!words.length) throw new Error('That file doesn’t contain any usable words.');
  return words;
}

export { displayForm, gridLetters, checkWord };
