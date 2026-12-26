import React from 'react';
import {
  IconGlobe,
  IconHistory,
  IconHome,
  IconMoon,
  IconReceive,
  IconSend,
  IconSettings,
  IconSun,
  IconDownloadApp
} from './Icons';

export default function AppShell({
  route,
  navigate,
  t,
  lang,
  theme,
  onToggleTheme,
  onToggleLang,
  session,
  wsStatus,
  receivedCount,
  canInstall,
  onInstall,
  children
}) {
  const navItems = [
    { path: '/', label: t('navHome'), icon: IconHome },
    { path: '/web-share', label: t('navWebShare'), icon: IconGlobe },
    { path: '/send', label: t('navSend'), icon: IconSend },
    { path: '/receive', label: t('navReceive'), icon: IconReceive, badge: receivedCount > 0 ? receivedCount : null },
    { path: '/history', label: t('navHistory'), icon: IconHistory },
    { path: '/settings', label: t('navSettings'), icon: IconSettings }
  ];

  // Mobile bottom nav fits 5 core tabs cleanly; settings stays in top bar
  const mobileTabs = [
    navItems[0],
    navItems[1],
    navItems[2],
    navItems[3],
    navItems[4]
  ];

  const isActive = (path) => (path === '/' ? route === '/' : route.startsWith(path));

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand" style={{ cursor: 'pointer' }} onClick={() => navigate('/')}>
          <img src="/icons/icon-192.png" alt="memo share" className="brand-mark" />
          <div className="sidebar-brand-text">
            <strong>{t('appName')}</strong>
            <span>{t('appTagline')}</span>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.path}
                type="button"
                className={`sidebar-link ${isActive(item.path) ? 'is-active' : ''}`}
                onClick={() => navigate(item.path)}
              >
                <Icon />
                <span>{item.label}</span>
                {item.badge && <span className="pill-count tabular">{item.badge}</span>}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          {canInstall && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onInstall}>
              <IconDownloadApp style={{ width: 16, height: 16 }} />
              <span>{t('installApp')}</span>
            </button>
          )}
          <div className="row-between" style={{ padding: '0 4px', fontSize: '0.8rem' }}>
            <span className={`chip ${session ? 'chip-emerald' : ''}`}>
              <span className={`status-dot ${session && wsStatus === 'connected' ? 'is-live' : ''}`} />
              {session ? `${t('activeSession')} (${session.formattedCode})` : t('noSession')}
            </span>
          </div>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-brand" style={{ cursor: 'pointer' }} onClick={() => navigate('/')}>
            <img src="/icons/icon-192.png" alt="memo share" className="brand-mark" style={{ width: 30, height: 30 }} />
            <span>{t('appName')}</span>
          </div>

          <div className="row" style={{ gap: 8 }}>
            {session && (
              <button
                type="button"
                className="chip chip-emerald"
                style={{ border: 'none', cursor: 'pointer' }}
                onClick={() => navigate('/web-share')}
              >
                <span className={`status-dot ${wsStatus === 'connected' ? 'is-live' : ''}`} />
                <span className="mono">{session.formattedCode}</span>
              </button>
            )}
          </div>

          <div className="topbar-actions">
            {canInstall && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onInstall}
                title={t('installApp')}
              >
                <IconDownloadApp style={{ width: 15, height: 15 }} />
                <span>{t('installApp')}</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onToggleLang}
              aria-label="Switch language"
            >
              {lang === 'ar' ? 'EN' : 'عربي'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <IconSun style={{ width: 17, height: 17 }} /> : <IconMoon style={{ width: 17, height: 17 }} />}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={() => navigate('/settings')}
              aria-label={t('navSettings')}
              title={t('navSettings')}
            >
              <IconSettings style={{ width: 17, height: 17 }} />
            </button>
          </div>
        </header>

        <main className="page-container" key={route}>
          {children}
        </main>
      </div>

      <nav className="bottom-nav" aria-label="Bottom navigation">
        {mobileTabs.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.path}
              type="button"
              className={`bottom-nav-item ${isActive(item.path) ? 'is-active' : ''}`}
              onClick={() => navigate(item.path)}
            >
              <Icon />
              <span>{item.path === '/web-share' ? (lang === 'ar' ? 'الويب' : 'Web') : item.label}</span>
              {item.badge && <span className="nav-badge tabular">{item.badge}</span>}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
