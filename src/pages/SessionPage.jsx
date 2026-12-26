import React, { useRef, useState } from 'react';
import TransferItem from '../components/TransferItem';
import TextSharePanel from '../components/TextSharePanel';
import {
  DeviceIcon,
  IconGlobe,
  IconMoon,
  IconPower,
  IconReceive,
  IconSend,
  IconShield,
  IconSun,
  IconUpload,
  IconX
} from '../components/Icons';

export default function SessionPage({
  t,
  lang,
  theme,
  onToggleTheme,
  onToggleLang,
  session,
  sessionError,
  wsStatus,
  peers,
  peerStates,
  peerId,
  deviceName,
  onRenameDevice,
  transfers,
  receivedFiles,
  sharedTexts,
  onSendFiles,
  onCancelTransfer,
  onDownloadFile,
  onShareText,
  onLeaveSession,
  onEndSession,
  onJoinByCode,
  navigate,
  showToast
}) {
  const [tab, setTab] = useState('files');
  const [isDragOver, setIsDragOver] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(deviceName);
  const [previewItem, setPreviewItem] = useState(null);
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinErr, setJoinErr] = useState('');
  const fileInputRef = useRef(null);

  const otherPeers = peers.filter((p) => p.peerId !== peerId);

  const handleFilesSelected = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length || !session) return;
    const effectiveTarget = otherPeers.length === 1 ? otherPeers[0].peerId : null;
    const peerObj = otherPeers.find((p) => p.peerId === effectiveTarget);
    await onSendFiles(files, {
      toPeerId: effectiveTarget,
      toPeerName: peerObj ? peerObj.name : t('allDevices')
    });
  };

  const handleJoinSubmit = async (e) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setJoinErr('');
    setJoining(true);
    try {
      await onJoinByCode(joinCode.trim());
    } catch (err) {
      setJoinErr(err.message || t('guestInvalidCode'));
    } finally {
      setJoining(false);
    }
  };

  const saveName = (e) => {
    e.preventDefault();
    if (nameDraft.trim()) {
      onRenameDevice(nameDraft.trim());
    }
    setEditingName(false);
  };

  return (
    <div className="guest-shell">
      <header className="guest-header">
        <div className="row" style={{ gap: 10, cursor: 'pointer' }} onClick={() => navigate('/')}>
          <img src="/icons/icon-192.png" alt="memo share" className="brand-mark" style={{ width: 32, height: 32 }} />
          <div>
            <div style={{ fontWeight: 800, fontSize: '1rem', lineHeight: 1.1 }}>{t('appName')}</div>
            <div className="muted" style={{ fontSize: '0.73rem' }}>{t('guestBanner')}</div>
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {session && (
            <span className={`chip ${wsStatus === 'connected' ? 'chip-emerald' : 'chip-amber'}`}>
              <span className={`status-dot ${wsStatus === 'connected' ? 'is-live' : ''}`} />
              <span className="mono">{session.formattedCode}</span>
            </span>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={onToggleLang}>
            {lang === 'ar' ? 'EN' : 'عربي'}
          </button>
          <button type="button" className="btn btn-secondary btn-icon" onClick={onToggleTheme} aria-label="Theme">
            {theme === 'dark' ? <IconSun style={{ width: 17, height: 17 }} /> : <IconMoon style={{ width: 17, height: 17 }} />}
          </button>
        </div>
      </header>

      <main className="page-container" style={{ maxWidth: 920 }}>
        {!session ? (
          sessionError ? (
            <div className="card stack-md" style={{ maxWidth: 520, margin: '40px auto', textAlign: 'center', alignItems: 'center' }}>
              <div className="icon-tile icon-tile-amber" style={{ width: 56, height: 56 }}>
                <IconGlobe style={{ width: 28, height: 28 }} />
              </div>
              <h1 style={{ margin: 0, fontSize: '1.35rem' }}>{t('guestSessionNotFound')}</h1>
              <p className="secondary" style={{ margin: 0, fontSize: '0.92rem' }}>{sessionError}</p>
              <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>
                {t('guestBackHome')}
              </button>
            </div>
          ) : (
            <form
              className="card stack-md"
              style={{ maxWidth: 480, margin: '36px auto', textAlign: 'center' }}
              onSubmit={handleJoinSubmit}
            >
              <div className="icon-tile icon-tile-accent" style={{ width: 56, height: 56, margin: '0 auto' }}>
                <IconGlobe style={{ width: 28, height: 28 }} />
              </div>
              <div>
                <h1 className="page-title" style={{ fontSize: '1.45rem' }}>{t('guestJoinTitle')}</h1>
                <p className="page-subtitle">{t('guestJoinSubtitle')}</p>
              </div>
              <input
                type="text"
                className="input mono"
                dir="ltr"
                style={{ textAlign: 'center', fontSize: '1.5rem', letterSpacing: '0.18em', textTransform: 'uppercase' }}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="M4K-9P2"
                maxLength={8}
                autoFocus
              />
              {joinErr && <div style={{ color: 'var(--danger)', fontSize: '0.86rem', fontWeight: 600 }}>{joinErr}</div>}
              <div className="row" style={{ justifyContent: 'center', gap: 10 }}>
                <button type="button" className="btn btn-secondary" onClick={() => navigate('/')}>
                  {t('guestBackHome')}
                </button>
                <button type="submit" className="btn btn-primary" disabled={joining || joinCode.trim().length < 6}>
                  {joining ? t('connecting') : t('join')}
                </button>
              </div>
            </form>
          )
        ) : (
          <div className="stack-lg">
            {/* Session Status Strip */}
            <div className="card row-between">
              <div className="stack-sm" style={{ gap: 4 }}>
                <div className="row-wrap" style={{ gap: 8 }}>
                  <span className="chip chip-accent">
                    <IconShield style={{ width: 14, height: 14 }} />
                    {t('activeSession')}
                  </span>
                  <span className="muted" style={{ fontSize: '0.84rem' }}>
                    {peers.length} {t('devicesConnected')}
                  </span>
                </div>
                {editingName ? (
                  <form className="row" onSubmit={saveName} style={{ gap: 6 }}>
                    <input
                      type="text"
                      className="input"
                      style={{ padding: '6px 10px', width: 200 }}
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      maxLength={40}
                      autoFocus
                    />
                    <button type="submit" className="btn btn-primary btn-sm">{t('save')}</button>
                  </form>
                ) : (
                  <div className="row" style={{ gap: 8, fontSize: '0.88rem' }}>
                    <span className="muted">{t('guestDeviceNamePrompt')}:</span>
                    <strong>{deviceName}</strong>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '0 8px', minHeight: 26 }}
                      onClick={() => { setNameDraft(deviceName); setEditingName(true); }}
                    >
                      ✎
                    </button>
                  </div>
                )}
              </div>

              <div className="row-wrap" style={{ gap: 8 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={onLeaveSession}>
                  {t('guestLeave')}
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => window.confirm(t('wsEndConfirm')) && onEndSession()}
                >
                  <IconPower style={{ width: 15, height: 15 }} />
                  <span>{t('wsEndSession')}</span>
                </button>
              </div>
            </div>

            <div className="tabs">
              <button type="button" className={`tab-btn ${tab === 'files' ? 'is-active' : ''}`} onClick={() => setTab('files')}>
                {t('guestTabFiles')}
              </button>
              <button type="button" className={`tab-btn ${tab === 'text' ? 'is-active' : ''}`} onClick={() => setTab('text')}>
                {t('guestTabText')} ({sharedTexts.length})
              </button>
              <button type="button" className={`tab-btn ${tab === 'devices' ? 'is-active' : ''}`} onClick={() => setTab('devices')}>
                {t('guestTabDevices')} ({peers.length})
              </button>
            </div>

            {tab === 'files' && (
              <div className="stack-lg">
                {/* Send box right inside the browser session for bi-directional transfer */}
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    handleFilesSelected(e.target.files);
                    e.target.value = '';
                  }}
                />
                <div
                  className={`dropzone ${isDragOver ? 'is-dragover' : ''}`}
                  style={{ padding: '26px 16px' }}
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragOver(false);
                    handleFilesSelected(e.dataTransfer.files);
                  }}
                >
                  <div className="icon-tile icon-tile-accent">
                    <IconUpload />
                  </div>
                  <h2 className="dropzone-title">{t('guestSendPrompt')}</h2>
                  <p className="dropzone-hint">{t('dropHint')}</p>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}
                  >
                    <IconSend style={{ width: 15, height: 15 }} />
                    <span>{t('selectFiles')}</span>
                  </button>
                </div>

                {/* Live Transfers */}
                {transfers.length > 0 && (
                  <div className="card stack-sm">
                    <h2 className="section-title" style={{ margin: 0 }}>{t('activeTransfers')}</h2>
                    {transfers.map((tr) => (
                      <TransferItem
                        key={tr.id}
                        item={tr}
                        t={t}
                        lang={lang}
                        onCancel={onCancelTransfer}
                      />
                    ))}
                  </div>
                )}

                {/* Received Files */}
                <div className="card stack-sm">
                  <h2 className="section-title" style={{ margin: 0 }}>
                    <IconReceive style={{ width: 18, height: 18, color: 'var(--sky)' }} />
                    {t('receivedFiles')} ({receivedFiles.length})
                  </h2>
                  {receivedFiles.length === 0 ? (
                    <div className="empty-state" style={{ padding: '24px 12px' }}>
                      <IconReceive />
                      <div>{t('noFilesYet')}</div>
                    </div>
                  ) : (
                    receivedFiles.map((file) => (
                      <TransferItem
                        key={file.id}
                        item={{
                          id: file.id,
                          name: file.name,
                          size: file.size,
                          mimeType: file.mimeType,
                          progress: 1,
                          status: 'completed',
                          transport: file.transport,
                          peerName: file.fromName,
                          thumbUrl: file.previewUrl,
                          previewUrl: file.previewUrl
                        }}
                        t={t}
                        lang={lang}
                        onDownload={() => onDownloadFile(file)}
                        onPreview={file.previewUrl ? () => setPreviewItem(file) : null}
                      />
                    ))
                  )}
                </div>
              </div>
            )}

            {tab === 'text' && (
              <TextSharePanel
                t={t}
                lang={lang}
                items={sharedTexts}
                onShareText={onShareText}
                canSend={true}
                showToast={showToast}
              />
            )}

            {tab === 'devices' && (
              <div className="card stack-sm">
                {peers.map((peer) => {
                  const isMe = peer.peerId === peerId;
                  const connState = peerStates[peer.peerId] || 'connecting';
                  return (
                    <div key={peer.peerId} className="peer-row">
                      <div className="peer-avatar">
                        <DeviceIcon type={peer.deviceType} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="row" style={{ gap: 6 }}>
                          <strong>{peer.name}</strong>
                          {isMe && <span className="chip chip-accent" style={{ fontSize: '0.7rem', padding: '1px 8px' }}>{t('you')}</span>}
                          {peer.isHost && <span className="chip chip-amber" style={{ fontSize: '0.7rem', padding: '1px 8px' }}>{t('host')}</span>}
                        </div>
                        <div className="muted" style={{ fontSize: '0.79rem' }}>
                          {peer.os} • {peer.browser}
                        </div>
                      </div>
                      {!isMe && (
                        <span className={`chip ${connState === 'p2p-connected' ? 'chip-emerald' : 'chip-sky'}`}>
                          {connState === 'p2p-connected' ? t('directP2P') : t('serverRelay')}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {previewItem && (
        <div className="modal-backdrop" onClick={() => setPreviewItem(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <strong className="transfer-name">{previewItem.name}</strong>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setPreviewItem(null)}>
                <IconX />
              </button>
            </div>
            <div className="modal-body">
              <img src={previewItem.previewUrl} alt={previewItem.name} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
