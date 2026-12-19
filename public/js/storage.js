// Everything saved on this device lives in localStorage under "mp.*" keys.
// Photos you add yourself are bigger, so they live in IndexedDB (see photos.js).

const PREFIX = 'mp.';
const MAX_SAVES = 30;

function read(key, fallback) {
  try {
    const v = localStorage.getItem(PREFIX + key);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false; // storage full or blocked; the app keeps working, it just can't save
  }
}

// ---------- settings ----------

const DEFAULT_SETTINGS = { theme: 'auto', textSize: 'large', jigsawGhost: true };

export function getSettings() {
  return { ...DEFAULT_SETTINGS, ...read('settings', {}) };
}

export function setSetting(key, value) {
  write('settings', { ...getSettings(), [key]: value });
}

// ---------- passcode ----------

export const isUnlocked = () => read('unlocked', false) === true;
export const setUnlocked = () => write('unlocked', true);

// ---------- saved games ----------
// One save per puzzle code, so reopening the same puzzle picks up where you left off.
// saves = { [code]: { game, code, title, progress, done, updated, state } }

function allSaves() {
  return read('saves', {});
}

export function loadSave(code) {
  return allSaves()[code] || null;
}

export function writeSave(code, save) {
  const saves = allSaves();
  saves[code] = { ...save, code, updated: Date.now() };
  // keep the newest MAX_SAVES
  const keys = Object.keys(saves).sort((a, b) => saves[b].updated - saves[a].updated);
  for (const k of keys.slice(MAX_SAVES)) delete saves[k];
  write('saves', saves);
}

export function deleteSave(code) {
  const saves = allSaves();
  delete saves[code];
  write('saves', saves);
}

/** The most recently played unfinished puzzle, for the home screen's Continue button. */
export function latestUnfinished() {
  const list = Object.values(allSaves()).filter((s) => !s.done);
  list.sort((a, b) => b.updated - a.updated);
  return list[0] || null;
}
