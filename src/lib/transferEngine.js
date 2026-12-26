// Dual-mode transfer engine for memo share:
// 1. Direct WebRTC DataChannel (64 KB chunked streaming with backpressure)
// 2. Secure chunked HTTP server relay fallback (1 MB chunks, Range downloads)

const WEBRTC_CHUNK_SIZE = 64 * 1024; // 64 KB safe across Chrome/Android/Safari
const BUFFER_LOW_THRESHOLD = 256 * 1024;
const BUFFER_HIGH_LIMIT = 1024 * 1024;
const RELAY_CHUNK_SIZE = 1 * 1024 * 1024; // 1 MB

function makeTransferId() {
  const arr = new Uint8Array(8);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export class TransferEngine {
  constructor({
    sessionId,
    token,
    peerId,
    deviceName,
    signaling,
    iceServers,
    transportPref = 'auto',
    onTransferUpdate,
    onFileReceived,
    onPeerConnectionState,
    onFallbackNotice
  }) {
    this.sessionId = sessionId;
    this.token = token;
    this.peerId = peerId;
    this.deviceName = deviceName;
    this.signaling = signaling;
    this.iceServers = iceServers || [{ urls: 'stun:stun.l.google.com:19302' }];
    this.transportPref = transportPref;

    this.onTransferUpdate = onTransferUpdate || (() => {});
    this.onFileReceived = onFileReceived || (() => {});
    this.onPeerConnectionState = onPeerConnectionState || (() => {});
    this.onFallbackNotice = onFallbackNotice || (() => {});

    this.pcs = new Map(); // remotePeerId -> { pc, dc, makingOffer, iceQueue, state }
    this.activeCancels = new Map(); // transferId -> () => void
    this.incomingRtc = new Map(); // transferId -> { meta, chunks, receivedBytes, startTime, lastTick, lastBytes }
    this.destroyed = false;
  }

  setTransportPref(pref) {
    this.transportPref = pref;
  }

  setDeviceName(name) {
    this.deviceName = name;
  }

  setIceServers(servers) {
    if (Array.isArray(servers) && servers.length > 0) {
      this.iceServers = servers;
    }
  }

  getPeerState(remotePeerId) {
    const entry = this.pcs.get(remotePeerId);
    if (!entry) return 'idle';
    if (entry.dc && entry.dc.readyState === 'open') return 'p2p-connected';
    return entry.pc.connectionState || 'connecting';
  }

  ensurePeer(remotePeerId, initiate = false) {
    if (this.destroyed || !remotePeerId || remotePeerId === this.peerId) return null;
    if (this.transportPref === 'relay') return null;
    if (typeof RTCPeerConnection === 'undefined') return null;

    let entry = this.pcs.get(remotePeerId);
    if (entry) return entry;

    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    entry = { pc, dc: null, makingOffer: false, iceQueue: [], state: 'connecting' };
    this.pcs.set(remotePeerId, entry);

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        this.signaling.send({
          type: 'webrtc-ice',
          toPeerId: remotePeerId,
          candidate: e.candidate
        });
      }
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      entry.state = state;
      const reported = entry.dc?.readyState === 'open' ? 'p2p-connected' : state;
      this.onPeerConnectionState(remotePeerId, reported);
    };

    pc.ondatachannel = (e) => {
      this.attachDataChannel(remotePeerId, entry, e.channel);
    };

    if (initiate) {
      const dc = pc.createDataChannel('memo-share-files', { ordered: true });
      this.attachDataChannel(remotePeerId, entry, dc);
      this.sendOffer(remotePeerId, entry);
    }

    return entry;
  }

  attachDataChannel(remotePeerId, entry, dc) {
    dc.binaryType = 'arraybuffer';
    dc.bufferedAmountLowThreshold = BUFFER_LOW_THRESHOLD;
    entry.dc = dc;

    dc.onopen = () => {
      this.onPeerConnectionState(remotePeerId, 'p2p-connected');
    };
    dc.onclose = () => {
      this.onPeerConnectionState(remotePeerId, entry.pc.connectionState || 'closed');
    };
    dc.onerror = () => {
      this.onPeerConnectionState(remotePeerId, 'failed');
    };
    dc.onmessage = (event) => this.handleDataChannelMessage(remotePeerId, event.data);
  }

  async sendOffer(remotePeerId, entry) {
    try {
      entry.makingOffer = true;
      const offer = await entry.pc.createOffer();
      await entry.pc.setLocalDescription(offer);
      this.signaling.send({
        type: 'webrtc-offer',
        toPeerId: remotePeerId,
        sdp: entry.pc.localDescription
      });
    } catch {
      // fallback will handle if needed
    } finally {
      entry.makingOffer = false;
    }
  }

  async handleSignaling(msg) {
    if (this.destroyed) return;
    const from = msg.fromPeerId;

    if (msg.type === 'webrtc-offer') {
      const entry = this.ensurePeer(from, false);
      if (!entry) return;
      const polite = this.peerId < from;
      const offerCollision = entry.makingOffer || entry.pc.signalingState !== 'stable';
      if (offerCollision && !polite) return;

      try {
        await entry.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        await this.flushIceQueue(entry);
        const answer = await entry.pc.createAnswer();
        await entry.pc.setLocalDescription(answer);
        this.signaling.send({
          type: 'webrtc-answer',
          toPeerId: from,
          sdp: entry.pc.localDescription
        });
      } catch {
        // ignore negotiation hiccup, relay fallback stays ready
      }
      return;
    }

    if (msg.type === 'webrtc-answer') {
      const entry = this.pcs.get(from);
      if (!entry) return;
      try {
        if (entry.pc.signalingState !== 'stable') {
          await entry.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          await this.flushIceQueue(entry);
        }
      } catch {
        // ignore
      }
      return;
    }

    if (msg.type === 'webrtc-ice') {
      const entry = this.ensurePeer(from, false);
      if (!entry || !msg.candidate) return;
      try {
        if (entry.pc.remoteDescription && entry.pc.remoteDescription.type) {
          await entry.pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } else {
          entry.iceQueue.push(msg.candidate);
        }
      } catch {
        // ignore stale candidates
      }
      return;
    }

    if (msg.type === 'transfer-cancel' && msg.transferId) {
      const incoming = this.incomingRtc.get(msg.transferId);
      if (incoming) {
        this.incomingRtc.delete(msg.transferId);
        this.onTransferUpdate({
          id: msg.transferId,
          direction: 'received',
          status: 'cancelled',
          name: incoming.meta.name,
          size: incoming.meta.size,
          mimeType: incoming.meta.mimeType,
          progress: incoming.meta.size ? incoming.receivedBytes / incoming.meta.size : 0,
          speed: 0,
          eta: 0,
          transport: 'webrtc',
          peerName: incoming.meta.fromName
        });
      }
      const cancelFn = this.activeCancels.get(msg.transferId);
      if (cancelFn) cancelFn(false);
    }
  }

  async flushIceQueue(entry) {
    while (entry.iceQueue.length > 0) {
      const cand = entry.iceQueue.shift();
      try {
        await entry.pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore
      }
    }
  }

  handleDataChannelMessage(fromPeerId, data) {
    if (typeof data === 'string') {
      let ctrl;
      try {
        ctrl = JSON.parse(data);
      } catch {
        return;
      }

      if (ctrl.t === 'start') {
        const now = Date.now();
        this.incomingRtc.set(ctrl.id, {
          meta: { ...ctrl, fromPeerId },
          chunks: [],
          receivedBytes: 0,
          startTime: now,
          lastTick: now,
          lastBytes: 0
        });
        this.onTransferUpdate({
          id: ctrl.id,
          direction: 'received',
          status: 'receiving',
          name: ctrl.name,
          size: ctrl.size,
          mimeType: ctrl.mimeType,
          progress: 0,
          transferredBytes: 0,
          speed: 0,
          eta: 0,
          transport: 'webrtc',
          peerName: ctrl.fromName || 'Device'
        });
      } else if (ctrl.t === 'end') {
        const rec = this.incomingRtc.get(ctrl.id);
        if (!rec) return;
        this.incomingRtc.delete(ctrl.id);
        const blob = new Blob(rec.chunks, { type: rec.meta.mimeType || 'application/octet-stream' });
        const item = {
          id: ctrl.id,
          name: rec.meta.name,
          size: blob.size,
          mimeType: rec.meta.mimeType || 'application/octet-stream',
          fromPeerId,
          fromName: rec.meta.fromName || 'Device',
          transport: 'webrtc',
          blob,
          receivedAt: Date.now()
        };
        this.onTransferUpdate({
          id: ctrl.id,
          direction: 'received',
          status: 'completed',
          name: item.name,
          size: item.size,
          mimeType: item.mimeType,
          progress: 1,
          transferredBytes: item.size,
          speed: 0,
          eta: 0,
          transport: 'webrtc',
          peerName: item.fromName
        });
        this.onFileReceived(item);
      } else if (ctrl.t === 'cancel') {
        const rec = this.incomingRtc.get(ctrl.id);
        if (rec) {
          this.incomingRtc.delete(ctrl.id);
          this.onTransferUpdate({
            id: ctrl.id,
            direction: 'received',
            status: 'cancelled',
            name: rec.meta.name,
            size: rec.meta.size,
            mimeType: rec.meta.mimeType,
            progress: rec.meta.size ? rec.receivedBytes / rec.meta.size : 0,
            transferredBytes: rec.receivedBytes,
            speed: 0,
            eta: 0,
            transport: 'webrtc',
            peerName: rec.meta.fromName || 'Device'
          });
        }
      }
      return;
    }

    // Binary chunk frame: first 16 bytes = ASCII transferId, rest = payload bytes
    if (data instanceof ArrayBuffer && data.byteLength >= 16) {
      const idBytes = new Uint8Array(data, 0, 16);
      const transferId = new TextDecoder().decode(idBytes);
      const rec = this.incomingRtc.get(transferId);
      if (!rec) return;

      const chunk = data.slice(16);
      rec.chunks.push(chunk);
      rec.receivedBytes += chunk.byteLength;

      const now = Date.now();
      if (now - rec.lastTick >= 150 || rec.receivedBytes >= rec.meta.size) {
        const dt = Math.max(0.001, (now - rec.lastTick) / 1000);
        const speed = (rec.receivedBytes - rec.lastBytes) / dt;
        const remaining = Math.max(0, rec.meta.size - rec.receivedBytes);
        const eta = speed > 0 ? remaining / speed : 0;
        rec.lastTick = now;
        rec.lastBytes = rec.receivedBytes;

        this.onTransferUpdate({
          id: transferId,
          direction: 'received',
          status: 'receiving',
          name: rec.meta.name,
          size: rec.meta.size,
          mimeType: rec.meta.mimeType,
          progress: rec.meta.size > 0 ? Math.min(1, rec.receivedBytes / rec.meta.size) : 1,
          transferredBytes: rec.receivedBytes,
          speed,
          eta,
          transport: 'webrtc',
          peerName: rec.meta.fromName || 'Device'
        });
      }
    }
  }

  closePeer(remotePeerId) {
    const entry = this.pcs.get(remotePeerId);
    if (!entry) return;
    try {
      entry.dc?.close();
    } catch {
      // ignore
    }
    try {
      entry.pc?.close();
    } catch {
      // ignore
    }
    this.pcs.delete(remotePeerId);
  }

  async waitForOpenChannel(remotePeerId, timeoutMs = 4500) {
    if (this.transportPref === 'relay') return null;
    let entry = this.pcs.get(remotePeerId);
    if (entry?.dc?.readyState === 'open') return entry.dc;
    if (!entry) {
      entry = this.ensurePeer(remotePeerId, true);
    }
    if (!entry) return null;

    return new Promise((resolve) => {
      const deadline = Date.now() + timeoutMs;
      const timer = setInterval(() => {
        if (this.destroyed || this.transportPref === 'relay') {
          clearInterval(timer);
          resolve(null);
          return;
        }
        const current = this.pcs.get(remotePeerId);
        if (current?.dc?.readyState === 'open') {
          clearInterval(timer);
          resolve(current.dc);
          return;
        }
        if (
          Date.now() >= deadline ||
          current?.pc.connectionState === 'failed' ||
          current?.pc.connectionState === 'closed'
        ) {
          clearInterval(timer);
          resolve(null);
        }
      }, 120);
    });
  }

  async sendFile(file, { toPeerId = null, toPeerName = 'All' } = {}) {
    const transferId = makeTransferId(); // 16 ASCII hex chars (fits exact 16-byte header)
    const mimeType = file.type || 'application/octet-stream';

    // Decide transport: single target + not forced relay -> try WebRTC first
    const canTryWebRtc = Boolean(toPeerId) && this.transportPref !== 'relay';
    if (canTryWebRtc) {
      const dc = await this.waitForOpenChannel(toPeerId, 3800);
      if (dc && dc.readyState === 'open') {
        const sentOk = await this.sendViaWebRtc(transferId, file, mimeType, dc, toPeerId, toPeerName);
        if (sentOk) return { transferId, transport: 'webrtc' };
      }
      // Notify user that automatic fallback kicked in
      if (this.transportPref === 'auto') {
        this.onFallbackNotice();
      }
    }

    // Fallback (or broadcast to all devices) -> secure chunked server relay
    await this.sendViaRelay(transferId, file, mimeType, toPeerId, toPeerName);
    return { transferId, transport: 'relay' };
  }

  async sendViaWebRtc(transferId, file, mimeType, dc, toPeerId, toPeerName) {
    let cancelled = false;
    this.activeCancels.set(transferId, (notify = true) => {
      cancelled = true;
      if (notify) {
        try {
          dc.send(JSON.stringify({ t: 'cancel', id: transferId }));
        } catch {
          // ignore
        }
        this.signaling.send({ type: 'transfer-cancel', toPeerId, transferId });
      }
    });

    const idHeader = new TextEncoder().encode(transferId); // 16 bytes
    let offset = 0;
    const startTime = Date.now();
    let lastTick = startTime;
    let lastBytes = 0;

    this.onTransferUpdate({
      id: transferId,
      direction: 'sent',
      status: 'sending',
      name: file.name,
      size: file.size,
      mimeType,
      progress: 0,
      transferredBytes: 0,
      speed: 0,
      eta: 0,
      transport: 'webrtc',
      peerName: toPeerName
    });

    try {
      dc.send(
        JSON.stringify({
          t: 'start',
          id: transferId,
          name: file.name,
          size: file.size,
          mimeType,
          fromName: this.deviceName
        })
      );

      while (offset < file.size) {
        if (cancelled || dc.readyState !== 'open') break;

        if (dc.bufferedAmount > BUFFER_HIGH_LIMIT) {
          await new Promise((resolve) => {
            const onLow = () => {
              dc.removeEventListener('bufferedamountlow', onLow);
              resolve();
            };
            dc.addEventListener('bufferedamountlow', onLow);
            setTimeout(resolve, 200);
          });
          if (cancelled || dc.readyState !== 'open') break;
        }

        const slice = file.slice(offset, offset + WEBRTC_CHUNK_SIZE);
        const buf = new Uint8Array(await slice.arrayBuffer());
        const packet = new Uint8Array(16 + buf.byteLength);
        packet.set(idHeader, 0);
        packet.set(buf, 16);
        dc.send(packet.buffer);

        offset += buf.byteLength;
        const now = Date.now();
        if (now - lastTick >= 120 || offset >= file.size) {
          const dt = Math.max(0.001, (now - lastTick) / 1000);
          const speed = (offset - lastBytes) / dt;
          const eta = speed > 0 ? Math.max(0, file.size - offset) / speed : 0;
          lastTick = now;
          lastBytes = offset;

          this.onTransferUpdate({
            id: transferId,
            direction: 'sent',
            status: 'sending',
            name: file.name,
            size: file.size,
            mimeType,
            progress: file.size > 0 ? Math.min(1, offset / file.size) : 1,
            transferredBytes: offset,
            speed,
            eta,
            transport: 'webrtc',
            peerName: toPeerName
          });
        }
      }

      if (cancelled) {
        this.onTransferUpdate({
          id: transferId,
          direction: 'sent',
          status: 'cancelled',
          name: file.name,
          size: file.size,
          mimeType,
          progress: file.size > 0 ? offset / file.size : 0,
          transferredBytes: offset,
          speed: 0,
          eta: 0,
          transport: 'webrtc',
          peerName: toPeerName
        });
        return true; // don't fall back on user cancel
      }

      if (dc.readyState !== 'open') {
        return false; // allow caller to fallback to relay
      }

      dc.send(JSON.stringify({ t: 'end', id: transferId }));
      this.onTransferUpdate({
        id: transferId,
        direction: 'sent',
        status: 'completed',
        name: file.name,
        size: file.size,
        mimeType,
        progress: 1,
        transferredBytes: file.size,
        speed: 0,
        eta: 0,
        transport: 'webrtc',
        peerName: toPeerName
      });
      return true;
    } catch {
      return false;
    } finally {
      this.activeCancels.delete(transferId);
    }
  }

  async sendViaRelay(transferId, file, mimeType, toPeerId, toPeerName) {
    const controller = new AbortController();
    let cancelled = false;
    let fileId = null;

    this.activeCancels.set(transferId, () => {
      cancelled = true;
      controller.abort();
      if (fileId) {
        fetch(`/api/sessions/${this.sessionId}/files/${fileId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${this.token}` }
        }).catch(() => {});
      }
    });

    const totalChunks = file.size === 0 ? 0 : Math.ceil(file.size / RELAY_CHUNK_SIZE);
    const startTime = Date.now();
    let lastTick = startTime;
    let lastBytes = 0;
    let uploadedBytes = 0;

    this.onTransferUpdate({
      id: transferId,
      direction: 'sent',
      status: 'uploading',
      name: file.name,
      size: file.size,
      mimeType,
      progress: 0,
      transferredBytes: 0,
      speed: 0,
      eta: 0,
      transport: 'relay',
      peerName: toPeerName
    });

    try {
      const initRes = await fetch(`/api/sessions/${this.sessionId}/files/init`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.token}`
        },
        body: JSON.stringify({
          name: file.name,
          size: file.size,
          mimeType,
          totalChunks,
          fromPeerId: this.peerId,
          fromName: this.deviceName,
          toPeerId
        }),
        signal: controller.signal
      });
      if (!initRes.ok) {
        const err = await initRes.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to initialize relay upload');
      }
      const initData = await initRes.json();
      fileId = initData.fileId;

      for (let i = 0; i < totalChunks; i++) {
        if (cancelled) break;
        const start = i * RELAY_CHUNK_SIZE;
        const end = Math.min(file.size, start + RELAY_CHUNK_SIZE);
        const chunkBlob = file.slice(start, end);

        const putRes = await fetch(`/api/sessions/${this.sessionId}/files/${fileId}/chunk/${i}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/octet-stream',
            Authorization: `Bearer ${this.token}`
          },
          body: chunkBlob,
          signal: controller.signal
        });
        if (!putRes.ok) {
          const err = await putRes.json().catch(() => ({}));
          throw new Error(err.error || `Failed uploading chunk ${i}`);
        }

        uploadedBytes = end;
        const now = Date.now();
        const dt = Math.max(0.001, (now - lastTick) / 1000);
        const speed = (uploadedBytes - lastBytes) / dt;
        const eta = speed > 0 ? Math.max(0, file.size - uploadedBytes) / speed : 0;
        lastTick = now;
        lastBytes = uploadedBytes;

        this.onTransferUpdate({
          id: transferId,
          direction: 'sent',
          status: 'uploading',
          name: file.name,
          size: file.size,
          mimeType,
          progress: file.size > 0 ? Math.min(1, uploadedBytes / file.size) : 1,
          transferredBytes: uploadedBytes,
          speed,
          eta,
          transport: 'relay',
          peerName: toPeerName
        });
      }

      if (cancelled) {
        throw new DOMException('Cancelled', 'AbortError');
      }

      const completeRes = await fetch(`/api/sessions/${this.sessionId}/files/${fileId}/complete`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.token}`
        },
        signal: controller.signal
      });
      if (!completeRes.ok) {
        const err = await completeRes.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to finalize relay upload');
      }

      this.onTransferUpdate({
        id: transferId,
        direction: 'sent',
        status: 'completed',
        name: file.name,
        size: file.size,
        mimeType,
        progress: 1,
        transferredBytes: file.size,
        speed: 0,
        eta: 0,
        transport: 'relay',
        peerName: toPeerName,
        relayFileId: fileId
      });
    } catch (err) {
      const isAbort = cancelled || err?.name === 'AbortError';
      this.onTransferUpdate({
        id: transferId,
        direction: 'sent',
        status: isAbort ? 'cancelled' : 'failed',
        error: isAbort ? null : err?.message || 'Transfer failed',
        name: file.name,
        size: file.size,
        mimeType,
        progress: file.size > 0 ? uploadedBytes / file.size : 0,
        transferredBytes: uploadedBytes,
        speed: 0,
        eta: 0,
        transport: 'relay',
        peerName: toPeerName
      });
    } finally {
      this.activeCancels.delete(transferId);
    }
  }

  cancelTransfer(transferId) {
    const fn = this.activeCancels.get(transferId);
    if (fn) {
      fn(true);
      return true;
    }
    return false;
  }

  destroy() {
    this.destroyed = true;
    for (const fn of this.activeCancels.values()) {
      try {
        fn(false);
      } catch {
        // ignore
      }
    }
    this.activeCancels.clear();
    for (const peerId of Array.from(this.pcs.keys())) {
      this.closePeer(peerId);
    }
    this.incomingRtc.clear();
  }
}
