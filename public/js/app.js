// App shell: passcode, home screen, codes, settings, and the list of games.

import { h, showScreen, showDialog, toast } from './ui.js';
import { decodeCode, CodeError } from './codes.js';
import * as store from './storage.js';
import { jigsawGallery, playJigsaw } from './games/jigsaw.js';
import { wordsearchSetup, playWordSearch } from './games/wordsearch.js';
import { sudokuSetup, playSudoku } from './games/sudoku.js';
import { slidingSetup, playSliding } from './games/sliding.js';
import { crosswordSetup, playCrossword } from './games/crossword.js';
import { openWordBank } from './wordbank-screen.js';

const CONFIG = window.APP_CONFIG || {};

const GAMES = [
  { id: 'jigsaw', icon: '🧩', name: 'Jigsaw Puzzle', blurb: 'Family photos in pieces', start: jigsawGallery, play: playJigsaw },
  { id: 'wordsearch', icon: '🔤', name: 'Word Search', blurb: 'Find the hidden words', start: wordsearchSetup, play: playWordSearch },
  { id: 'sudoku', icon: '🔢', name: 'Sudoku', blurb: 'Numbers 1 to 9', start: sudokuSetup, play: playSudoku },
  { id: 'sliding', icon: '🟦', name: 'Sliding Numbers', blurb: 'Put the tiles in order', start: slidingSetup, play: playSliding },
  { id: 'crossword', icon: '✏️', name: 'Crossword', blurb: 'Clues from your word list', start: crosswordSetup, play: playCrossword },
];
const gameById = Object.fromEntries(GAMES.map((g) => [g.id, g]));

// ---------- look ----------

export function applySettings() {
  const s = store.getSettings();
  const root = document.documentElement;
  root.dataset.theme = s.theme;
  root.dataset.text = s.textSize;
  const dark = s.theme === 'dark' || (s.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#1f1a17' : '#fbf5ec');
}

// ---------- home ----------

function goHome() {
  const cont = store.latestUnfinished();
  showScreen(h('div', { class: 'home' },
    h('h1', { class: 'home-title' }, CONFIG.title || 'Puzzles'),
    h('p', { class: 'lead' }, CONFIG.greeting || 'What would you like to play?'),
    cont && h('button', { class: 'btn btn-continue', onclick: () => openCode(cont.code) },
      h('span', { class: 'btn-continue-label' }, '▶ Continue'),
      h('span', {}, cont.title),
      h('span', { class: 'note' }, cont.progress),
    ),
    h('div', { class: 'game-grid' },
      GAMES.map((g) => h('button', {
        class: 'btn btn-game' + (g.start ? '' : ' soon'),
        onclick: () => (g.start ? g.start() : comingSoon(g)),
      },
        h('span', { class: 'game-icon', 'aria-hidden': 'true' }, g.icon),
        h('span', { class: 'game-name' }, g.name),
        h('span', { class: 'game-blurb' }, g.start ? g.blurb : 'Coming soon'),
      )),
    ),
    h('div', { class: 'home-links' },
      h('button', { class: 'btn', onclick: enterCode }, 'Enter a puzzle code'),
      h('button', { class: 'btn', onclick: () => openWordBank() }, 'Word list'),
      h('button', { class: 'btn', onclick: settings }, 'Settings'),
    ),
  ), { home: false, title: '' });
}
window.goHome = goHome;

function comingSoon(g) {
  showDialog({
    title: `${g.name} is coming soon`,
    body: h('p', {}, 'This puzzle isn’t ready yet. Try one of the others for now!'),
    buttons: [{ label: 'OK', kind: 'btn-primary' }],
  });
}

// ---------- codes ----------

/** Open a puzzle from a code. Returns false (and explains kindly) if the code is bad. */
export async function openCode(input) {
  let puzzle;
  try {
    puzzle = decodeCode(input);
  } catch (e) {
    showDialog({
      title: 'That code didn’t work',
      body: h('p', {}, e instanceof CodeError ? e.message : 'Something went wrong reading that code.'),
      buttons: [{ label: 'OK', kind: 'btn-primary' }],
    });
    return false;
  }
  const game = gameById[puzzle.game];
  if (!game?.play) {
    comingSoon(game || { name: 'That puzzle' });
    return false;
  }
  const code = String(input).trim().split('#').pop().replace(/\s+/g, '');
  await game.play(puzzle, code);
  return true;
}

function enterCode() {
  const input = h('input', {
    type: 'text', class: 'code-input', autocomplete: 'off', autocapitalize: 'off',
    autocorrect: 'off', spellcheck: false, 'aria-label': 'Puzzle code', placeholder: 'Type or paste the code',
    onkeydown: (e) => { if (e.key === 'Enter') go(); },
  });
  const go = () => openCode(input.value);
  showScreen(h('div', { class: 'narrow' },
    h('p', { class: 'lead' }, 'Someone sent you a puzzle code? Type or paste it here.'),
    input,
    h('p', { class: 'note' }, 'Capital and small letters matter. A whole link works too.'),
    h('button', { class: 'btn btn-primary btn-wide', onclick: go }, 'Open puzzle'),
  ), { title: 'Enter a code' });
  setTimeout(() => input.focus(), 50);
}

// ---------- settings ----------

function settings() {
  const s = store.getSettings();
  const choice = (key, value, label) => h('button', {
    class: 'btn btn-toggle' + (s[key] === value ? ' on' : ''),
    'aria-pressed': String(s[key] === value),
    onclick: () => { store.setSetting(key, value); applySettings(); settings(); },
  }, label);
  showScreen(h('div', { class: 'narrow settings' },
    h('h2', {}, 'Colours'),
    h('div', { class: 'toggle-row' },
      choice('theme', 'light', 'Light'), choice('theme', 'dark', 'Dark'), choice('theme', 'auto', 'Same as device')),
    h('h2', {}, 'Text size'),
    h('div', { class: 'toggle-row' },
      choice('textSize', 'large', 'Large'), choice('textSize', 'xlarge', 'Extra large')),
    h('h2', {}, 'About'),
    h('p', {}, 'Everything is saved on this device. No accounts, no ads, nothing is sent anywhere.'),
  ), { title: 'Settings' });
}

// ---------- passcode ----------

function passcodeScreen(then) {
  const numeric = /^\d+$/.test(CONFIG.passcode);
  const input = h('input', {
    type: numeric ? 'tel' : 'text', inputmode: numeric ? 'numeric' : 'text', class: 'code-input passcode-input',
    autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: false, 'aria-label': 'Passcode',
    onkeydown: (e) => { if (e.key === 'Enter') check(); },
  });
  const msg = h('p', { class: 'error', role: 'alert' });
  const check = () => {
    if (input.value.trim().toLowerCase() === String(CONFIG.passcode).trim().toLowerCase()) {
      store.setUnlocked();
      then();
    } else {
      msg.textContent = 'That’s not quite right. Please try again.';
      input.select();
    }
  };
  showScreen(h('div', { class: 'narrow center' },
    h('h1', { class: 'home-title' }, CONFIG.title || 'Puzzles'),
    h('p', { class: 'lead' }, 'Welcome! Please enter the family passcode.'),
    input, msg,
    h('button', { class: 'btn btn-primary btn-wide', onclick: check }, 'Continue'),
    h('p', { class: 'note' }, 'You only need to do this once on this device.'),
  ), { home: false, title: '' });
  setTimeout(() => input.focus(), 50);
}

// ---------- start ----------

async function boot() {
  applySettings();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applySettings);

  const hashCode = decodeURIComponent(location.hash.slice(1));
  if (hashCode) history.replaceState(null, '', location.pathname + location.search);

  const start = async () => {
    if (!hashCode || !(await openCode(hashCode))) goHome();
  };
  if (CONFIG.passcode && !store.isUnlocked()) passcodeScreen(start);
  else start();

  window.addEventListener('hashchange', () => {
    const c = decodeURIComponent(location.hash.slice(1));
    if (c && (store.isUnlocked() || !CONFIG.passcode)) {
      history.replaceState(null, '', location.pathname + location.search);
      openCode(c);
    }
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  // Ask the browser not to clear our saved games and photos when space is low.
  navigator.storage?.persist?.().catch(() => {});
}

boot();
