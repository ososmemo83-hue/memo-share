import React, { useState } from 'react';
import { copyToClipboard, formatTimestamp, isSafeHttpUrl } from '../lib/format';
import { IconCheck, IconCode, IconCopy, IconExternal, IconFileText, IconLink, IconSend } from './Icons';

export default function TextSharePanel({ t, lang, items = [], onShareText, canSend, showToast }) {
  const [kind, setKind] = useState('text');
  const [title, setTitle] = useState('');
  const [language, setLanguage] = useState('');
  const [content, setContent] = useState('');
  const [copiedId, setCopiedId] = useState(null);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!content.trim() || !canSend) return;
    let resolvedKind = kind;
    if (kind === 'text' && isSafeHttpUrl(content.trim())) {
      resolvedKind = 'link';
    }
    onShareText({
      kind: resolvedKind,
      title: title.trim(),
      language: kind === 'code' ? language.trim() : '',
      content: content
    });
    setTitle('');
    setContent('');
  };

  const handleCopy = async (id, text) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(id);
      showToast(t('copied'), 'success');
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } else {
      showToast(t('toastCopyFailed'), 'error');
    }
  };

  return (
    <div className="stack-md">
      <form className="card stack-md" onSubmit={handleSubmit}>
        <div className="row-between">
          <div className="tabs" role="tablist">
            <button
              type="button"
              className={`tab-btn ${kind === 'text' ? 'is-active' : ''}`}
              onClick={() => setKind('text')}
            >
              <span className="row" style={{ gap: 6 }}>
                <IconFileText style={{ width: 15, height: 15 }} />
                {t('textKindText')}
              </span>
            </button>
            <button
              type="button"
              className={`tab-btn ${kind === 'link' ? 'is-active' : ''}`}
              onClick={() => setKind('link')}
            >
              <span className="row" style={{ gap: 6 }}>
                <IconLink style={{ width: 15, height: 15 }} />
                {t('textKindLink')}
              </span>
            </button>
            <button
              type="button"
              className={`tab-btn ${kind === 'code' ? 'is-active' : ''}`}
              onClick={() => setKind('code')}
            >
              <span className="row" style={{ gap: 6 }}>
                <IconCode style={{ width: 15, height: 15 }} />
                {t('textKindCode')}
              </span>
            </button>
          </div>
        </div>

        <div className={kind === 'code' ? 'grid-2' : 'stack-sm'}>
          <input
            type="text"
            className="input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('textTitlePlaceholder')}
            maxLength={120}
          />
          {kind === 'code' && (
            <input
              type="text"
              className="input mono"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              placeholder={t('textLangPlaceholder')}
              maxLength={32}
            />
          )}
        </div>

        {kind === 'link' ? (
          <input
            type="url"
            className="input mono"
            dir="ltr"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="https://example.com"
          />
        ) : (
          <textarea
            className={`textarea ${kind === 'code' ? 'mono' : ''}`}
            dir={kind === 'code' ? 'ltr' : 'auto'}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={t('textContentPlaceholder')}
          />
        )}

        <div className="row-between">
          <span className="muted" style={{ fontSize: '0.82rem' }}>
            {!canSend ? t('noSessionWarning') : `${content.length} ${lang === 'ar' ? 'حرف' : 'chars'}`}
          </span>
          <button type="submit" className="btn btn-primary" disabled={!canSend || !content.trim()}>
            <IconSend />
            <span>{t('shareNow')}</span>
          </button>
        </div>
      </form>

      <div className="stack-sm">
        {items.length === 0 ? (
          <div className="card empty-state">
            <IconFileText />
            <div>{t('noTextsYet')}</div>
          </div>
        ) : (
          items.map((item) => {
            const safeUrl = isSafeHttpUrl(item.content.trim());
            const isCopied = copiedId === item.id;
            return (
              <div key={item.id} className="text-item">
                <div className="row-between">
                  <div className="row-wrap" style={{ gap: 8 }}>
                    <span className={`chip ${item.kind === 'code' ? 'chip-accent' : item.kind === 'link' ? 'chip-sky' : ''}`}>
                      {item.kind === 'code' ? (item.language || t('textKindCode')) : item.kind === 'link' ? t('textKindLink') : t('textKindText')}
                    </span>
                    {item.title && <strong style={{ fontSize: '0.94rem' }}>{item.title}</strong>}
                    <span className="muted" style={{ fontSize: '0.78rem' }}>
                      {t('sharedBy')}: {item.fromName} • {formatTimestamp(item.createdAt, lang)}
                    </span>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    {safeUrl && (
                      <a
                        href={item.content.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-secondary btn-sm"
                      >
                        <IconExternal style={{ width: 15, height: 15 }} />
                        <span>{t('openLink')}</span>
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleCopy(item.id, item.content)}
                    >
                      {isCopied ? <IconCheck style={{ width: 15, height: 15 }} /> : <IconCopy style={{ width: 15, height: 15 }} />}
                      <span>{isCopied ? t('copied') : t('copy')}</span>
                    </button>
                  </div>
                </div>
                <pre className={`text-content ${item.kind === 'code' || item.kind === 'link' ? 'is-code' : ''}`}>
                  {item.content}
                </pre>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
