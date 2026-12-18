const http = require('node:http');
const { timingSafeEqual } = require('node:crypto');

const PORT = 47831;
const MAX_BODY_BYTES = 8 * 1024 * 1024;

function safeTokenMatch(header, token) {
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(header.slice(7));
  const expected = Buffer.from(token);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function createCaptureServer({ token, appearance, onCapture }) {
  const server = http.createServer((req, res) => {
    const origin = req.headers.origin || '';
    const isExtensionOrigin = origin.startsWith('chrome-extension://');
    if (isExtensionOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method === 'OPTIONS') {
      if (!isExtensionOrigin) {
        res.writeHead(403);
        return res.end();
      }
      res.writeHead(204);
      return res.end();
    }

    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ ok: true, app: 'awe' }));
    }

    if (req.method === 'GET' && req.url === '/appearance') {
      if (!safeTokenMatch(req.headers.authorization, token)) {
        res.writeHead(401);
        return res.end('{}');
      }
      return res.end(JSON.stringify(appearance()));
    }
    if (req.method !== 'POST' || req.url !== '/capture') {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ error: 'Not found' }));
    }

    if (!safeTokenMatch(req.headers.authorization, token)) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(
        JSON.stringify({ error: 'Unauthorized. Check the awe extension connection token.' }),
      );
    }

    const chunks = [];
    let totalBytes = 0;
    let rejected = false;
    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        rejected = true;
        res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Capture is too large (8 MB maximum).' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (rejected) return;
      try {
        const payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (typeof payload.content !== 'string' || !payload.content.trim()) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          return res.end(JSON.stringify({ error: 'Capture content is empty.' }));
        }
        const saved = onCapture(payload);
        res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            ok: true,
            duplicate: !!saved.duplicate,
            appearance: appearance(),
            id: saved.id,
            title: saved.title,
          }),
        );
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.message || 'Could not save capture.' }));
      }
    });
  });

  server.on('error', (error) => console.error('awe local capture server:', error.message));
  server.listen(PORT, '127.0.0.1');
  return { server, port: PORT };
}

module.exports = { createCaptureServer, PORT };
