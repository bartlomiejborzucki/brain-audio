// Precompresses build output (brotli + gzip) so @fastify/static can serve it with zero CPU per request.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = path.resolve(process.argv[2] ?? 'dist/web');
const EXT = new Set(['.js', '.css', '.html', '.svg', '.json', '.webmanifest', '.txt', '.mjs']);
let count = 0;
let saved = 0;

function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(file);
    else if (EXT.has(path.extname(ent.name))) compress(file);
  }
}

function compress(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 512) return;
  const br = zlib.brotliCompressSync(buf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length },
  });
  const gz = zlib.gzipSync(buf, { level: 9 });
  if (br.length < buf.length) fs.writeFileSync(`${file}.br`, br);
  if (gz.length < buf.length) fs.writeFileSync(`${file}.gz`, gz);
  count++;
  saved += buf.length - br.length;
}

walk(root);
console.log(`Precompressed ${count} files in ${root} (brotli saves ${(saved / 1024).toFixed(0)} KB)`);
