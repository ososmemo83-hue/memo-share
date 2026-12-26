import React, { useState } from 'react';
import TransferItem from '../components/TransferItem';
import TextSharePanel from '../components/TextSharePanel';
import { IconGlobe, IconReceive, IconX } from '../components/Icons';

export default function ReceivePage({
  t,
  lang,
  session,
  transfers,
  receivedFiles,
  sharedTexts,
  onDownloadFile,
  onCancelTransfer,
  onShareText,
  navigate,
  showToast
}) {
  const [tab, setTab] = useState('files');
  const [previewItem, setPreviewItem] = useState(null);

  const incomingActive = transfers.filter(
    (tr) => tr.direction === 'received' && tr.status !== 'completed'
  );

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('receiveTitle')}</h1>
          <p className="page-subtitle">{t('receiveSubtitle')}</p>
        </div>
        {session && (
          <span className="chip chip-emerald">
            <span className="status-dot is-live" />
            {t('waitingIncoming')}
          </span>
        )}
      </div>

      {!session && (
        <div className="install-banner" style={{ background: 'var(--sky-soft)', borderColor: 'rgba(2, 132, 199, 0.25)' }}>
          <span style={{ fontWeight: 600, fontSize: '0.92rem' }}>{t('noSessionWarning')}</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('/web-share')}>
            <IconGlobe style={{ width: 15, height: 15 }} />
            <span>{t('wsCreateBtn')}</span>
          </button>
        </div>
      )}

      <div className="tabs">
        <button type="button" className={`tab-btn ${tab === 'files' ? 'is-active' : ''}`} onClick={() => setTab('files')}>
          {t('receivedFiles')} ({receivedFiles.length})
        </button>
        <button type="button" className={`tab-btn ${tab === 'text' ? 'is-active' : ''}`} onClick={() => setTab('text')}>
          {t('receivedTexts')} ({sharedTexts.length})
        </button>
      </div>

      {tab === 'files' ? (
        <div className="stack-md">
          {incomingActive.length > 0 && (
            <div className="card stack-sm">
              <h2 className="section-title" style={{ margin: 0 }}>{t('activeTransfers')}</h2>
              {incomingActive.map((item) => (
                <TransferItem
                  key={item.id}
                  item={item}
                  t={t}
                  lang={lang}
                  onCancel={onCancelTransfer}
                />
              ))}
            </div>
          )}

          <div className="card stack-md">
            <div className="row-between">
              <h2 className="section-title" style={{ margin: 0 }}>{t('receivedFiles')}</h2>
              <span className="muted" style={{ fontSize: '0.82rem' }}>{t('downloadAllHint')}</span>
            </div>

            {receivedFiles.length === 0 ? (
              <div className="empty-state">
                <IconReceive />
                <strong>{t('waitingIncoming')}</strong>
                <div style={{ fontSize: '0.88rem', maxWidth: 360 }}>{t('waitingIncomingDesc')}</div>
              </div>
            ) : (
              <div className="stack-sm">
                {receivedFiles.map((file) => (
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
                ))}
              </div>
            )}
          </div>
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
