import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { SessionManager } from './sessionManager.js';
import {
  FileStore,
  DEFAULT_MAX_RELAY_FILE_SIZE,
  DEFAULT_RELAY_CHUNK_SIZE,
  MAX_CHUNK_UPLOAD_SIZE
} from './fileStore.js';
import { attachSignalingServer } from './signaling.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const TEMP_DIR = process.env.TEMP_UPLOAD_DIR || path.join(ROOT_DIR, 'data', 'temp-relay');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const app = express();
app.disable('x-powered-by');

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  next();
});

// Lightweight API request logger (excludes query tokens and request bodies)
app.use('/api', (req, res, next) => {
  res.on('finish', () => {
    console.log(`[api] ${req.method} ${req.path} -> ${res.statusCode}`);
  });
  next();
});

// Simple in-memory rate limiter for session creation & short-code join
const rateBuckets = new Map();
function rateLimit(keyPrefix, maxHits, windowMs) {
  return (req, res, next) => {
    const ip = req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    let bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      rateBuckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > maxHits) {
      res.status(429).json({ error: 'Too many requests, please wait a moment.' });
      return;
    }
    next();
  };
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets.entries()) {
    if (now > v.resetAt) rateBuckets.delete(k);
  }
}, 60_000).unref?.();

const fileStore = new FileStore(TEMP_DIR);
await fileStore.init();

let signaling = null;
const sessionManager = new SessionManager({
  onExpire: (sessionId, reason) => {
    fileStore.deleteSessionFiles(sessionId).catch(() => {});
    if (signaling) {
      signaling.closeSessionSockets(sessionId, reason);
    }
  }
});

// Build ICE server list from env (STUN defaults + optional TURN server for restrictive NATs)
function getIceServers() {
  const servers = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: ['stun:stun.cloudflare.com:3478'] }
  ];
  if (process.env.TURN_URLS) {
    const turnEntry = {
      urls: process.env.TURN_URLS.split(',').map((u) => u.trim()).filter(Boolean)
    };
    if (process.env.TURN_USERNAME) turnEntry.username = process.env.TURN_USERNAME;
    if (process.env.TURN_CREDENTIAL) turnEntry.credential = process.env.TURN_CREDENTIAL;
    servers.push(turnEntry);
  }
  return servers;
}

// Parse JSON for normal API endpoints
app.use('/api', (req, res, next) => {
  if (req.method === 'PUT' && req.path.includes('/chunk/')) {
    return next();
  }
  express.json({ limit: '1mb' })(req, res, next);
});

function extractToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  if (req.headers['x-session-token']) return String(req.headers['x-session-token']).trim();
  if (req.query.token) return String(req.query.token).trim();
  return '';
}

function requireSession(req, res, next) {
  const session = sessionManager.verifySession(req.params.id, extractToken(req));
  if (!session) {
    res.status(403).json({ error: 'Session expired, ended, or unauthorized' });
    return;
  }
  req.sessionObj = session;
  next();
}

// --- API Routes ---
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    app: 'memo share',
    uptimeSec: Math.round(process.uptime()),
    ...sessionManager.getStats()
  });
});

app.get('/api/config', (req, res) => {
  res.json({
    appName: 'memo share',
    iceServers: getIceServers(),
    maxRelayFileSize: DEFAULT_MAX_RELAY_FILE_SIZE,
    relayChunkSize: DEFAULT_RELAY_CHUNK_SIZE,
    webrtcChunkSize: 64 * 1024,
    hasTurnConfigured: Boolean(process.env.TURN_URLS)
  });
});

// Create a new sharing session
app.post('/api/sessions', rateLimit('create', 60, 60_000), (req, res) => {
  const { expiryMinutes, hostName } = req.body || {};
  const session = sessionManager.createSession({ expiryMinutes, hostName });
  res.status(201).json({
    session: sessionManager.serializeSession(session, true)
  });
});

// Join an existing session using short code (rate limited)
app.post('/api/sessions/join', rateLimit('join', 25, 60_000), (req, res) => {
  const { code } = req.body || {};
  const session = sessionManager.findByCode(code);
  if (!session) {
    res.status(404).json({ error: 'Session code not found or expired' });
    return;
  }
  res.json({
    session: sessionManager.serializeSession(session, true)
  });
});

// Get session details (token required)
app.get('/api/sessions/:id', requireSession, (req, res) => {
  res.json({
    session: sessionManager.serializeSession(req.sessionObj, false)
  });
});

// End session immediately (token required)
app.delete('/api/sessions/:id', requireSession, async (req, res) => {
  const id = req.sessionObj.id;
  sessionManager.endSession(id, 'ended-by-user');
  await fileStore.deleteSessionFiles(id);
  res.json({ ok: true, ended: true });
});

// --- Chunked Secure Relay Fallback ---
app.post('/api/sessions/:id/files/init', requireSession, async (req, res) => {
  try {
    const record = await fileStore.initUpload(req.sessionObj, req.body || {});
    res.status(201).json({
      fileId: record.fileId,
      name: record.name,
      size: record.size,
      mimeType: record.mimeType,
      totalChunks: record.totalChunks,
      chunkSize: DEFAULT_RELAY_CHUNK_SIZE
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put(
  '/api/sessions/:id/files/:fileId/chunk/:index',
  requireSession,
  express.raw({ type: '*/*', limit: MAX_CHUNK_UPLOAD_SIZE }),
  async (req, res) => {
    try {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const progress = await fileStore.saveChunk(req.sessionObj, req.params.fileId, req.params.index, buf);
      res.json(progress);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }
);

app.post('/api/sessions/:id/files/:fileId/complete', requireSession, async (req, res) => {
  try {
    const record = await fileStore.completeUpload(req.sessionObj, req.params.fileId);
    const meta = {
      fileId: record.fileId,
      name: record.name,
      size: record.size,
      mimeType: record.mimeType,
      fromPeerId: record.fromPeerId,
      fromName: record.fromName,
      toPeerId: record.toPeerId,
      sha256: record.sha256,
      createdAt: record.createdAt,
      downloadUrl: `/api/sessions/${req.sessionObj.id}/files/${record.fileId}/download?token=${encodeURIComponent(req.sessionObj.token)}`
    };
    const publicMeta = { ...meta };
    delete publicMeta.downloadUrl;

    if (signaling) {
      const payload = { type: 'relay-file-ready', file: publicMeta };
      if (record.toPeerId) {
        const delivered = signaling.sendToPeer(req.sessionObj.id, record.toPeerId, payload);
        if (!delivered) {
          signaling.broadcastToSession(req.sessionObj.id, payload, record.fromPeerId);
        }
      } else {
        signaling.broadcastToSession(req.sessionObj.id, payload, record.fromPeerId);
      }
    }

    res.json({ ok: true, file: publicMeta });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/sessions/:id/files/:fileId/download', requireSession, async (req, res) => {
  await fileStore.streamFileDownload(req, res, req.sessionObj, req.params.fileId);
});

app.delete('/api/sessions/:id/files/:fileId', requireSession, async (req, res) => {
  await fileStore.deleteFile(req.sessionObj, req.params.fileId);
  if (signaling) {
    signaling.broadcastToSession(req.sessionObj.id, {
      type: 'relay-file-removed',
      fileId: req.params.fileId
    });
  }
  res.json({ ok: true });
});

// Share text/link/code via HTTP (fallback when WS is briefly disconnected)
app.post('/api/sessions/:id/texts', requireSession, (req, res) => {
  const item = sessionManager.addTextItem(req.sessionObj.id, req.body || {});
  if (!item) {
    res.status(400).json({ error: 'Text content is empty' });
    return;
  }
  if (signaling) {
    signaling.broadcastToSession(req.sessionObj.id, {
      type: 'text-shared',
      item
    });
  }
  res.status(201).json({ item });
});

// --- Static PWA & SPA Serving ---
if (fs.existsSync(DIST_DIR)) {
  app.use(
    express.static(DIST_DIR, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('sw.js') || filePath.endsWith('manifest.json') || filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      }
    })
  );

  // SPA fallback for all non-API routes (e.g. /s/:id, /web-share, /send, /receive, /history, /settings)
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.send('memo share API server running. Build frontend with "npm run build" or run Vite dev server.');
  });
}

// Optional native HTTPS when cert/key paths are configured
let server;
if (process.env.SSL_CERT_PATH && process.env.SSL_KEY_PATH) {
  server = https.createServer(
    {
      cert: fs.readFileSync(process.env.SSL_CERT_PATH),
      key: fs.readFileSync(process.env.SSL_KEY_PATH)
    },
    app
  );
} else {
  server = http.createServer(app);
}

signaling = attachSignalingServer(server, sessionManager);

server.listen(PORT, HOST, () => {
  const proto = server instanceof https.Server ? 'https' : 'http';
  console.log(`memo share server listening on ${proto}://${HOST}:${PORT}`);
});

function shutdown() {
  sessionManager.destroy();
  signaling.destroy();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref?.();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
