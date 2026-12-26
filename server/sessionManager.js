import crypto from 'node:crypto';

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // Excludes ambiguous 0/O/1/I
const ALLOWED_EXPIRY_MINUTES = [15, 60, 360, 1440]; // 15m, 1h, 6h, 24h
const DEFAULT_EXPIRY_MINUTES = 60;
const MAX_TEXT_HISTORY = 50;
const MAX_TEXT_LENGTH = 200_000; // 200 KB per text snippet

export function normalizeCode(code = '') {
  return String(code).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function formatCode(raw) {
  const clean = normalizeCode(raw);
  if (clean.length === 6) {
    return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  }
  return clean;
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function generateId(bytes = 9) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function generateToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function generateShortCode(existingCodes) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const bytes = crypto.randomBytes(6);
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    if (!existingCodes.has(code)) {
      return code;
    }
  }
  throw new Error('Failed to generate unique join code');
}

export class SessionManager {
  constructor({ onExpire } = {}) {
    this.sessions = new Map();
    this.codeToSessionId = new Map();
    this.onExpire = onExpire || (() => {});
    this.sweepTimer = setInterval(() => this.sweepExpired(), 30_000);
    if (this.sweepTimer.unref) this.sweepTimer.unref();
  }

  createSession({ expiryMinutes = DEFAULT_EXPIRY_MINUTES, hostName = '' } = {}) {
    const mins = ALLOWED_EXPIRY_MINUTES.includes(Number(expiryMinutes))
      ? Number(expiryMinutes)
      : DEFAULT_EXPIRY_MINUTES;
    const id = generateId(9); // 12 URL-safe chars
    const token = generateToken();
    const rawCode = generateShortCode(this.codeToSessionId);
    const now = Date.now();
    const session = {
      id,
      token,
      code: rawCode,
      formattedCode: formatCode(rawCode),
      createdAt: now,
      expiresAt: now + mins * 60_000,
      expiryMinutes: mins,
      hostName: String(hostName || '').slice(0, 80),
      hostPeerId: null,
      peers: new Map(), // peerId -> { peerId, name, deviceType, browser, os, isHost, joinedAt }
      relayFiles: new Map(), // fileId -> metadata
      texts: [] // recent shared text items
    };
    this.sessions.set(id, session);
    this.codeToSessionId.set(rawCode, id);
    return session;
  }

  getSession(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    if (Date.now() > session.expiresAt) {
      this.endSession(sessionId, 'expired');
      return null;
    }
    return session;
  }

  verifySession(sessionId, token) {
    const session = this.getSession(sessionId);
    if (!session) return null;
    if (!safeEqual(session.token, token)) return null;
    return session;
  }

  findByCode(code) {
    const clean = normalizeCode(code);
    if (!clean) return null;
    const sessionId = this.codeToSessionId.get(clean);
    if (!sessionId) return null;
    return this.getSession(sessionId);
  }

  addPeer(sessionId, peerInfo) {
    const session = this.getSession(sessionId);
    if (!session) return null;
    const isHost = Boolean(peerInfo.isHost) || !session.hostPeerId;
    if (isHost && !session.hostPeerId) {
      session.hostPeerId = peerInfo.peerId;
    }
    const peer = {
      peerId: peerInfo.peerId,
      name: String(peerInfo.name || 'Device').slice(0, 64),
      deviceType: ['phone', 'tablet', 'desktop'].includes(peerInfo.deviceType)
        ? peerInfo.deviceType
        : 'desktop',
      browser: String(peerInfo.browser || 'Browser').slice(0, 40),
      os: String(peerInfo.os || '').slice(0, 40),
      isHost: session.hostPeerId === peerInfo.peerId,
      joinedAt: Date.now()
    };
    session.peers.set(peer.peerId, peer);
    return peer;
  }

  removePeer(sessionId, peerId) {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.peers.delete(peerId);
    if (session.hostPeerId === peerId) {
      const next = session.peers.values().next().value;
      if (next) {
        session.hostPeerId = next.peerId;
        next.isHost = true;
      } else {
        session.hostPeerId = null;
      }
    }
  }

  updatePeerName(sessionId, peerId, name) {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    const peer = session.peers.get(peerId);
    if (!peer) return null;
    peer.name = String(name || peer.name).slice(0, 64);
    return peer;
  }

  addTextItem(sessionId, item) {
    const session = this.getSession(sessionId);
    if (!session) return null;
    const content = String(item.content || '').slice(0, MAX_TEXT_LENGTH);
    if (!content.trim()) return null;
    const kind = ['text', 'link', 'code'].includes(item.kind) ? item.kind : 'text';
    const textItem = {
      id: item.id || generateId(8),
      kind,
      title: String(item.title || '').slice(0, 120),
      language: String(item.language || '').slice(0, 32),
      content,
      fromPeerId: item.fromPeerId || null,
      fromName: String(item.fromName || 'Device').slice(0, 64),
      createdAt: Date.now()
    };
    session.texts.unshift(textItem);
    if (session.texts.length > MAX_TEXT_HISTORY) {
      session.texts.length = MAX_TEXT_HISTORY;
    }
    return textItem;
  }

  endSession(sessionId, reason = 'ended') {
    const session = this.sessions.get(sessionId);
    if (!session) return false;
    this.sessions.delete(sessionId);
    this.codeToSessionId.delete(session.code);
    try {
      this.onExpire(sessionId, reason, session);
    } catch {
      // ignore callback error during cleanup
    }
    return true;
  }

  sweepExpired() {
    const now = Date.now();
    for (const [id, session] of this.sessions.entries()) {
      if (now > session.expiresAt) {
        this.endSession(id, 'expired');
      }
    }
  }

  serializeSession(session, includeToken = false) {
    const data = {
      id: session.id,
      code: session.code,
      formattedCode: session.formattedCode,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      expiryMinutes: session.expiryMinutes,
      hostName: session.hostName,
      hostPeerId: session.hostPeerId,
      peers: Array.from(session.peers.values()),
      relayFiles: Array.from(session.relayFiles.values())
        .filter((f) => f.status === 'ready')
        .map((f) => ({
          fileId: f.fileId,
          name: f.name,
          size: f.size,
          mimeType: f.mimeType,
          fromPeerId: f.fromPeerId,
          fromName: f.fromName,
          toPeerId: f.toPeerId,
          checksum: f.checksum || null,
          createdAt: f.createdAt
        })),
      texts: session.texts
    };
    if (includeToken) {
      data.token = session.token;
    }
    return data;
  }

  getStats() {
    let totalPeers = 0;
    for (const s of this.sessions.values()) totalPeers += s.peers.size;
    return {
      activeSessions: this.sessions.size,
      activePeers: totalPeers
    };
  }

  destroy() {
    clearInterval(this.sweepTimer);
  }
}
