import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import WebSocket from 'ws';

const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
const WS_BASE = BASE.replace(/^http/, 'ws');

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function waitForEvent(ws, type, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', handler);
      reject(new Error(`Timeout waiting for WS event "${type}"`));
    }, timeoutMs);
    const handler = (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === type) {
        clearTimeout(timer);
        ws.off('message', handler);
        resolve(msg);
      }
    };
    ws.on('message', handler);
  });
}

async function uploadAndVerify({ sessionId, token, fromPeerId, fromName, toPeerId, filename, buffer, receiverWs }) {
  const chunkSize = 1024 * 1024;
  const totalChunks = Math.ceil(buffer.length / chunkSize);
  const expectedHash = sha256(buffer);

  const readyPromise = waitForEvent(receiverWs, 'relay-file-ready');

  const initRes = await fetch(`${BASE}/api/sessions/${sessionId}/files/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      name: filename,
      size: buffer.length,
      mimeType: 'application/octet-stream',
      totalChunks,
      fromPeerId,
      fromName,
      toPeerId,
      checksum: expectedHash
    })
  });
  assert.equal(initRes.status, 201, 'init upload status');
  const { fileId } = await initRes.json();

  for (let i = 0; i < totalChunks; i++) {
    const slice = buffer.subarray(i * chunkSize, Math.min(buffer.length, (i + 1) * chunkSize));
    const putRes = await fetch(`${BASE}/api/sessions/${sessionId}/files/${fileId}/chunk/${i}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${token}` },
      body: slice
    });
    assert.equal(putRes.status, 200, `chunk ${i} upload`);
  }

  const completeRes = await fetch(`${BASE}/api/sessions/${sessionId}/files/${fileId}/complete`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(completeRes.status, 200, 'complete upload');
  const { file } = await completeRes.json();
  assert.equal(file.sha256, expectedHash, 'server SHA-256 matches');

  const wsNotice = await readyPromise;
  assert.equal(wsNotice.file.fileId, fileId, 'receiver notified via WebSocket');

  // Verify Range download (first 1024 bytes)
  const rangeRes = await fetch(
    `${BASE}/api/sessions/${sessionId}/files/${fileId}/download?token=${encodeURIComponent(token)}`,
    { headers: { Range: 'bytes=0-1023' } }
  );
  assert.equal(rangeRes.status, 206, 'Range partial content');
  const rangeBuf = Buffer.from(await rangeRes.arrayBuffer());
  assert.equal(rangeBuf.length, 1024);
  assert.deepEqual(rangeBuf, buffer.subarray(0, 1024));

  // Verify full download byte-for-byte
  const dlRes = await fetch(
    `${BASE}/api/sessions/${sessionId}/files/${fileId}/download?token=${encodeURIComponent(token)}`
  );
  assert.equal(dlRes.status, 200, 'full download status');
  const downloaded = Buffer.from(await dlRes.arrayBuffer());
  assert.equal(downloaded.length, buffer.length, 'downloaded byte length matches');
  assert.equal(sha256(downloaded), expectedHash, 'downloaded SHA-256 matches');

  return fileId;
}

async function run() {
  console.log('1. Checking /api/health and /api/config...');
  const health = await (await fetch(`${BASE}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.app, 'memo share');
  const config = await (await fetch(`${BASE}/api/config`)).json();
  assert.ok(Array.isArray(config.iceServers) && config.iceServers.length > 0);

  console.log('2. Creating sharing session from Phone...');
  const createRes = await fetch(`${BASE}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiryMinutes: 60, hostName: 'Android Phone' })
  });
  assert.equal(createRes.status, 201);
  const { session } = await createRes.json();
  assert.ok(session.id && session.token && session.code.length === 6);
  console.log(`   Created session ${session.id} (code: ${session.formattedCode})`);

  console.log('3. Checking unauthorized access is blocked (403)...');
  const badRes = await fetch(`${BASE}/api/sessions/${session.id}?token=WRONG`);
  assert.equal(badRes.status, 403);

  console.log('4. Joining session from School Tablet via short code...');
  const joinRes = await fetch(`${BASE}/api/sessions/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: session.formattedCode })
  });
  assert.equal(joinRes.status, 200);
  const joined = (await joinRes.json()).session;
  assert.equal(joined.id, session.id);
  assert.equal(joined.token, session.token);

  console.log('5. Connecting Phone & Tablet WebSocket signaling...');
  const phoneWs = new WebSocket(
    `${WS_BASE}/ws?sessionId=${session.id}&token=${encodeURIComponent(session.token)}&peerId=phone-1&name=Android+Phone&deviceType=phone&host=1`
  );
  await waitForEvent(phoneWs, 'welcome');

  const peerJoinedOnPhone = waitForEvent(phoneWs, 'peer-joined');
  const tabletWs = new WebSocket(
    `${WS_BASE}/ws?sessionId=${session.id}&token=${encodeURIComponent(session.token)}&peerId=tablet-1&name=School+Tablet&deviceType=tablet&host=0`
  );
  const tabletWelcome = await waitForEvent(tabletWs, 'welcome');
  const joinedEvt = await peerJoinedOnPhone;
  assert.equal(tabletWelcome.session.peers.length, 2);
  assert.equal(joinedEvt.peers.length, 2);

  console.log('6. Testing live bi-directional text/code sharing...');
  const textOnTablet = waitForEvent(tabletWs, 'text-shared');
  phoneWs.send(JSON.stringify({
    type: 'text-share',
    kind: 'code',
    title: 'Lesson Snippet',
    language: 'python',
    content: 'print("hello from memo share")'
  }));
  const receivedText = await textOnTablet;
  assert.equal(receivedText.item.content, 'print("hello from memo share")');
  assert.equal(receivedText.item.kind, 'code');

  console.log('7. Testing WebRTC signaling relay...');
  const offerOnTablet = waitForEvent(tabletWs, 'webrtc-offer');
  phoneWs.send(JSON.stringify({ type: 'webrtc-offer', toPeerId: 'tablet-1', sdp: { type: 'offer', sdp: 'v=0\r\n' } }));
  const gotOffer = await offerOnTablet;
  assert.equal(gotOffer.fromPeerId, 'phone-1');

  console.log('8. Testing Phone -> Tablet chunked file transfer (2.4 MB)...');
  const phoneBuf = crypto.randomBytes(Math.floor(2.4 * 1024 * 1024));
  await uploadAndVerify({
    sessionId: session.id,
    token: session.token,
    fromPeerId: 'phone-1',
    fromName: 'Android Phone',
    toPeerId: 'tablet-1',
    filename: 'درس-رياضيات.pdf',
    buffer: phoneBuf,
    receiverWs: tabletWs
  });

  console.log('9. Testing Tablet -> Phone chunked file transfer (1.5 MB)...');
  const tabletBuf = crypto.randomBytes(Math.floor(1.5 * 1024 * 1024));
  await uploadAndVerify({
    sessionId: session.id,
    token: session.token,
    fromPeerId: 'tablet-1',
    fromName: 'School Tablet',
    toPeerId: 'phone-1',
    filename: 'homework-solution.zip',
    buffer: tabletBuf,
    receiverWs: phoneWs
  });

  console.log('10. Testing instant session termination & temp file wipe...');
  const endedOnTablet = waitForEvent(tabletWs, 'session-ended');
  const delRes = await fetch(`${BASE}/api/sessions/${session.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${session.token}` }
  });
  assert.equal(delRes.status, 200);
  await endedOnTablet;

  // Give FS cleanup a brief tick
  await new Promise((r) => setTimeout(r, 150));
  const sessionDir = path.join(process.cwd(), 'data', 'temp-relay', session.id);
  const exists = await fs.access(sessionDir).then(() => true).catch(() => false);
  assert.equal(exists, false, 'temp session directory wiped on close');

  const afterClose = await fetch(`${BASE}/api/sessions/${session.id}?token=${encodeURIComponent(session.token)}`);
  assert.equal(afterClose.status, 403, 'closed session returns 403');

  phoneWs.close();
  tabletWs.close();

  console.log('11. Checking SPA fallback & PWA assets...');
  for (const route of ['/', '/web-share', '/send', '/receive', '/join', '/s/demo123', '/history', '/settings']) {
    const r = await fetch(`${BASE}${route}`);
    assert.equal(r.status, 200, `SPA route ${route}`);
    const text = await r.text();
    assert.ok(text.includes('memo share'), `HTML contains memo share on ${route}`);
  }
  const manifestRes = await fetch(`${BASE}/manifest.json`);
  assert.equal(manifestRes.status, 200);
  const manifest = await manifestRes.json();
  assert.equal(manifest.short_name, 'memo share');
  assert.equal(manifest.display, 'standalone');
  assert.equal((await fetch(`${BASE}/sw.js`)).status, 200);
  assert.equal((await fetch(`${BASE}/icons/icon-192.png`)).status, 200);
  assert.equal((await fetch(`${BASE}/icons/icon-512.png`)).status, 200);

  console.log('\nALL E2E CHECKS PASSED SUCCESSFULLY!');
}

run().catch((err) => {
  console.error('\nE2E TEST FAILED:', err);
  process.exit(1);
});
