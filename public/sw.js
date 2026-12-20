// Offline support.
// - App files: try the network first (so updates arrive), fall back to the saved copy offline.
// - Photos: saved copy first (their URLs change whenever a photo changes, so they're never stale).
// The app also saves every family photo in the background so they all work offline.

const CACHE = 'mp-runtime-v1'; // shared with js/photos.js

const SHELL = [
  './',
  'index.html',
  'config.js',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/ui.js',
  'js/rng.js',
  'js/codes.js',
  'js/storage.js',
  'js/photos.js',
  'js/share.js',
  'js/games/jigsaw.js',
  'js/games/jigsaw-core.js',
  'js/games/wordsearch.js',
  'js/games/wordsearch-core.js',
  'js/games/sudoku.js',
  'js/games/sudoku-core.js',
  'js/games/sliding.js',
  'js/games/sliding-core.js',
  'js/games/crossword.js',
  'js/games/crossword-core.js',
  'js/words-util.js',
  'js/wordbank.js',
  'js/wordbank-screen.js',
  'data/words.json',
  'photos/photos.json',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache: 'reload' skips the browser's HTTP cache so we store fresh copies
    await Promise.all(SHELL.map((url) =>
      fetch(new Request(url, { cache: 'reload' })).then((res) => res.ok && cache.put(url, res)).catch(() => {}),
    ));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    // 'no-cache' asks the server whether the file changed, so updates show up promptly
    const fresh = request.mode === 'navigate' ? fetch(request.url, { cache: 'no-cache' }) : fetch(request, { cache: 'no-cache' });
    const res = await Promise.race([fresh, timeout(4000)]);
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch {
    const hit = await cache.match(request, { ignoreSearch: request.mode === 'navigate' });
    if (hit) return hit;
    if (request.mode === 'navigate') {
      const shell = await cache.match('index.html');
      if (shell) return shell;
    }
    return new Response('Offline', { status: 503, statusText: 'Offline' });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;
  const isPhoto = url.pathname.includes('/photos/') && !url.pathname.endsWith('photos.json');
  event.respondWith(isPhoto ? cacheFirst(request) : networkFirst(request));
});
