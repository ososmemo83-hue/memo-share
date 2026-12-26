export class SignalingClient {
  constructor({ sessionId, token, peerId, deviceInfo, deviceName, isHost, onMessage, onStatusChange }) {
    this.sessionId = sessionId;
    this.token = token;
    this.peerId = peerId;
    this.deviceInfo = deviceInfo;
    this.deviceName = deviceName;
    this.isHost = isHost;
    this.onMessage = onMessage || (() => {});
    this.onStatusChange = onStatusChange || (() => {});
    this.ws = null;
    this.closedManually = false;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.pingTimer = null;
  }

  connect() {
    this.closedManually = false;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const params = new URLSearchParams({
      sessionId: this.sessionId,
      token: this.token,
      peerId: this.peerId,
      name: this.deviceName,
      deviceType: this.deviceInfo.deviceType,
      browser: this.deviceInfo.browser,
      os: this.deviceInfo.os,
      host: this.isHost ? '1' : '0'
    });
    const url = `${proto}//${window.location.host}/ws?${params.toString()}`;
    this.onStatusChange('connecting');

    try {
      this.ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws.onopen = () => {
      this.reconnectAttempts = 0;
      this.onStatusChange('connected');
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        this.send({ type: 'ping' });
      }, 20_000);
    };

    this.ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'pong') return;
        this.onMessage(msg);
      } catch {
        // ignore malformed frames
      }
    };

    this.ws.onclose = (event) => {
      clearInterval(this.pingTimer);
      if (event.code === 4000 || event.code === 4001) {
        this.closedManually = true;
        this.onStatusChange('ended');
        this.onMessage({ type: 'session-ended', reason: event.reason || 'expired' });
        return;
      }
      if (!this.closedManually) {
        this.onStatusChange('reconnecting');
        this.scheduleReconnect();
      } else {
        this.onStatusChange('disconnected');
      }
    };

    this.ws.onerror = () => {
      // onclose handles reconnect
    };
  }

  scheduleReconnect() {
    clearTimeout(this.reconnectTimer);
    if (this.closedManually) return;
    const delay = Math.min(8000, 700 * Math.pow(1.6, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  send(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  rename(name) {
    this.deviceName = name;
    this.send({ type: 'rename-peer', name });
  }

  close() {
    this.closedManually = true;
    clearTimeout(this.reconnectTimer);
    clearInterval(this.pingTimer);
    if (this.ws) {
      try {
        this.ws.close(1000, 'client-close');
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
