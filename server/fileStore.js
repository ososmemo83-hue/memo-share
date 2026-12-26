import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';

export const DEFAULT_MAX_RELAY_FILE_SIZE = 250 * 1024 * 1024; // 250 MB per relay file
export const DEFAULT_RELAY_CHUNK_SIZE = 1 * 1024 * 1024; // 1 MB chunks
export const MAX_CHUNK_UPLOAD_SIZE = 2 * 1024 * 1024; // 2 MB hard cap per PUT

export function sanitizeFilename(name = 'file') {
  const base = path.basename(String(name)).replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_').trim();
  if (!base || base === '.' || base === '..') return 'shared-file';
  return base.slice(0, 180);
}

export class FileStore {
  constructor(rootDir) {
    this.rootDir = rootDir;
    this.initialized = false;
  }

  async init() {
    await fsp.mkdir(this.rootDir, { recursive: true });
    // Wipe any stale temp files left behind by a previous process crash
    try {
      const entries = await fsp.readdir(this.rootDir);
      await Promise.all(
        entries.map((entry) =>
          fsp.rm(path.join(this.rootDir, entry), { recursive: true, force: true })
        )
      );
    } catch {
      // ignore
    }
    this.initialized = true;
  }

  getSessionDir(sessionId) {
    const safeId = String(sessionId).replace(/[^a-zA-Z0-9_-]/g, '');
    return path.join(this.rootDir, safeId);
  }

  getFilePaths(sessionId, fileId) {
    const safeFileId = String(fileId).replace(/[^a-zA-Z0-9_-]/g, '');
    const sessionDir = this.getSessionDir(sessionId);
    return {
      sessionDir,
      chunksDir: path.join(sessionDir, `${safeFileId}.chunks`),
      finalPath: path.join(sessionDir, `${safeFileId}.bin`)
    };
  }

  async initUpload(session, { name, size, mimeType, totalChunks, fromPeerId, fromName, toPeerId, checksum }) {
    const numericSize = Number(size);
    if (!Number.isFinite(numericSize) || numericSize < 0) {
      throw new Error('Invalid file size');
    }
    if (numericSize > DEFAULT_MAX_RELAY_FILE_SIZE) {
      throw new Error(`File exceeds maximum relay size (${DEFAULT_MAX_RELAY_FILE_SIZE} bytes)`);
    }
    const chunksCount = Math.max(0, Number(totalChunks) || 0);
    if (numericSize > 0 && chunksCount < 1) {
      throw new Error('totalChunks must be at least 1 for non-empty files');
    }
    if (chunksCount > 2000) {
      throw new Error('Too many chunks');
    }

    const fileId = crypto.randomBytes(12).toString('base64url');
    const { sessionDir, chunksDir } = this.getFilePaths(session.id, fileId);
    await fsp.mkdir(sessionDir, { recursive: true });
    await fsp.mkdir(chunksDir, { recursive: true });

    const record = {
      fileId,
      name: sanitizeFilename(name),
      size: numericSize,
      mimeType: String(mimeType || 'application/octet-stream').slice(0, 120),
      totalChunks: chunksCount,
      receivedChunks: new Set(),
      receivedBytes: 0,
      fromPeerId: fromPeerId || null,
      fromName: String(fromName || 'Device').slice(0, 64),
      toPeerId: toPeerId || null,
      checksum: checksum ? String(checksum).slice(0, 128) : null,
      status: 'uploading',
      createdAt: Date.now()
    };
    session.relayFiles.set(fileId, record);
    return record;
  }

  async saveChunk(session, fileId, index, buffer) {
    const record = session.relayFiles.get(fileId);
    if (!record || record.status !== 'uploading') {
      throw new Error('Upload session not found or already closed');
    }
    const chunkIndex = Number(index);
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= Math.max(1, record.totalChunks)) {
      throw new Error('Invalid chunk index');
    }
    if (buffer.length > MAX_CHUNK_UPLOAD_SIZE) {
      throw new Error('Chunk exceeds maximum allowed size');
    }

    const { chunksDir } = this.getFilePaths(session.id, fileId);
    const chunkPath = path.join(chunksDir, String(chunkIndex).padStart(6, '0'));
    await fsp.writeFile(chunkPath, buffer);

    if (!record.receivedChunks.has(chunkIndex)) {
      record.receivedChunks.add(chunkIndex);
      record.receivedBytes += buffer.length;
    }
    return {
      fileId,
      chunkIndex,
      receivedCount: record.receivedChunks.size,
      totalChunks: record.totalChunks,
      receivedBytes: record.receivedBytes
    };
  }

  async completeUpload(session, fileId) {
    const record = session.relayFiles.get(fileId);
    if (!record) {
      throw new Error('Upload record not found');
    }
    if (record.status === 'ready') {
      return record;
    }
    if (record.status !== 'uploading') {
      throw new Error('Upload is not active');
    }
    if (record.size > 0 && record.receivedChunks.size < record.totalChunks) {
      throw new Error(`Missing chunks (${record.receivedChunks.size}/${record.totalChunks})`);
    }

    const { chunksDir, finalPath } = this.getFilePaths(session.id, fileId);
    const outStream = fs.createWriteStream(finalPath);
    const hash = crypto.createHash('sha256');

    try {
      for (let i = 0; i < record.totalChunks; i++) {
        const chunkPath = path.join(chunksDir, String(i).padStart(6, '0'));
        const data = await fsp.readFile(chunkPath);
        hash.update(data);
        await new Promise((resolve, reject) => {
          outStream.write(data, (err) => (err ? reject(err) : resolve()));
        });
      }
      await new Promise((resolve, reject) => {
        outStream.end((err) => (err ? reject(err) : resolve()));
      });
    } catch (err) {
      outStream.destroy();
      await fsp.rm(finalPath, { force: true });
      throw err;
    } finally {
      await fsp.rm(chunksDir, { recursive: true, force: true });
    }

    const stat = await fsp.stat(finalPath);
    if (record.size > 0 && stat.size !== record.size) {
      await fsp.rm(finalPath, { force: true });
      session.relayFiles.delete(fileId);
      throw new Error(`File size mismatch: expected ${record.size}, got ${stat.size}`);
    }

    const computedHash = hash.digest('hex');
    if (record.checksum && record.checksum !== computedHash) {
      await fsp.rm(finalPath, { force: true });
      session.relayFiles.delete(fileId);
      throw new Error('File integrity check (SHA-256) failed');
    }

    record.size = stat.size;
    record.sha256 = computedHash;
    record.status = 'ready';
    record.completedAt = Date.now();
    return record;
  }

  async deleteFile(session, fileId) {
    if (!session) return;
    const record = session.relayFiles.get(fileId);
    if (record) {
      record.status = 'deleted';
      session.relayFiles.delete(fileId);
    }
    const { chunksDir, finalPath } = this.getFilePaths(session.id, fileId);
    await Promise.all([
      fsp.rm(chunksDir, { recursive: true, force: true }),
      fsp.rm(finalPath, { force: true })
    ]);
  }

  async deleteSessionFiles(sessionId) {
    const sessionDir = this.getSessionDir(sessionId);
    await fsp.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
  }

  async streamFileDownload(req, res, session, fileId) {
    const record = session.relayFiles.get(fileId);
    if (!record || record.status !== 'ready') {
      res.status(404).json({ error: 'File not found or no longer available' });
      return;
    }
    const { finalPath } = this.getFilePaths(session.id, fileId);
    let stat;
    try {
      stat = await fsp.stat(finalPath);
    } catch {
      res.status(404).json({ error: 'Temporary file expired' });
      return;
    }

    const encodedName = encodeURIComponent(record.name).replace(/['()]/g, escape).replace(/\*/g, '%2A');
    const asciiFallback = record.name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, "'");
    const isPreview = req.query.inline === '1' && /^(image|audio|video|text\/plain|application\/pdf)/i.test(record.mimeType);

    res.setHeader('Content-Type', record.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${isPreview ? 'inline' : 'attachment'}; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`
    );
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? parseInt(match[2], 10) : stat.size - 1;
        if (start >= stat.size || end >= stat.size || start > end) {
          res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
          return;
        }
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
        res.setHeader('Content-Length', String(end - start + 1));
        await pipeline(fs.createReadStream(finalPath, { start, end }), res).catch(() => {});
        return;
      }
    }

    res.setHeader('Content-Length', String(stat.size));
    await pipeline(fs.createReadStream(finalPath), res).catch(() => {});
  }
}
