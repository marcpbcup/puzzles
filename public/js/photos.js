// Photos come from two places:
//  1. The bundled library: photos/photos.json + photos/*.jpg (made by tools/build-photos.mjs).
//     Same on every device, so share codes just name the photo's id.
//  2. "My photos": picked from this device's camera roll, shrunk, kept in IndexedDB.
//     Only on this device; codes for them carry a flag so other devices can say so kindly.

const MAX_SIDE = 1600;
const THUMB_SIDE = 480;
const CACHE = 'mp-runtime-v1'; // shared with sw.js

let library = null;

export async function loadLibrary() {
  if (library) return library;
  try {
    const res = await fetch('photos/photos.json', { cache: 'no-cache' });
    const data = await res.json();
    library = (data.photos || []).map((p) => ({
      ...p,
      own: false,
      src: 'photos/' + p.file,
      thumbSrc: 'photos/' + (p.thumb || p.file),
    }));
  } catch {
    library = [];
  }
  cacheLibraryForOffline(library);
  return library;
}

/** Make sure every bundled photo is stored for offline use, and drop old versions. */
async function cacheLibraryForOffline(list) {
  if (!('caches' in window)) return;
  try {
    const cache = await caches.open(CACHE);
    const wanted = new Set();
    for (const p of list) {
      wanted.add(new URL(p.src, location.href).href);
      wanted.add(new URL(p.thumbSrc, location.href).href);
    }
    for (const req of await cache.keys()) {
      if (req.url.includes('/photos/') && !req.url.endsWith('photos.json') && !wanted.has(req.url)) {
        await cache.delete(req);
      }
    }
    for (const url of wanted) {
      if (!(await cache.match(url))) {
        try { await cache.add(url); } catch {}
      }
    }
  } catch {}
}

// ---------- IndexedDB for "my photos" ----------

function db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('mom-puzzles', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('photos', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction('photos', mode);
    const store = t.objectStore('photos');
    const req = fn(store);
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const urlCache = new Map();
function objectUrl(key, blob) {
  if (!urlCache.has(key)) urlCache.set(key, URL.createObjectURL(blob));
  return urlCache.get(key);
}

function ownToPhoto(rec) {
  return {
    id: rec.id,
    own: true,
    title: rec.title,
    caption: '',
    width: rec.width,
    height: rec.height,
    src: objectUrl(rec.id, rec.blob),
    thumbSrc: objectUrl(rec.id + ':t', rec.thumb),
  };
}

export async function listOwnPhotos() {
  try {
    const all = await tx('readonly', (s) => s.getAll());
    return (all || []).sort((a, b) => b.created - a.created).map(ownToPhoto);
  } catch {
    return [];
  }
}

export async function deleteOwnPhoto(id) {
  await tx('readwrite', (s) => s.delete(id));
}

/** Shrink a picked image file and save it. Returns the new photo. */
export async function addOwnPhoto(file) {
  const img = await loadImage(URL.createObjectURL(file));
  // Browsers apply the photo's rotation (EXIF) when drawing, and re-encoding drops
  // EXIF/GPS, so the stored copy is upright and has no location data.
  const big = await resizeToBlob(img, MAX_SIDE, 0.85);
  const thumb = await resizeToBlob(img, THUMB_SIDE, 0.75);
  URL.revokeObjectURL(img.src);
  const id = 'm' + Math.random().toString(36).slice(2, 8);
  const name = (file.name || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  const rec = {
    id,
    title: name && !/^(img|image|photo)[_ -]?\d*$/i.test(name) ? name : 'My photo',
    blob: big.blob,
    thumb: thumb.blob,
    width: big.width,
    height: big.height,
    created: Date.now(),
  };
  await tx('readwrite', (s) => s.put(rec));
  return ownToPhoto(rec);
}

function resizeToBlob(img, maxSide, quality) {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.round(img.naturalWidth * scale);
  const height = Math.round(img.naturalHeight * scale);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);
  return new Promise((resolve, reject) =>
    c.toBlob((blob) => (blob ? resolve({ blob, width, height }) : reject(new Error('encode failed'))), 'image/jpeg', quality),
  );
}

// ---------- lookup ----------

/** ref = { id, own } -> photo, or null if it isn't on this device. */
export async function findPhoto(ref) {
  if (ref.own) {
    try {
      const rec = await tx('readonly', (s) => s.get(ref.id));
      return rec ? ownToPhoto(rec) : null;
    } catch {
      return null;
    }
  }
  const lib = await loadLibrary();
  return lib.find((p) => p.id === ref.id) || null;
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load ' + src));
    img.src = src;
  });
}
