#!/usr/bin/env node
// Makes the home-screen icons in public/icons/ from the SVG below. Run: npm run icons
import sharp from 'sharp';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
// A single jigsaw piece on a warm background (fills the square so it works as a maskable icon).
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#b5461f"/>
  <path fill="#fbf5ec" d="M150 160h70c-14-20-16-62 36-62s50 42 36 62h70v70c20-14 62-16 62 36s-42 50-62 36v70h-70c14 20 16 62-36 62s-50-42-36-62h-70v-70c-20 14-62 16-62-36s42-50 62-36z"/>
</svg>`;
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(path.join(out, name));
  console.log('✓', name);
}
