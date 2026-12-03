// Renders PWA PNG icons from the logo with ffmpeg (librsvg). Run once: `npm run icons`.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const out = path.resolve(import.meta.dirname, '../web/public');
const logo = fs.readFileSync(path.join(out, 'favicon.svg'), 'utf8').trim().replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ba-icons-'));

function icon(name, size, scale, radius) {
  const inner = 64 * scale;
  const off = (64 - inner) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
  <defs><radialGradient id="bg" cx="0.3" cy="0.2" r="1"><stop offset="0" stop-color="#2e1c45"/><stop offset="1" stop-color="#0f0b17"/></radialGradient></defs>
  <rect width="64" height="64" rx="${radius}" fill="url(#bg)"/>
  <g transform="translate(${off} ${off}) scale(${scale})">${logo}</g></svg>`;
  const src = path.join(tmp, `${name}.svg`);
  fs.writeFileSync(src, svg);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-vf', `scale=${size}:${size}`, path.join(out, `${name}.png`)]);
}

icon('pwa-192', 192, 0.72, 14);
icon('pwa-512', 512, 0.72, 14);
icon('pwa-maskable-512', 512, 0.6, 0);
icon('apple-touch-icon', 180, 0.68, 0);
fs.rmSync(tmp, { recursive: true, force: true });
console.log('Icons written to', out);
