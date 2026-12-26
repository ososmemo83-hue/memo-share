import React, { useEffect, useState } from 'react';
import QrCard from '../components/QrCard';
import { copyToClipboard, formatCountdown } from '../lib/format';
import {
  DeviceIcon,
  IconCheck,
  IconCopy,
  IconExternal,
  IconGlobe,
  IconPower,
  IconReceive,
  IconSend,
  IconShield
} from '../components/Icons';

export default function WebSharePage({
  t,
  lang,
  session,
  peers,
  peerStates,
  peerId,
  defaultExpiryMinutes,
  onCreateSession,
  onEndSession,
  navigate,
  showToast
}) {
  const [expiry, setExpiry] = useState(defaultExpiryMinutes || 60);
  const [creating, setCreating] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [countdown, setCountdown] = useState('');

  useEffect(() => {
    if (!session?.expiresAt) {
      setCountdown('');
      return;
    }
    const tick = () => setCountdown(formatCountdown(session.expiresAt, lang));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [session?.expiresAt, lang]);

  const shareUrl = session
    ? `${window.location.origin}/s/${session.id}?t=${encodeURIComponent(session.token)}`
    : '';

  const handleCreate = async () => {
    setCreating(true);
    try {
      await onCreateSession(expiry);
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async (value, which) => {
    const ok = await copyToClipboard(value);
    if (!ok) {
      showToast(t('toastCopyFailed'), 'error');
      return;
    }
    showToast(t('copied'), 'success');
    if (which === 'link') {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } else {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    }
  };

  const handleEnd = async () => {
    if (window.confirm(t('wsEndConfirm'))) {
      await onEndSession();
    }
  };

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('wsTitle')}</h1>
          <p className="page-subtitle">{t('wsSubtitle')}</p>
        </div>
        {session && (
          <div className="row" style={{ gap: 8 }}>
            <span className="chip chip-emerald tabular">
              <span className="status-dot is-live" />
              {t('wsExpiresIn')}: {countdown}
            </span>
            <button type="button" className="btn btn-danger btn-sm" onClick={handleEnd}>
              <IconPower style={{ width: 15, height: 15 }} />
              <span>{t('wsEndSession')}</span>
            </button>
          </div>
        )}
      </div>

      {!session ? (
        <div className="card-hero stack-md" style={{ maxWidth: 640 }}>
          <div className="icon-tile icon-tile-accent" style={{ width: 56, height: 56 }}>
            <IconGlobe style={{ width: 28, height: 28 }} />
          </div>
          <div className="field" style={{ maxWidth: 320 }}>
            <label htmlFor="session-expiry">{t('wsExpiryLabel')}</label>
            <select
              id="session-expiry"
              className="select"
              value={expiry}
              onChange={(e) => setExpiry(Number(e.target.value))}
            >
              <option value={15}>{t('wsExpiry15')}</option>
              <option value={60}>{t('wsExpiry60')}</option>
              <option value={360}>{t('wsExpiry360')}</option>
              <option value={1440}>{t('wsExpiry1440')}</option>
            </select>
          </div>
          <div>
            <button type="button" className="btn btn-primary" onClick={handleCreate} disabled={creating}>
              <IconGlobe />
              <span>{creating ? t('connecting') : t('wsCreateBtn')}</span>
            </button>
          </div>
          <div className="row" style={{ gap: 8, color: 'var(--text-secondary)', fontSize: '0.84rem' }}>
            <IconShield style={{ width: 17, height: 17, color: 'var(--emerald)', flexShrink: 0 }} />
            <span>{t('wsSecurityNote')}</span>
          </div>
        </div>
      ) : (
        <div className="stack-lg">
          <div className="grid-2">
            {/* Link & Short Code Card */}
            <div className="card stack-md">
              <div className="stack-sm">
                <label className="section-title" style={{ margin: 0 }}>{t('wsCodeLabel')}</label>
                <div className="code-display">{session.formattedCode}</div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleCopy(session.formattedCode, 'code')}
                >
                  {copiedCode ? <IconCheck style={{ width: 15, height: 15 }} /> : <IconCopy style={{ width: 15, height: 15 }} />}
                  <span>{copiedCode ? t('copied') : t('copy')}</span>
                </button>
              </div>

              <div className="divider" />

              <div className="stack-sm">
                <label htmlFor="share-link-input" className="section-title" style={{ margin: 0 }}>{t('wsLinkLabel')}</label>
                <div className="row" style={{ gap: 8 }}>
                  <input
                    id="share-link-input"
                    type="text"
                    readOnly
                    className="input mono"
                    dir="ltr"
                    style={{ fontSize: '0.82rem' }}
                    value={shareUrl}
                    onFocus={(e) => e.target.select()}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => handleCopy(shareUrl, 'link')}
                  >
                    {copiedLink ? <IconCheck /> : <IconCopy />}
                    <span>{copiedLink ? t('copied') : t('copy')}</span>
                  </button>
                </div>
                <div className="row-wrap" style={{ gap: 8 }}>
                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary btn-sm"
                  >
                    <IconExternal style={{ width: 15, height: 15 }} />
                    <span>{t('homeOpenGuestView')}</span>
                  </a>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/send')}>
                    <IconSend style={{ width: 15, height: 15 }} />
                    <span>{t('wsQuickSend')}</span>
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/receive')}>
                    <IconReceive style={{ width: 15, height: 15 }} />
                    <span>{t('wsQuickReceive')}</span>
                  </button>
                </div>
              </div>

              <div className="row" style={{ gap: 8, color: 'var(--text-muted)', fontSize: '0.81rem' }}>
                <IconShield style={{ width: 16, height: 16, color: 'var(--emerald)', flexShrink: 0 }} />
                <span>{t('wsSecurityNote')}</span>
              </div>
            </div>

            {/* QR Code Card */}
            <div className="card stack-md" style={{ alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
              <QrCard value={shareUrl} size={208} />
              <div>
                <div style={{ fontWeight: 700, fontSize: '1rem' }}>memo share</div>
                <p className="muted" style={{ margin: '4px 0 0', fontSize: '0.86rem', maxWidth: 280 }}>
                  {t('wsQrHint')}
                </p>
              </div>
            </div>
          </div>

          {/* Connected Devices */}
          <div className="card stack-md">
            <div className="row-between">
              <h2 className="section-title" style={{ margin: 0 }}>{t('wsConnectedDevices')}</h2>
              <span className="chip chip-accent tabular">{peers.length}</span>
            </div>

            <div className="stack-sm">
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
                        <strong style={{ fontSize: '0.94rem' }}>{peer.name}</strong>
                        {isMe && <span className="chip chip-accent" style={{ fontSize: '0.7rem', padding: '1px 8px' }}>{t('you')}</span>}
                        {peer.isHost && <span className="chip chip-amber" style={{ fontSize: '0.7rem', padding: '1px 8px' }}>{t('host')}</span>}
                      </div>
                      <div className="muted" style={{ fontSize: '0.79rem' }}>
                        {t(peer.deviceType === 'phone' ? 'devicePhone' : peer.deviceType === 'tablet' ? 'deviceTablet' : 'deviceDesktop')} • {peer.os} • {peer.browser}
                      </div>
                    </div>
                    {!isMe && (
                      <span className={`chip ${connState === 'p2p-connected' ? 'chip-emerald' : 'chip-sky'}`}>
                        <span className={`status-dot ${connState === 'p2p-connected' ? 'is-live' : ''}`} />
                        {connState === 'p2p-connected' ? t('directP2P') : t('serverRelay')}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {peers.length <= 1 && (
              <div className="muted" style={{ fontSize: '0.86rem', textAlign: 'center', padding: '6px 0' }}>
                {t('wsWaitingPeer')}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
