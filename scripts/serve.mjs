// Local static server that mimics GitHub Pages: site under /opus55-wait/,
// gzip, 404.html fallback. Usage: node scripts/serve.mjs [port]
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';

const PORT = Number(process.argv[2] || process.env.PORT || 4173);
const BASE = '/opus55-wait/';
const ROOT = new URL('../dist/', import.meta.url).pathname;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.ico': 'image/x-icon',
};

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/' || url.pathname === '/opus55-wait') {
    res.writeHead(301, { Location: BASE });
    return res.end();
  }
  let file = null;
  if (url.pathname.startsWith(BASE)) {
    let p = '';
    try {
      p = normalize(decodeURIComponent(url.pathname.slice(BASE.length)));
    } catch {
      p = '\0';
    }
    if (p.startsWith('..')) p = '';
    file = join(ROOT, p);
    try {
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    } catch {
      file = null;
    }
  }
  let status = 200;
  let body;
  try {
    body = await readFile(file);
  } catch {
    status = 404;
    file = join(ROOT, '404.html');
    body = await readFile(file).catch(() => Buffer.from('not found'));
  }
  const type = TYPES[extname(file)] || 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Cache-Control': 'max-age=600' };
  if (/gzip/.test(req.headers['accept-encoding'] || '') && /text|javascript|json|svg|xml|manifest/.test(type)) {
    body = gzipSync(body);
    headers['Content-Encoding'] = 'gzip';
  }
  res.writeHead(status, headers);
  res.end(body);
}).listen(PORT, () => console.log(`http://localhost:${PORT}${BASE}`));
