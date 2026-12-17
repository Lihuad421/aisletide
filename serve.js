import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const port = Number(process.env.PORT || 7452);
const allowed = [
  'index.html',
  'warehouse.css',
  'map.js',
  'mark.svg',
  'floor.js',
  'console.js',
  'panels.js',
  'movement.js',
  'dispatch.js',
  'engine.js',
  'manifest.js',
  'postmortem.js',
  'experiments.js',
  'worker.js',
];
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
createServer((req, res) => {
  const path = req.url.slice(1).split('?')[0] || 'index.html';
  if (!allowed.includes(path) || req.method !== 'GET') {
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, {
    'Content-Type': types[path.split('.').pop()] + '; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(readFileSync(new URL(path, import.meta.url)));
}).listen(port, '127.0.0.1', () => console.log('AisleTide · http://127.0.0.1:' + port + '/'));
