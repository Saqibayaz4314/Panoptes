import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const page = readFileSync(new URL('./index.html', import.meta.url));
export function preview() {
  return createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/') return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
      'Cache-Control': 'no-store',
    });
    res.end(page);
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  preview().listen(4173, '127.0.0.1', () => console.log('Read-only demo at http://127.0.0.1:4173'));
}
