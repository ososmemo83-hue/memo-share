import { WebSocketServer, WebSocket } from 'ws';
import crypto from 'node:crypto';

export function attachSignalingServer(httpServer, sessionManager) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: 512 * 1024 });
  // Map<sessionId, Map<peerId, WebSocket>>
  const rooms = new Map();

  function getRoom(sessionId) {
    let room = rooms.get(sessionId);
    if (!room) {
      room = new Map();
      rooms.set(sessionId, room);
    }
    return room;
  }

  function sendJson(ws, payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function broadcastToSession(sessionId, payload, excludePeerId = null) {
    const room = rooms.get(sessionId);
    if (!room) return;
    const text = JSON.stringify(payload);
    for (const [peerId, client] of room.entries()) {
      if (excludePeerId && peerId === excludePeerId) continue;
      if (client.readyState === WebSocket.OPEN) {
        client.send(text);
      }
    }
  }

  function sendToPeer(sessionId, targetPeerId, payload) {
    const room = rooms.get(sessionId);
    if (!room) return false;
    const client = room.get(targetPeerId);
    if (client && client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  function closeSessionSockets(sessionId, reason = 'ended') {
    const room = rooms.get(sessionId);
    if (!room) return;
    const msg = JSON.stringify({ type: 'session-ended', reason });
    for (const client of room.values()) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
      client.close(4000, reason);
    }
    rooms.delete(sessionId);
  }

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const sessionId = url.searchParams.get('sessionId') || '';
    const token = url.searchParams.get('token') || '';
    const peerId = (url.searchParams.get('peerId') || crypto.randomBytes(6).toString('hex')).slice(0, 48);
    const name = url.searchParams.get('name') || 'Device';
    const deviceType = url.searchParams.get('deviceType') || 'desktop';
    const browser = url.searchParams.get('browser') || 'Browser';
    const os = url.searchParams.get('os') || '';
    const isHost = url.searchParams.get('host') === '1';

    const session = sessionManager.verifySession(sessionId, token);
    if (!session) {
      sendJson(ws, { type: 'error', code: 'INVALID_SESSION', message: 'Session expired or invalid token' });
      ws.close(4001, 'Invalid session');
      return;
    }

    ws.isAlive = true;
    ws.sessionId = sessionId;
    ws.peerId = peerId;

    const room = getRoom(sessionId);
    // Replace existing socket for the same peerId cleanly
    const existing = room.get(peerId);
    if (existing && existing !== ws) {
      existing.close(4002, 'Replaced');
    }
    room.set(peerId, ws);

    const peer = sessionManager.addPeer(sessionId, {
      peerId,
      name,
      deviceType,
      browser,
      os,
      isHost
    });

    // Send initial welcome + current session state
    sendJson(ws, {
      type: 'welcome',
      peerId,
      peer,
      session: sessionManager.serializeSession(session, false)
    });

    // Notify everyone else
    broadcastToSession(
      sessionId,
      {
        type: 'peer-joined',
        peer,
        peers: Array.from(session.peers.values())
      },
      peerId
    );

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      const activeSession = sessionManager.verifySession(sessionId, token);
      if (!activeSession) {
        sendJson(ws, { type: 'session-ended', reason: 'expired' });
        ws.close(4000, 'expired');
        return;
      }

      switch (msg.type) {
        case 'ping':
          sendJson(ws, { type: 'pong', ts: Date.now() });
          break;

        case 'rename-peer': {
          const updated = sessionManager.updatePeerName(sessionId, peerId, msg.name);
          if (updated) {
            broadcastToSession(sessionId, {
              type: 'peer-updated',
              peer: updated,
              peers: Array.from(activeSession.peers.values())
            });
          }
          break;
        }

        // Direct WebRTC signaling
        case 'webrtc-offer':
        case 'webrtc-answer':
        case 'webrtc-ice':
        case 'webrtc-restart': {
          if (!msg.toPeerId) break;
          sendToPeer(sessionId, msg.toPeerId, {
            ...msg,
            fromPeerId: peerId
          });
          break;
        }

        // Transfer negotiation & control messages
        case 'transfer-offer':
        case 'transfer-accept':
        case 'transfer-reject':
        case 'transfer-cancel':
        case 'transfer-progress':
        case 'transfer-complete': {
          const payload = {
            ...msg,
            fromPeerId: peerId,
            fromName: peer?.name || 'Device'
          };
          if (msg.toPeerId) {
            sendToPeer(sessionId, msg.toPeerId, payload);
          } else {
            broadcastToSession(sessionId, payload, peerId);
          }
          break;
        }

        // Instant text / link / code share
        case 'text-share': {
          const item = sessionManager.addTextItem(sessionId, {
            id: msg.id,
            kind: msg.kind,
            title: msg.title,
            language: msg.language,
            content: msg.content,
            fromPeerId: peerId,
            fromName: peer?.name || 'Device'
          });
          if (item) {
            broadcastToSession(sessionId, {
              type: 'text-shared',
              item
            });
          }
          break;
        }

        case 'end-session': {
          sessionManager.endSession(sessionId, 'ended-by-user');
          break;
        }

        default:
          break;
      }
    });

    ws.on('close', () => {
      const currentRoom = rooms.get(sessionId);
      if (currentRoom && currentRoom.get(peerId) === ws) {
        currentRoom.delete(peerId);
        if (currentRoom.size === 0) {
          rooms.delete(sessionId);
        }
        sessionManager.removePeer(sessionId, peerId);
        const activeSession = sessionManager.sessions.get(sessionId);
        if (activeSession) {
          broadcastToSession(sessionId, {
            type: 'peer-left',
            peerId,
            peers: Array.from(activeSession.peers.values())
          });
        }
      }
    });
  });

  // Heartbeat keepalive to detect dropped mobile connections
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (client.isAlive === false) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      client.ping();
    }
  }, 25_000);
  if (heartbeat.unref) heartbeat.unref();

  return {
    wss,
    broadcastToSession,
    sendToPeer,
    closeSessionSockets,
    destroy: () => {
      clearInterval(heartbeat);
      wss.close();
    }
  };
}
