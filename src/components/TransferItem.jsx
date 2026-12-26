import React from 'react';
import { formatBytes, formatEta, formatSpeed, getFileBadge } from '../lib/format';
import { IconX, IconReceive, IconEye, IconCheck } from './Icons';

export default function TransferItem({ item, t, lang, onCancel, onDownload, onPreview }) {
  const badge = getFileBadge(item.name, item.mimeType);
  const pct = Math.max(0, Math.min(100, Math.round((item.progress || 0) * 100)));
  const isActive = item.status === 'sending' || item.status === 'receiving' || item.status === 'uploading' || item.status === 'pending';
  const isDone = item.status === 'completed';
  const isFailed = item.status === 'failed' || item.status === 'cancelled';

  const statusLabel =
    item.status === 'uploading'
      ? t('statusUploading')
      : item.status === 'sending'
      ? t('statusSending')
      : item.status === 'receiving'
      ? t('statusReceiving')
      : item.status === 'completed'
      ? t('statusCompleted')
      : item.status === 'cancelled'
      ? t('statusCancelled')
      : item.status === 'failed'
      ? t('statusFailed')
      : t('statusPending');

  const canPreview = isDone && onPreview && (item.mimeType?.startsWith('image/') || item.previewUrl);

  return (
    <div className="transfer-card">
      <div className="transfer-top">
        {item.thumbUrl ? (
          <img src={item.thumbUrl} alt="" className="transfer-thumb" />
        ) : (
          <div className="transfer-thumb mono">{badge.label}</div>
        )}
        <div className="transfer-info">
          <div className="transfer-name" title={item.name}>{item.name}</div>
          <div className="transfer-meta">
            <span className="tabular">{formatBytes(item.size)}</span>
            <span className="file-type-pill">{badge.label}</span>
            <span className={`chip ${item.transport === 'webrtc' ? 'chip-emerald' : 'chip-sky'}`} style={{ padding: '1px 8px', fontSize: '0.72rem' }}>
              {item.transport === 'webrtc' ? t('directP2P') : t('serverRelay')}
            </span>
            {item.peerName && <span>{item.peerName}</span>}
          </div>
        </div>

        <div className="row" style={{ gap: '6px' }}>
          {isActive && onCancel && (
            <button
              type="button"
              className="btn btn-danger btn-icon"
              title={t('cancel')}
              aria-label={t('cancel')}
              onClick={() => onCancel(item.id)}
            >
              <IconX style={{ width: 16, height: 16 }} />
            </button>
          )}
          {canPreview && (
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              title={t('preview')}
              aria-label={t('preview')}
              onClick={() => onPreview(item)}
            >
              <IconEye style={{ width: 16, height: 16 }} />
            </button>
          )}
          {isDone && onDownload && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onDownload(item)}
            >
              <IconReceive style={{ width: 15, height: 15 }} />
              <span>{t('download')}</span>
            </button>
          )}
          {isDone && !onDownload && (
            <span className="chip chip-emerald">
              <IconCheck style={{ width: 14, height: 14 }} />
              {statusLabel}
            </span>
          )}
        </div>
      </div>

      <div className="progress-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div
          className={`progress-fill ${isDone ? 'is-done' : ''} ${isFailed ? 'is-error' : ''}`}
          style={{ width: `${isDone ? 100 : pct}%` }}
        />
      </div>

      <div className="row-between" style={{ fontSize: '0.79rem', color: 'var(--text-muted)' }}>
        <span style={{ color: isFailed ? 'var(--danger)' : isDone ? 'var(--emerald)' : 'var(--text-secondary)', fontWeight: 600 }}>
          {statusLabel} {item.error ? `— ${item.error}` : ''}
        </span>
        <div className="row tabular" style={{ gap: '12px' }}>
          {isActive && item.speed > 0 && (
            <>
              <span>{t('speedLabel')}: {formatSpeed(item.speed)}</span>
              <span>{t('etaLabel')}: {formatEta(item.eta, lang)}</span>
            </>
          )}
          <span style={{ fontWeight: 700 }}>{isDone ? '100%' : `${pct}%`}</span>
        </div>
      </div>
    </div>
  );
}
