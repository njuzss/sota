import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { openDatabase } from './sqlite.mjs';
import { handleRequest } from './server.mjs';

const port = Number(process.env.TOPIC_RADAR_PORT ?? 8789);
const data = new URL('../data/', import.meta.url);
mkdirSync(data, { recursive: true, mode: 0o700 });
const types = new Map([['/', ['index.html', 'text/html']], ['/ui.js', ['ui.js', 'text/javascript']], ['/style.css', ['style.css', 'text/css']]]);
const env = {
  ...process.env,
  ADMIN_TOKEN: process.env.ADMIN_TOKEN || 'local-radar',
  DB: openDatabase(new URL('radar.sqlite', data)),
  ASSETS: {
    async fetch(request) {
      const asset = types.get(new URL(request.url).pathname);
      if (!asset || request.method !== 'GET') return new Response('Not found', { status: 404 });
      return new Response(readFileSync(new URL('../web/' + asset[0], import.meta.url)), {
        headers: { 'Content-Type': asset[1] + '; charset=utf-8', 'Referrer-Policy': 'no-referrer' },
      });
    },
  },
};

const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://127.0.0.1:' + port);
    const expected = ['127.0.0.1:' + port, 'localhost:' + port];
    if (!expected.includes(req.headers.host) || path.origin !== 'http://127.0.0.1:' + port) {
      res.writeHead(421).end();
      return;
    }
    const payload = ['GET', 'HEAD'].includes(req.method) ? {} : { body: Readable.toWeb(req), duplex: 'half' };
    const request = new Request(path, { method: req.method, headers: req.headers, ...payload });
    const response = await handleRequest(request, env, { waitUntil(pending) { void pending; } });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(res);
    else res.end();
  } catch {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

server.listen(port, '127.0.0.1', () => console.log('Topic Radar http://127.0.0.1:' + port));
server.on('close', () => env.DB.close());
