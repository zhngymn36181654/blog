'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');

const PUBLIC_DIR = path.resolve(__dirname, 'public');
const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject',
  '.pdf': 'application/pdf',
  '.wasm': 'application/wasm',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

function getCacheControl(ext) {
  if (ext === '.html' || ext === '.json' || ext === '.xml') {
    return 'public, max-age=300';
  }
  return 'public, max-age=86400';
}

function sendFile(res, filePath, statusCode, isHead) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.stat(filePath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(isHead ? undefined : 'Not Found');
      return;
    }

    res.writeHead(statusCode, {
      'Content-Type': contentType,
      'Content-Length': stats.size,
      'Cache-Control': getCacheControl(ext),
      'X-Content-Type-Options': 'nosniff',
    });

    if (isHead) {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end('Internal Server Error');
    });
    stream.pipe(res);
  });
}

function sendNotFound(res, isHead) {
  const notFoundPage = path.join(PUBLIC_DIR, '404.html');
  fs.access(notFoundPage, fs.constants.R_OK, (err) => {
    if (!err) {
      sendFile(res, notFoundPage, 404, isHead);
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(isHead ? undefined : 'Not Found');
    }
  });
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, {
      'Content-Type': 'text/plain; charset=utf-8',
      Allow: 'GET, HEAD',
    });
    res.end('Method Not Allowed');
    return;
  }

  const isHead = req.method === 'HEAD';
  const rawUrl = req.url || '/';
  const queryIndex = rawUrl.indexOf('?');
  const rawPathname = queryIndex >= 0 ? rawUrl.slice(0, queryIndex) : rawUrl;
  const rawQuery = queryIndex >= 0 ? rawUrl.slice(queryIndex) : '';

  let decodedPathname;
  try {
    decodedPathname = decodeURIComponent(rawPathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(isHead ? undefined : 'Bad Request');
    return;
  }

  const normalized = path.posix.normalize(decodedPathname);
  const relativePath = normalized.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, relativePath);

  if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(isHead ? undefined : 'Forbidden');
    return;
  }

  fs.stat(resolved, (err, stats) => {
    if (err) {
      sendNotFound(res, isHead);
      return;
    }

    if (stats.isDirectory()) {
      if (!rawPathname.endsWith('/')) {
        res.writeHead(301, { Location: `${rawPathname}/${rawQuery}` });
        res.end();
        return;
      }
      const indexFile = path.join(resolved, 'index.html');
      fs.access(indexFile, fs.constants.R_OK, (idxErr) => {
        if (idxErr) {
          sendNotFound(res, isHead);
          return;
        }
        sendFile(res, indexFile, 200, isHead);
      });
      return;
    }

    sendFile(res, resolved, 200, isHead);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Static blog server listening on http://${HOST}:${PORT}`);
});

function shutdown() {
  server.close(() => process.exit(0));
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
