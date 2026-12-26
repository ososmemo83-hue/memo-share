import React, { useMemo, useState } from 'react';
import { getCachedBlob } from '../lib/db';
import { copyToClipboard, formatBytes, formatTimestamp, triggerBlobDownload } from '../lib/format';
import { IconCopy, IconHistory, IconReceive, IconTrash } from '../components/Icons';

export default function HistoryPage({ t, lang, history, onClearHistory, onDeleteEntry, showToast }) {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return history.filter((item) => {
      if (filter === 'sent' && item.direction !== 'sent') return false;
      if (filter === 'received' && item.direction !== 'received') return false;
      if (filter === 'text' && item.kind !== 'text') return false;
      if (q) {
        const hay = `${item.name || ''} ${item.title || ''} ${item.content || ''} ${item.peerName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [history, filter, query]);

  const handleRedownload = async (item) => {
    const cached = await getCachedBlob(item.id);
    if (cached?.blob) {
      triggerBlobDownload(cached.blob, cached.name || item.name);
      return;
    }
    showToast(lang === 'ar' ? 'الملف غير محفوظ محليًا (أكبر من 20 ميجا أو تم مسحه)' : 'File not cached locally (>20 MB or cleared)', 'error');
  };

  const handleCopyText = async (item) => {
    const ok = await copyToClipboard(item.content || '');
    showToast(ok ? t('copied') : t('toastCopyFailed'), ok ? 'success' : 'error');
  };

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('historyTitle')}</h1>
          <p className="page-subtitle">{t('historySubtitle')}</p>
        </div>
        {history.length > 0 && (
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={() => window.confirm(t('historyClearConfirm')) && onClearHistory()}
          >
            <IconTrash style={{ width: 15, height: 15 }} />
            <span>{t('historyClear')}</span>
          </button>
        )}
      </div>

      <div className="row-between">
        <div className="tabs">
          {[
            ['all', t('historyFilterAll')],
            ['sent', t('historyFilterSent')],
            ['received', t('historyFilterReceived')],
            ['text', t('historyFilterText')]
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`tab-btn ${filter === key ? 'is-active' : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <input
          type="search"
          className="input"
          style={{ maxWidth: 260 }}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('historySearch')}
        />
      </div>

      {filtered.length === 0 ? (
        <div className="card empty-state">
          <IconHistory />
          <div>{t('historyEmpty')}</div>
        </div>
      ) : (
        <div className="stack-sm">
          {filtered.map((item) => (
            <div key={item.id} className="card" style={{ padding: '14px 16px' }}>
              <div className="row-between">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="transfer-name">
                    {item.kind === 'text' ? (item.title || item.content?.slice(0, 70)) : item.name}
                  </div>
                  <div className="transfer-meta">
                    <span className={`chip ${item.direction === 'sent' ? 'chip-accent' : 'chip-sky'}`} style={{ padding: '1px 8px', fontSize: '0.72rem' }}>
                      {item.direction === 'sent' ? t('directionSent') : t('directionReceived')}
                    </span>
                    {item.transport && (
                      <span className={`chip ${item.transport === 'webrtc' ? 'chip-emerald' : 'chip-amber'}`} style={{ padding: '1px 8px', fontSize: '0.72rem' }}>
                        {item.transport === 'webrtc' ? t('directP2P') : t('serverRelay')}
                      </span>
                    )}
                    {item.kind !== 'text' && <span className="tabular">{formatBytes(item.size)}</span>}
                    {item.peerName && <span>{item.peerName}</span>}
                    <span>{formatTimestamp(item.timestamp, lang)}</span>
                  </div>
                </div>

                <div className="row" style={{ gap: 6 }}>
                  {item.kind === 'text' ? (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleCopyText(item)}>
                      <IconCopy style={{ width: 14, height: 14 }} />
                      <span>{t('copy')}</span>
                    </button>
                  ) : item.hasCachedBlob ? (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleRedownload(item)}>
                      <IconReceive style={{ width: 14, height: 14 }} />
                      <span>{t('download')}</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    title={t('delete')}
                    aria-label={t('delete')}
                    onClick={() => onDeleteEntry(item.id)}
                  >
                    <IconTrash style={{ width: 15, height: 15 }} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
