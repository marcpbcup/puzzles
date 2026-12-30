#!/usr/bin/env node
// Turns originals in photos-source/ into web-ready copies in public/photos/:
//   - rotated upright, max 1600px on the long side, JPEG quality 80
//   - all metadata removed (EXIF, GPS location, camera info)
//   - a small thumbnail for the gallery in public/photos/thumbs/
//   - public/photos/photos.json listing them
//
// Titles and captions you type into photos.json are kept when you re-run this.
// Run:  npm run photos                     (originals from photos-source/)
//       node tools/build-photos.mjs --src some/folder   (originals from another folder;
//       the photo-upload repo's GitHub Action uses this)
//       add --allow-empty to clear the site's photos when the folder is empty
//       (the Action uses it, so the last photo really goes when it expires)

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcArg = process.argv.indexOf('--src');
const ALLOW_EMPTY = process.argv.includes('--allow-empty');
const SRC = srcArg > 0 && process.argv[srcArg + 1] ? path.resolve(process.argv[srcArg + 1]) : path.join(root, 'photos-source');
const OUT = path.join(root, 'public', 'photos');
const THUMBS = path.join(OUT, 'thumbs');
const JSON_PATH = path.join(OUT, 'photos.json');

const MAX_SIDE = 1600;
const THUMB_SIDE = 480;
const EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.tif', '.tiff']);

/** Photo ids go into share codes, so keep them short and stable. */
function slugify(name) {
  return name
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 20).replace(/-+$/, '') || 'photo';
}

function titleFrom(name) {
  const t = name.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

async function main() {
  await fs.mkdir(THUMBS, { recursive: true });
  let existing = [];
  try { existing = JSON.parse(await fs.readFile(JSON_PATH, 'utf8')).photos || []; } catch {}
  const bySource = new Map(existing.filter((p) => p.source).map((p) => [p.source, p]));

  const files = (await fs.readdir(SRC))
    .filter((f) => !f.startsWith('.') && EXTS.has(path.extname(f).toLowerCase()))
    .sort((a, b) => a.localeCompare(b));
  if (!files.length && !ALLOW_EMPTY) {
    console.log(`No photos found in ${SRC}. Leaving the site's photos as they are.`);
    return;
  }

  const usedIds = new Set();
  const out = [];
  for (const file of files) {
    const base = path.basename(file, path.extname(file));
    const prev = bySource.get(file);
    let id = prev?.id || slugify(base);
    if (usedIds.has(id)) { let n = 2; while (usedIds.has(`${id}-${n}`)) n++; id = `${id}-${n}`; }
    usedIds.add(id);

    try {
      const input = sharp(path.join(SRC, file), { failOn: 'none' }).rotate(); // rotate() = apply EXIF orientation
      const big = await input.clone()
        .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80, mozjpeg: true }) // sharp writes no metadata unless asked
        .toBuffer({ resolveWithObject: true });
      const thumb = await input.clone()
        .resize({ width: THUMB_SIDE, height: THUMB_SIDE, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 72, mozjpeg: true })
        .toBuffer();
      await fs.writeFile(path.join(OUT, `${id}.jpg`), big.data);
      await fs.writeFile(path.join(THUMBS, `${id}.jpg`), thumb);
      // ?v= changes when the picture changes, so devices fetch the new copy
      const v = crypto.createHash('sha1').update(big.data).digest('hex').slice(0, 8);
      out.push({
        id,
        title: prev?.title ?? titleFrom(base),
        caption: prev?.caption ?? '',
        file: `${id}.jpg?v=${v}`,
        thumb: `thumbs/${id}.jpg?v=${v}`,
        width: big.info.width,
        height: big.info.height,
        source: file,
      });
      console.log(`✓ ${file} → ${id}.jpg (${big.info.width}×${big.info.height}, ${Math.round(big.data.length / 1024)} KB)`);
    } catch (e) {
      const heic = /\.hei[cf]$/i.test(file);
      console.warn(`✗ ${file}: ${heic ? 'HEIC could not be read here. In Photos, export it as JPEG ("Most Compatible") and try again.' : e.message}`);
    }
  }

  if (!out.length && files.length) {
    console.log('\nNone of the photos could be read. Leaving the site\'s photos as they are.');
    process.exitCode = 1;
    return;
  }

  // keep the order of existing entries (so you can reorder photos.json by hand), new ones at the end
  const order = new Map(existing.map((p, i) => [p.id, i]));
  out.sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));

  // remove outputs whose source is gone
  const keep = new Set(out.map((p) => `${p.id}.jpg`));
  for (const dir of [OUT, THUMBS]) {
    for (const f of await fs.readdir(dir)) {
      if (f.endsWith('.jpg') && !keep.has(f)) {
        await fs.unlink(path.join(dir, f));
        console.log(`– removed ${path.relative(root, path.join(dir, f))} (its original is gone)`);
      }
    }
  }

  await fs.writeFile(JSON_PATH, JSON.stringify({ photos: out }, null, 2) + '\n');
  console.log(`\nWrote ${path.relative(root, JSON_PATH)} with ${out.length} photo(s).`);
}

main().catch((e) => { console.error(e); process.exit(1); });
