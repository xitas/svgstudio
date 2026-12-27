'use strict';

// Serves the repository at /svgstudio/, the path it has on GitHub Pages.
// Usage: node tools/serve.js [port]
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.join(__dirname, '..');
const BASE = '/svgstudio/';
const HOST = '127.0.0.1';
const DEFAULT_PORT = 8517;

const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

// Maps a raw request path to { status, file, location }. Works on the raw path
// because URL parsing would silently resolve "..".
function resolve(root, rawPath) {
  let urlPath;
  try {
    urlPath = decodeURIComponent(rawPath);
  } catch {
    return { status: 400 };
  }
  if (urlPath === '/' || urlPath === BASE.slice(0, -1)) return { status: 302, location: BASE };
  if (!urlPath.startsWith(BASE)) return { status: 404 };

  const relative = urlPath.slice(BASE.length);
  // Backslashes and colons have special meaning in Windows paths.
  if (/[\\:\0]/.test(relative)) return { status: 400 };
  const segments = relative.split('/');
  if (segments.some((segment) => segment.startsWith('.'))) return { status: 403 };

  const wantsDirectory = segments.at(-1) === '';
  if (wantsDirectory) segments.pop();
  if (segments.includes('')) return { status: 404 };

  try {
    // The real path has the names as stored on disk, so comparing it with the
    // request makes case matter on Windows and macOS, as it does on Pages. It
    // also refuses links that lead elsewhere.
    const realRoot = fs.realpathSync.native(root);
    let file = fs.realpathSync.native(path.join(realRoot, ...segments));
    if (path.relative(realRoot, file) !== segments.join(path.sep)) return { status: 404 };

    const isDirectory = fs.statSync(file).isDirectory();
    if (isDirectory && !wantsDirectory) return { status: 302, location: `${rawPath}/` };
    if (!isDirectory && wantsDirectory) return { status: 404 };
    if (isDirectory) file = path.join(file, 'index.html');
    return fs.statSync(file).isFile() ? { status: 200, file } : { status: 404 };
  } catch {
    return { status: 404 };
  }
}

// With `likePages`, files are compressed and may be cached for a while, as on
// GitHub Pages, for measuring how long the page takes to load.
function createServer(root = ROOT, { likePages = false } = {}) {
  return http.createServer((request, response) => {
    const send = (status, headers = {}) => {
      response.writeHead(status, {
        'Cache-Control': 'no-store',
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        ...headers,
      });
    };

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      send(405, { Allow: 'GET, HEAD' });
      response.end('405\n');
      return;
    }

    const { status, file, location } = resolve(root, request.url.split('?')[0]);
    if (status !== 200) {
      send(status, location ? { Location: location } : {});
      response.end(`${status}\n`);
      return;
    }

    fs.readFile(file, (error, body) => {
      if (error) {
        send(500);
        response.end('500\n');
        return;
      }
      const compress = likePages && !file.endsWith('.png');
      const content = compress ? zlib.gzipSync(body) : body;
      send(200, {
        'Content-Length': content.length,
        'Content-Type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        ...(likePages && { 'Cache-Control': 'max-age=600' }),
        ...(compress && { 'Content-Encoding': 'gzip' }),
      });
      response.end(request.method === 'HEAD' ? undefined : content);
    });
  });
}

// Starts listening and resolves with the page's address. Port 0 picks a free one.
function listen(server, port = 0) {
  return new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => resolvePromise(`http://${HOST}:${server.address().port}${BASE}`));
  });
}

module.exports = { createServer, listen, DEFAULT_PORT };

if (require.main === module) {
  const port = Number(process.argv[2] ?? DEFAULT_PORT);
  listen(createServer(), port).then(
    (url) => console.log(`Serving ${url}`),
    (error) => {
      console.error(error.code === 'EADDRINUSE' ? `Port ${port} is in use. Try: node tools/serve.js ${port + 1}` : error.message);
      process.exitCode = 1;
    },
  );
}
