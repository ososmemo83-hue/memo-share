import React, { useRef, useState } from 'react';
import TransferItem from '../components/TransferItem';
import TextSharePanel from '../components/TextSharePanel';
import { formatBytes, getFileBadge } from '../lib/format';
import { IconGlobe, IconSend, IconTrash, IconUpload, IconX } from '../components/Icons';

export default function SendPage({
  t,
  lang,
  session,
  peers,
  peerId,
  transportPref,
  transfers,
  sharedTexts,
  onSendFiles,
  onCancelTransfer,
  onShareText,
  navigate,
  showToast
}) {
  const [tab, setTab] = useState('files');
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [targetPeerId, setTargetPeerId] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef(null);

  const otherPeers = peers.filter((p) => p.peerId !== peerId);
  const sentTransfers = transfers.filter((tr) => tr.direction === 'sent');

  const addFiles = (fileList) => {
    const incoming = Array.from(fileList || []).map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      thumbUrl: file.type?.startsWith('image/') ? URL.createObjectURL(file) : null
    }));
    setSelectedFiles((prev) => [...prev, ...incoming]);
  };

  const removeQueued = (id) => {
    setSelectedFiles((prev) => {
      const target = prev.find((x) => x.id === id);
      if (target?.thumbUrl) URL.revokeObjectURL(target.thumbUrl);
      return prev.filter((x) => x.id !== id);
    });
  };

  const clearQueue = () => {
    selectedFiles.forEach((x) => x.thumbUrl && URL.revokeObjectURL(x.thumbUrl));
    setSelectedFiles([]);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    addFiles(e.dataTransfer.files);
  };

  const handleSendAll = async () => {
    if (!session || selectedFiles.length === 0) return;
    const filesToSend = selectedFiles.map((x) => x.file);
    // If exactly 1 peer is connected and user kept "all", target that peer to enable direct WebRTC P2P!
    const effectiveTarget =
      targetPeerId || (otherPeers.length === 1 ? otherPeers[0].peerId : null);
    const peerObj = otherPeers.find((p) => p.peerId === effectiveTarget);
    const peerName = peerObj ? peerObj.name : t('allDevices');

    clearQueue();
    await onSendFiles(filesToSend, { toPeerId: effectiveTarget, toPeerName: peerName });
  };

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('sendTitle')}</h1>
          <p className="page-subtitle">{t('sendSubtitle')}</p>
        </div>
        <span className="chip chip-accent">
          {t('transportMode')}: {transportPref === 'relay' ? t('forceRelay') : transportPref === 'webrtc' ? t('preferP2P') : t('autoMode')}
        </span>
      </div>

      {!session && (
        <div className="install-banner" style={{ background: 'var(--amber-soft)', borderColor: 'rgba(217, 119, 6, 0.28)' }}>
          <span style={{ fontWeight: 600, fontSize: '0.92rem' }}>{t('noSessionWarning')}</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('/web-share')}>
            <IconGlobe style={{ width: 15, height: 15 }} />
            <span>{t('wsCreateBtn')}</span>
          </button>
        </div>
      )}

      <div className="tabs">
        <button type="button" className={`tab-btn ${tab === 'files' ? 'is-active' : ''}`} onClick={() => setTab('files')}>
          {t('sendTabFiles')}
        </button>
        <button type="button" className={`tab-btn ${tab === 'text' ? 'is-active' : ''}`} onClick={() => setTab('text')}>
          {t('sendTabText')}
        </button>
      </div>

      {tab === 'files' ? (
        <div className="stack-lg">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = '';
            }}
          />

          <div
            className={`dropzone ${isDragOver ? 'is-dragover' : ''}`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileInputRef.current?.click()}
          >
            <div className="icon-tile icon-tile-accent" style={{ width: 58, height: 58 }}>
              <IconUpload style={{ width: 28, height: 28 }} />
            </div>
            <h2 className="dropzone-title">{t('dropTitle')}</h2>
            <p className="dropzone-hint" style={{ maxWidth: 480 }}>{t('dropHint')}</p>
            <button type="button" className="btn btn-primary btn-sm" onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}>
              {t('selectFiles')}
            </button>
          </div>

          {selectedFiles.length > 0 && (
            <div className="card stack-md">
              <div className="row-between">
                <h2 className="section-title" style={{ margin: 0 }}>
                  {t('selectedQueue')} ({selectedFiles.length})
                </h2>
                <button type="button" className="btn btn-ghost btn-sm" onClick={clearQueue}>
                  <IconTrash style={{ width: 15, height: 15 }} />
                  <span>{t('clearQueue')}</span>
                </button>
              </div>

              <div className="stack-sm">
                {selectedFiles.map(({ id, file, thumbUrl }) => {
                  const badge = getFileBadge(file.name, file.type);
                  return (
                    <div key={id} className="peer-row" style={{ padding: '10px 12px' }}>
                      {thumbUrl ? (
                        <img src={thumbUrl} alt="" className="transfer-thumb" />
                      ) : (
                        <div className="transfer-thumb mono">{badge.label}</div>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="transfer-name">{file.name}</div>
                        <div className="muted tabular" style={{ fontSize: '0.78rem' }}>
                          {formatBytes(file.size)} • {badge.label}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        aria-label={t('delete')}
                        onClick={() => removeQueued(id)}
                      >
                        <IconX style={{ width: 16, height: 16 }} />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="row-between" style={{ paddingTop: 6 }}>
                <div className="field" style={{ minWidth: 210, maxWidth: 320 }}>
                  <label htmlFor="target-peer">{t('targetDevice')}</label>
                  <select
                    id="target-peer"
                    className="select"
                    value={targetPeerId}
                    onChange={(e) => setTargetPeerId(e.target.value)}
                  >
                    <option value="">{t('allDevices')} ({otherPeers.length})</option>
                    {otherPeers.map((p) => (
                      <option key={p.peerId} value={p.peerId}>
                        {p.name} ({p.os})
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!session || selectedFiles.length === 0}
                  onClick={handleSendAll}
                >
                  <IconSend />
                  <span>{t('startSending')}</span>
                </button>
              </div>
            </div>
          )}

          {sentTransfers.length > 0 && (
            <div className="card stack-md">
              <h2 className="section-title" style={{ margin: 0 }}>{t('activeTransfers')}</h2>
              <div className="stack-sm">
                {sentTransfers.map((item) => (
                  <TransferItem
                    key={item.id}
                    item={item}
                    t={t}
                    lang={lang}
                    onCancel={onCancelTransfer}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <TextSharePanel
          t={t}
          lang={lang}
          items={sharedTexts}
          onShareText={onShareText}
          canSend={Boolean(session)}
          showToast={showToast}
        />
      )}
    </div>
  );
}
