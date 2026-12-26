import React from 'react';
import { isStandalonePwa } from '../lib/device';
import { IconDownloadApp, IconShield, IconTrash } from '../components/Icons';

export default function SettingsPage({
  t,
  settings,
  onUpdateSettings,
  onClearLocalData,
  canInstall,
  onInstall,
  serverConfig
}) {
  const installed = isStandalonePwa();

  return (
    <div className="stack-lg">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('settingsTitle')}</h1>
          <p className="page-subtitle">{t('settingsSubtitle')}</p>
        </div>
      </div>

      {/* Device & Appearance */}
      <section className="card stack-md">
        <h2 className="section-title" style={{ margin: 0 }}>{t('settingsDeviceSection')}</h2>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="device-name">{t('settingsDeviceName')}</label>
            <input
              id="device-name"
              type="text"
              className="input"
              value={settings.deviceName}
              onChange={(e) => onUpdateSettings({ deviceName: e.target.value })}
              maxLength={48}
            />
          </div>

          <div className="field">
            <label htmlFor="app-language">{t('settingsLanguage')}</label>
            <select
              id="app-language"
              className="select"
              value={settings.language}
              onChange={(e) => onUpdateSettings({ language: e.target.value })}
            >
              <option value="ar">العربية (RTL)</option>
              <option value="en">English (LTR)</option>
            </select>
          </div>
        </div>

        <div className="field" style={{ maxWidth: 320 }}>
          <label htmlFor="app-theme">{t('settingsTheme')}</label>
          <select
            id="app-theme"
            className="select"
            value={settings.theme}
            onChange={(e) => onUpdateSettings({ theme: e.target.value })}
          >
            <option value="dark">{t('themeDark')}</option>
            <option value="light">{t('themeLight')}</option>
            <option value="system">{t('themeSystem')}</option>
          </select>
        </div>
      </section>

      {/* Transfer & Security */}
      <section className="card stack-md">
        <h2 className="section-title" style={{ margin: 0 }}>{t('settingsTransferSection')}</h2>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="transport-pref">{t('settingsTransportPref')}</label>
            <select
              id="transport-pref"
              className="select"
              value={settings.transportPref}
              onChange={(e) => onUpdateSettings({ transportPref: e.target.value })}
            >
              <option value="auto">{t('autoMode')}</option>
              <option value="webrtc">{t('preferP2P')}</option>
              <option value="relay">{t('forceRelay')}</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="default-expiry">{t('settingsDefaultExpiry')}</label>
            <select
              id="default-expiry"
              className="select"
              value={settings.defaultExpiryMinutes}
              onChange={(e) => onUpdateSettings({ defaultExpiryMinutes: Number(e.target.value) })}
            >
              <option value={15}>{t('wsExpiry15')}</option>
              <option value={60}>{t('wsExpiry60')}</option>
              <option value={360}>{t('wsExpiry360')}</option>
              <option value={1440}>{t('wsExpiry1440')}</option>
            </select>
          </div>
        </div>

        <div className="switch-row">
          <div>
            <div style={{ fontWeight: 600, fontSize: '0.93rem' }}>{t('settingsAutoDownload')}</div>
            <div className="muted" style={{ fontSize: '0.82rem' }}>{t('settingsAutoDownloadDesc')}</div>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={Boolean(settings.autoDownload)}
              onChange={(e) => onUpdateSettings({ autoDownload: e.target.checked })}
            />
            <span className="switch-slider" />
          </label>
        </div>
      </section>

      {/* Optional TURN */}
      <section className="card stack-md">
        <div className="row" style={{ gap: 8 }}>
          <IconShield style={{ width: 19, height: 19, color: 'var(--emerald)' }} />
          <h2 className="section-title" style={{ margin: 0 }}>{t('settingsTurnSection')}</h2>
        </div>
        <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
          {t('settingsTurnHint')}
          {serverConfig?.hasTurnConfigured && ' (Server TURN active)'}
        </p>

        <div className="grid-3">
          <div className="field">
            <label htmlFor="turn-url">{t('settingsTurnUrl')}</label>
            <input
              id="turn-url"
              type="text"
              className="input mono"
              dir="ltr"
              placeholder="turn:host:3478"
              value={settings.turnUrl || ''}
              onChange={(e) => onUpdateSettings({ turnUrl: e.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="turn-user">{t('settingsTurnUser')}</label>
            <input
              id="turn-user"
              type="text"
              className="input mono"
              dir="ltr"
              value={settings.turnUsername || ''}
              onChange={(e) => onUpdateSettings({ turnUsername: e.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="turn-pass">{t('settingsTurnPass')}</label>
            <input
              id="turn-pass"
              type="password"
              className="input mono"
              dir="ltr"
              value={settings.turnCredential || ''}
              onChange={(e) => onUpdateSettings({ turnCredential: e.target.value })}
            />
          </div>
        </div>
      </section>

      {/* PWA & Storage */}
      <section className="card stack-md">
        <h2 className="section-title" style={{ margin: 0 }}>{t('settingsStorageSection')}</h2>

        <div className="switch-row">
          <div>
            <div style={{ fontWeight: 600, fontSize: '0.93rem' }}>{t('settingsPwaStatus')}</div>
            <div className="muted" style={{ fontSize: '0.82rem' }}>
              {installed ? t('settingsPwaInstalled') : t('settingsPwaBrowser')}
            </div>
          </div>
          {canInstall ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={onInstall}>
              <IconDownloadApp style={{ width: 15, height: 15 }} />
              <span>{t('installApp')}</span>
            </button>
          ) : !installed ? (
            <span className="chip">{t('installManualHint').slice(0, 32)}…</span>
          ) : (
            <span className="chip chip-emerald">PWA</span>
          )}
        </div>

        <div className="row-wrap" style={{ paddingTop: 6 }}>
          <button type="button" className="btn btn-danger btn-sm" onClick={onClearLocalData}>
            <IconTrash style={{ width: 15, height: 15 }} />
            <span>{t('settingsClearData')}</span>
          </button>
        </div>
      </section>
    </div>
  );
}
