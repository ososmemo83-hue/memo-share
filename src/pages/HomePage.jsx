import React, { useState } from 'react';
import { formatBytes, formatTimestamp } from '../lib/format';
import {
  DeviceIcon,
  IconDownloadApp,
  IconExternal,
  IconGlobe,
  IconHistory,
  IconQr,
  IconReceive,
  IconSend,
  IconShield
} from '../components/Icons';

export default function HomePage({
  t,
  lang,
  navigate,
  session,
  peers,
  peerStates,
  peerId,
  history,
  onJoinByCode,
  canInstall,
  onInstall
}) {
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');

  const otherPeers = peers.filter((p) => p.peerId !== peerId);

  const handleJoin = async (e) => {
    e.preventDefault();
    if (!code.trim()) return;
    setError('');
    setJoining(true);
    try {
      await onJoinByCode(code.trim());
      setCode('');
    } catch (err) {
      setError(err.message || t('guestInvalidCode'));
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="stack-lg">
      {canInstall && (
        <div className="install-banner">
          <div className="row" style={{ gap: 12 }}>
            <div className="icon-tile icon-tile-accent" style={{ width: 42, height: 42 }}>
              <IconDownloadApp />
            </div>
            <span style={{ fontWeight: 600, fontSize: '0.92rem' }}>{t('installBannerText')}</span>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={onInstall}>
            <IconDownloadApp style={{ width: 15, height: 15 }} />
            <span>{t('installApp')}</span>
          </button>
        </div>
      )}

      {/* Primary Hero */}
      <section className="card-hero stack-md">
        <div className="row-between" style={{ alignItems: 'flex-start' }}>
          <div style={{ maxWidth: 620 }}>
            <h1 className="page-title">{t('homeWelcomeTitle')}</h1>
            <p className="page-subtitle" style={{ marginTop: 8 }}>{t('homeWelcomeDesc')}</p>
          </div>
          <div className="chip chip-emerald" style={{ padding: '6px 12px' }}>
            <IconShield style={{ width: 15, height: 15 }} />
            <span>WebRTC + Relay</span>
          </div>
        </div>

        <div className="row-wrap" style={{ gap: 10 }}>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/web-share')}>
            <IconGlobe />
            <span>{t('homeStartWebShare')}</span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => navigate('/send')}>
            <IconSend />
            <span>{t('homeSendCardTitle')}</span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => navigate('/receive')}>
            <IconReceive />
            <span>{t('homeReceiveCardTitle')}</span>
          </button>
        </div>
      </section>

      {/* Separate Send & Receive Cards */}
      <section className="grid-2">
        <div className="card card-interactive stack-sm" onClick={() => navigate('/send')} role="button" tabIndex={0}>
          <div className="row-between">
            <div className="icon-tile icon-tile-accent">
              <IconSend />
            </div>
            <span className="chip chip-accent">P2P / Chunks</span>
          </div>
          <h2 style={{ margin: '6px 0 0', fontSize: '1.15rem' }}>{t('homeSendCardTitle')}</h2>
          <p className="secondary" style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.55 }}>
            {t('homeSendCardDesc')}
          </p>
        </div>

        <div className="card card-interactive stack-sm" onClick={() => navigate('/receive')} role="button" tabIndex={0}>
          <div className="row-between">
            <div className="icon-tile icon-tile-sky">
              <IconReceive />
            </div>
            <span className="chip chip-sky">{t('directP2P')}</span>
          </div>
          <h2 style={{ margin: '6px 0 0', fontSize: '1.15rem' }}>{t('homeReceiveCardTitle')}</h2>
          <p className="secondary" style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.55 }}>
            {t('homeReceiveCardDesc')}
          </p>
        </div>
      </section>

      {/* Active Session & Join by Code */}
      <section className="grid-2">
        <div className="card stack-md">
          <div className="row-between">
            <h2 className="section-title" style={{ margin: 0 }}>
              <IconQr style={{ width: 19, height: 19, color: 'var(--accent)' }} />
              {t('homeActiveDevices')}
            </h2>
            {session && (
              <span className="chip chip-emerald mono">{session.formattedCode}</span>
            )}
          </div>

          {!session ? (
            <div className="empty-state" style={{ padding: '20px 10px' }}>
              <IconGlobe />
              <div style={{ fontSize: '0.9rem' }}>{t('noSession')}</div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('/web-share')}>
                {t('wsCreateBtn')}
              </button>
            </div>
          ) : (
            <div className="stack-sm">
              {otherPeers.length === 0 ? (
                <p className="muted" style={{ margin: 0, fontSize: '0.88rem' }}>{t('homeNoDevices')}</p>
              ) : (
                otherPeers.map((peer) => {
                  const st = peerStates[peer.peerId] || 'connecting';
                  return (
                    <div className="peer-row" key={peer.peerId}>
                      <div className="peer-avatar">
                        <DeviceIcon type={peer.deviceType} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{peer.name}</div>
                        <div className="muted" style={{ fontSize: '0.78rem' }}>
                          {peer.os} • {peer.browser}
                        </div>
                      </div>
                      <span className={`chip ${st === 'p2p-connected' ? 'chip-emerald' : 'chip-sky'}`}>
                        {st === 'p2p-connected' ? t('directP2P') : t('serverRelay')}
                      </span>
                    </div>
                  );
                })
              )}
              <div className="row-wrap" style={{ marginTop: 4 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/web-share')}>
                  {t('homeManageSession')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => navigate(`/s/${session.id}?t=${encodeURIComponent(session.token)}`)}
                >
                  <IconExternal style={{ width: 14, height: 14 }} />
                  <span>{t('homeOpenGuestView')}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <form className="card stack-md" onSubmit={handleJoin}>
          <div>
            <h2 className="section-title" style={{ margin: 0 }}>{t('homeJoinTitle')}</h2>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: '0.88rem' }}>{t('homeJoinDesc')}</p>
          </div>

          <div className="row" style={{ gap: 10 }}>
            <input
              type="text"
              className="input mono"
              dir="ltr"
              style={{ textAlign: 'center', fontSize: '1.1rem', letterSpacing: '0.12em', textTransform: 'uppercase' }}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder={t('homeJoinPlaceholder')}
              maxLength={8}
            />
            <button type="submit" className="btn btn-primary" disabled={joining || code.trim().length < 6}>
              {joining ? t('connecting') : t('join')}
            </button>
          </div>
          {error && <div style={{ color: 'var(--danger)', fontSize: '0.84rem', fontWeight: 600 }}>{error}</div>}
        </form>
      </section>

      {/* Recent Transfers */}
      <section className="card stack-sm">
        <div className="row-between">
          <h2 className="section-title" style={{ margin: 0 }}>
            <IconHistory style={{ width: 19, height: 19, color: 'var(--sky)' }} />
            {t('homeRecentTitle')}
          </h2>
          {history.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/history')}>
              {t('all')}
            </button>
          )}
        </div>
        {history.length === 0 ? (
          <p className="muted" style={{ margin: '6px 0', fontSize: '0.9rem' }}>{t('homeNoRecent')}</p>
        ) : (
          <div className="stack-sm">
            {history.slice(0, 5).map((item) => (
              <div key={item.id} className="peer-row" style={{ padding: '10px 12px' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="transfer-name" style={{ fontSize: '0.9rem' }}>{item.name || item.title || item.content?.slice(0, 50)}</div>
                  <div className="muted" style={{ fontSize: '0.78rem' }}>
                    {item.kind === 'text' ? t('textKindText') : formatBytes(item.size)} • {formatTimestamp(item.timestamp, lang)}
                  </div>
                </div>
                <span className={`chip ${item.direction === 'sent' ? 'chip-accent' : 'chip-sky'}`}>
                  {item.direction === 'sent' ? t('directionSent') : t('directionReceived')}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
