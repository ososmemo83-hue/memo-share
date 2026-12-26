import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppShell from './components/AppShell';
import ToastContainer from './components/Toast';
import HomePage from './pages/HomePage';
import WebSharePage from './pages/WebSharePage';
import SendPage from './pages/SendPage';
import ReceivePage from './pages/ReceivePage';
import SessionPage from './pages/SessionPage';
import HistoryPage from './pages/HistoryPage';
import SettingsPage from './pages/SettingsPage';
import { getTranslator } from './i18n/translations';
import { detectDeviceInfo, getPeerId, loadSettings, saveSettings } from './lib/device';
import { SignalingClient } from './lib/wsClient';
import { TransferEngine } from './lib/transferEngine';
import {
  addHistoryEntry,
  cacheBlob,
  clearAllLocalData,
  deleteHistoryEntry,
  getHistoryEntries
} from './lib/db';
import { triggerBlobDownload, triggerUrlDownload } from './lib/format';

const ACTIVE_SESSION_KEY = 'memo-share-active-session';

function parseLocation() {
  const path = window.location.pathname || '/';
  const search = new URLSearchParams(window.location.search);
  const match = /^\/s\/([^/]+)$/.exec(path);
  return {
    path,
    sessionRouteId: match ? match[1] : null,
    sessionRouteToken: search.get('t') || ''
  };
}

function resolveTheme(pref) {
  if (pref === 'system') {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return pref === 'light' ? 'light' : 'dark';
}

export default function App() {
  const deviceInfo = useMemo(() => detectDeviceInfo(), []);
  const peerId = useMemo(() => getPeerId(), []);

  const [settings, setSettings] = useState(() => loadSettings());
  const [routeState, setRouteState] = useState(() => parseLocation());
  const [splashVisible, setSplashVisible] = useState(true);

  const [serverConfig, setServerConfig] = useState(null);
  const [session, setSession] = useState(null);
  const [sessionError, setSessionError] = useState('');
  const [wsStatus, setWsStatus] = useState('disconnected');
  const [peers, setPeers] = useState([]);
  const [peerStates, setPeerStates] = useState({});
  const [transfers, setTransfers] = useState([]);
  const [receivedFiles, setReceivedFiles] = useState([]);
  const [sharedTexts, setSharedTexts] = useState([]);
  const [history, setHistory] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [installPrompt, setInstallPrompt] = useState(null);

  const signalingRef = useRef(null);
  const engineRef = useRef(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const lang = settings.language || 'ar';
  const effectiveTheme = resolveTheme(settings.theme);
  const t = useMemo(() => getTranslator(lang), [lang]);
  const tRef = useRef(t);
  tRef.current = t;

  const showToast = useCallback((message, type = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3400);
  }, []);

  // Apply theme & RTL/LTR direction immediately
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.setAttribute('data-theme', effectiveTheme);
    document.title = lang === 'ar' ? 'memo share — مشاركة الملفات والبيانات' : 'memo share — Fast File & Data Sharing';
  }, [lang, effectiveTheme]);

  // Splash fade-out
  useEffect(() => {
    const timer = setTimeout(() => setSplashVisible(false), 320);
    return () => clearTimeout(timer);
  }, []);

  // Capture PWA install prompt
  useEffect(() => {
    const onPrompt = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // Load server ICE config & IndexedDB history
  useEffect(() => {
    fetch('/api/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => data && setServerConfig(data))
      .catch(() => {});
    getHistoryEntries().then(setHistory);
  }, []);

  // Handle browser back/forward navigation
  useEffect(() => {
    const onPop = () => setRouteState(parseLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to) => {
    window.history.pushState({}, '', to);
    setRouteState(parseLocation());
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const buildIceServers = useCallback(() => {
    const base = serverConfig?.iceServers ? [...serverConfig.iceServers] : [
      { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }
    ];
    if (settingsRef.current.turnUrl?.trim()) {
      const turn = { urls: [settingsRef.current.turnUrl.trim()] };
      if (settingsRef.current.turnUsername?.trim()) turn.username = settingsRef.current.turnUsername.trim();
      if (settingsRef.current.turnCredential?.trim()) turn.credential = settingsRef.current.turnCredential.trim();
      base.push(turn);
    }
    return base;
  }, [serverConfig]);

  const disconnectSessionClients = useCallback(() => {
    if (engineRef.current) {
      engineRef.current.destroy();
      engineRef.current = null;
    }
    if (signalingRef.current) {
      signalingRef.current.close();
      signalingRef.current = null;
    }
    setWsStatus('disconnected');
    setPeers([]);
    setPeerStates({});
  }, []);

  const refreshHistory = useCallback(async () => {
    setHistory(await getHistoryEntries());
  }, []);

  const upsertTransfer = useCallback((update) => {
    setTransfers((prev) => {
      const idx = prev.findIndex((x) => x.id === update.id);
      if (idx === -1) return [update, ...prev].slice(0, 60);
      const next = [...prev];
      next[idx] = { ...next[idx], ...update };
      return next;
    });

    if (update.status === 'completed' || update.status === 'cancelled' || update.status === 'failed') {
      if (update.direction === 'sent') {
        addHistoryEntry({
          id: update.id,
          kind: 'file',
          direction: 'sent',
          name: update.name,
          size: update.size,
          mimeType: update.mimeType,
          transport: update.transport,
          peerName: update.peerName,
          status: update.status,
          timestamp: Date.now()
        }).then(refreshHistory);
      }
    }
  }, [refreshHistory]);

  const appendReceivedFile = useCallback(async (fileItem) => {
    setReceivedFiles((prev) => {
      if (prev.some((x) => x.id === fileItem.id)) return prev;
      return [fileItem, ...prev];
    });

    let hasCached = false;
    if (fileItem.blob) {
      hasCached = await cacheBlob(fileItem.id, fileItem.blob, fileItem.name, fileItem.mimeType);
    }

    await addHistoryEntry({
      id: fileItem.id,
      kind: 'file',
      direction: 'received',
      name: fileItem.name,
      size: fileItem.size,
      mimeType: fileItem.mimeType,
      transport: fileItem.transport,
      peerName: fileItem.fromName,
      status: 'completed',
      hasCachedBlob: hasCached,
      timestamp: fileItem.receivedAt || Date.now()
    });
    refreshHistory();

    showToast(`${tRef.current('toastFileReceived')}: ${fileItem.name}`, 'success');

    if (settingsRef.current.autoDownload) {
      if (fileItem.blob) {
        triggerBlobDownload(fileItem.blob, fileItem.name);
      } else if (fileItem.downloadUrl) {
        triggerUrlDownload(fileItem.downloadUrl, fileItem.name);
      }
    }
  }, [refreshHistory, showToast]);

  const connectToSession = useCallback((sess, { isHost = false } = {}) => {
    disconnectSessionClients();
    setSessionError('');
    setSession(sess);
    setSharedTexts(sess.texts || []);

    // Restore any relay files already uploaded to this session
    if (Array.isArray(sess.relayFiles) && sess.relayFiles.length > 0) {
      const existingRelay = sess.relayFiles
        .filter((f) => f.fromPeerId !== peerId)
        .map((f) => {
          const url = `/api/sessions/${sess.id}/files/${f.fileId}/download?token=${encodeURIComponent(sess.token)}`;
          return {
            id: f.fileId,
            name: f.name,
            size: f.size,
            mimeType: f.mimeType,
            fromPeerId: f.fromPeerId,
            fromName: f.fromName,
            transport: 'relay',
            downloadUrl: url,
            previewUrl: f.mimeType?.startsWith('image/') ? `${url}&inline=1` : null,
            receivedAt: f.createdAt
          };
        });
      setReceivedFiles(existingRelay);
    } else {
      setReceivedFiles([]);
    }

    try {
      sessionStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify({ ...sess, isHost }));
    } catch {
      // ignore
    }

    let engine = null;
    const signaling = new SignalingClient({
      sessionId: sess.id,
      token: sess.token,
      peerId,
      deviceInfo,
      deviceName: settingsRef.current.deviceName,
      isHost,
      onStatusChange: (st) => setWsStatus(st),
      onMessage: (msg) => {
        switch (msg.type) {
          case 'welcome': {
            const list = msg.session?.peers || [];
            setPeers(list);
            if (Array.isArray(msg.session?.texts)) {
              setSharedTexts(msg.session.texts);
            }
            // Initiate WebRTC P2P connections to existing peers (deterministic tie-breaker avoids glare)
            if (engine) {
              for (const p of list) {
                if (p.peerId !== peerId && peerId > p.peerId) {
                  engine.ensurePeer(p.peerId, true);
                }
              }
            }
            break;
          }
          case 'peer-joined': {
            setPeers(msg.peers || []);
            if (engine && msg.peer && msg.peer.peerId !== peerId && peerId > msg.peer.peerId) {
              engine.ensurePeer(msg.peer.peerId, true);
            }
            break;
          }
          case 'peer-updated': {
            setPeers(msg.peers || []);
            break;
          }
          case 'peer-left': {
            setPeers(msg.peers || []);
            if (engine && msg.peerId) engine.closePeer(msg.peerId);
            setPeerStates((prev) => {
              const next = { ...prev };
              delete next[msg.peerId];
              return next;
            });
            break;
          }
          case 'webrtc-offer':
          case 'webrtc-answer':
          case 'webrtc-ice':
          case 'transfer-cancel': {
            engine?.handleSignaling(msg);
            break;
          }
          case 'relay-file-ready': {
            const f = msg.file;
            if (!f || f.fromPeerId === peerId) break;
            const url = `/api/sessions/${sess.id}/files/${f.fileId}/download?token=${encodeURIComponent(sess.token)}`;
            appendReceivedFile({
              id: f.fileId,
              name: f.name,
              size: f.size,
              mimeType: f.mimeType,
              fromPeerId: f.fromPeerId,
              fromName: f.fromName,
              transport: 'relay',
              downloadUrl: url,
              previewUrl: f.mimeType?.startsWith('image/') ? `${url}&inline=1` : null,
              receivedAt: f.createdAt || Date.now()
            });
            break;
          }
          case 'text-shared': {
            if (!msg.item) break;
            setSharedTexts((prev) => {
              if (prev.some((x) => x.id === msg.item.id)) return prev;
              return [msg.item, ...prev];
            });
            const dir = msg.item.fromPeerId === peerId ? 'sent' : 'received';
            addHistoryEntry({
              id: `txt-${msg.item.id}`,
              kind: 'text',
              direction: dir,
              title: msg.item.title || msg.item.kind,
              content: msg.item.content,
              peerName: msg.item.fromName,
              timestamp: msg.item.createdAt || Date.now()
            }).then(refreshHistory);
            if (dir === 'received') {
              showToast(tRef.current('toastTextShared'), 'info');
            }
            break;
          }
          case 'session-ended': {
            disconnectSessionClients();
            setSession(null);
            setSessionError(
              msg.reason === 'expired'
                ? tRef.current('toastSessionExpired')
                : tRef.current('guestSessionEnded')
            );
            try {
              sessionStorage.removeItem(ACTIVE_SESSION_KEY);
            } catch {
              // ignore
            }
            showToast(
              msg.reason === 'expired'
                ? tRef.current('toastSessionExpired')
                : tRef.current('toastSessionEnded'),
              'info'
            );
            break;
          }
          default:
            break;
        }
      }
    });

    engine = new TransferEngine({
      sessionId: sess.id,
      token: sess.token,
      peerId,
      deviceName: settingsRef.current.deviceName,
      signaling,
      iceServers: buildIceServers(),
      transportPref: settingsRef.current.transportPref,
      onTransferUpdate: upsertTransfer,
      onFileReceived: (item) => {
        const previewUrl = item.mimeType?.startsWith('image/') && item.blob
          ? URL.createObjectURL(item.blob)
          : null;
        appendReceivedFile({ ...item, previewUrl });
      },
      onPeerConnectionState: (remoteId, st) => {
        setPeerStates((prev) => ({ ...prev, [remoteId]: st }));
      },
      onFallbackNotice: () => {
        showToast(tRef.current('toastFallbackUsed'), 'info');
      }
    });

    signalingRef.current = signaling;
    engineRef.current = engine;
    signaling.connect();
  }, [
    appendReceivedFile,
    buildIceServers,
    deviceInfo,
    disconnectSessionClients,
    peerId,
    refreshHistory,
    showToast,
    upsertTransfer
  ]);

  // Keep engine synced with settings updates
  useEffect(() => {
    engineRef.current?.setTransportPref(settings.transportPref);
    engineRef.current?.setDeviceName(settings.deviceName);
    engineRef.current?.setIceServers(buildIceServers());
  }, [settings.transportPref, settings.deviceName, buildIceServers]);

  // Auto-join session from URL `/s/:id?t=...` OR restore from sessionStorage on reload
  useEffect(() => {
    let cancelled = false;

    async function bootSession() {
      if (routeState.sessionRouteId) {
        const sid = routeState.sessionRouteId;
        const tok = routeState.sessionRouteToken;
        if (sessionRef.current?.id === sid) return;
        if (!tok) {
          setSessionError(tRef.current('guestSessionNotFound'));
          return;
        }
        try {
          const res = await fetch(`/api/sessions/${encodeURIComponent(sid)}?token=${encodeURIComponent(tok)}`);
          if (!res.ok) throw new Error(tRef.current('guestSessionNotFound'));
          const data = await res.json();
          if (!cancelled) {
            connectToSession({ ...data.session, token: tok }, { isHost: false });
          }
        } catch (err) {
          if (!cancelled) setSessionError(err.message || tRef.current('guestSessionNotFound'));
        }
        return;
      }

      if (!sessionRef.current) {
        try {
          const raw = sessionStorage.getItem(ACTIVE_SESSION_KEY);
          if (!raw) return;
          const saved = JSON.parse(raw);
          if (!saved?.id || !saved?.token) return;
          const res = await fetch(`/api/sessions/${encodeURIComponent(saved.id)}?token=${encodeURIComponent(saved.token)}`);
          if (!res.ok) {
            sessionStorage.removeItem(ACTIVE_SESSION_KEY);
            return;
          }
          const data = await res.json();
          if (!cancelled) {
            connectToSession({ ...data.session, token: saved.token }, { isHost: Boolean(saved.isHost) });
          }
        } catch {
          // ignore
        }
      }
    }

    bootSession();
    return () => {
      cancelled = true;
    };
  }, [routeState.sessionRouteId, routeState.sessionRouteToken, connectToSession]);

  // Cleanup on unmount
  useEffect(() => {
    return () => disconnectSessionClients();
  }, [disconnectSessionClients]);

  // Actions
  const handleUpdateSettings = useCallback((patch) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      if (patch.deviceName && signalingRef.current) {
        signalingRef.current.rename(patch.deviceName);
      }
      return next;
    });
  }, []);

  const handleToggleTheme = useCallback(() => {
    handleUpdateSettings({ theme: effectiveTheme === 'dark' ? 'light' : 'dark' });
  }, [effectiveTheme, handleUpdateSettings]);

  const handleToggleLang = useCallback(() => {
    handleUpdateSettings({ language: lang === 'ar' ? 'en' : 'ar' });
  }, [lang, handleUpdateSettings]);

  const handleCreateSession = useCallback(async (expiryMinutes) => {
    const res = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expiryMinutes: expiryMinutes || settingsRef.current.defaultExpiryMinutes,
        hostName: settingsRef.current.deviceName
      })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const msg = err.error || (settingsRef.current.language === 'ar' ? `تعذر إنشاء الجلسة (${res.status})` : `Failed to create session (${res.status})`);
      showToast(msg, 'error');
      return;
    }
    const data = await res.json();
    connectToSession(data.session, { isHost: true });
    showToast(tRef.current('toastSessionCreated'), 'success');
  }, [connectToSession, showToast]);

  const handleJoinByCode = useCallback(async (code) => {
    const res = await fetch('/api/sessions/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code })
    });
    if (!res.ok) {
      throw new Error(tRef.current('guestInvalidCode'));
    }
    const data = await res.json();
    connectToSession(data.session, { isHost: false });
    navigate(`/s/${data.session.id}?t=${encodeURIComponent(data.session.token)}`);
  }, [connectToSession, navigate]);

  const handleEndSession = useCallback(async () => {
    const current = sessionRef.current;
    disconnectSessionClients();
    setSession(null);
    setTransfers([]);
    setReceivedFiles([]);
    setSharedTexts([]);
    try {
      sessionStorage.removeItem(ACTIVE_SESSION_KEY);
    } catch {
      // ignore
    }
    if (current) {
      await fetch(`/api/sessions/${current.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${current.token}` }
      }).catch(() => {});
    }
    showToast(tRef.current('toastSessionEnded'), 'info');
    if (routeState.sessionRouteId) {
      navigate('/');
    }
  }, [disconnectSessionClients, navigate, routeState.sessionRouteId, showToast]);

  const handleLeaveSession = useCallback(() => {
    disconnectSessionClients();
    setSession(null);
    setSessionError('');
    setTransfers([]);
    setReceivedFiles([]);
    setSharedTexts([]);
    try {
      sessionStorage.removeItem(ACTIVE_SESSION_KEY);
    } catch {
      // ignore
    }
    navigate('/');
  }, [disconnectSessionClients, navigate]);

  const handleSendFiles = useCallback(async (files, targetOpts) => {
    if (!engineRef.current || !sessionRef.current) {
      showToast(tRef.current('noSessionWarning'), 'error');
      return;
    }
    showToast(tRef.current('toastFileQueued'), 'info');
    for (const file of files) {
      await engineRef.current.sendFile(file, targetOpts);
    }
  }, [showToast]);

  const handleCancelTransfer = useCallback((transferId) => {
    const ok = engineRef.current?.cancelTransfer(transferId);
    if (ok) showToast(tRef.current('toastTransferCancelled'), 'info');
  }, [showToast]);

  const handleDownloadFile = useCallback((fileItem) => {
    if (fileItem.blob) {
      triggerBlobDownload(fileItem.blob, fileItem.name);
    } else if (fileItem.downloadUrl) {
      triggerUrlDownload(fileItem.downloadUrl, fileItem.name);
    }
  }, []);

  const handleShareText = useCallback(async (payload) => {
    const current = sessionRef.current;
    if (!current) return;
    const sentViaWs = signalingRef.current?.send({
      type: 'text-share',
      ...payload
    });
    if (!sentViaWs) {
      await fetch(`/api/sessions/${current.id}/texts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${current.token}`
        },
        body: JSON.stringify({
          ...payload,
          fromPeerId: peerId,
          fromName: settingsRef.current.deviceName
        })
      }).catch(() => {});
    }
    showToast(tRef.current('toastTextShared'), 'success');
  }, [peerId, showToast]);

  const handleInstallPwa = useCallback(async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => {});
    setInstallPrompt(null);
  }, [installPrompt]);

  const handleClearLocalData = useCallback(async () => {
    await clearAllLocalData();
    setHistory([]);
    showToast(tRef.current('settingsCleared'), 'success');
  }, [showToast]);

  const handleDeleteHistory = useCallback(async (id) => {
    await deleteHistoryEntry(id);
    setHistory((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const isGuestView = Boolean(routeState.sessionRouteId) || routeState.path === '/join';

  return (
    <>
      <div className={`splash-screen ${splashVisible ? '' : 'is-hidden'}`} aria-hidden={!splashVisible}>
        <img src="/icons/icon-192.png" alt="memo share" className="splash-logo" />
        <div className="splash-title">memo share</div>
      </div>

      <ToastContainer toasts={toasts} />

      {isGuestView ? (
        <SessionPage
          t={t}
          lang={lang}
          theme={effectiveTheme}
          onToggleTheme={handleToggleTheme}
          onToggleLang={handleToggleLang}
          session={session}
          sessionError={sessionError}
          wsStatus={wsStatus}
          peers={peers}
          peerStates={peerStates}
          peerId={peerId}
          deviceName={settings.deviceName}
          onRenameDevice={(name) => handleUpdateSettings({ deviceName: name })}
          transfers={transfers}
          receivedFiles={receivedFiles}
          sharedTexts={sharedTexts}
          onSendFiles={handleSendFiles}
          onCancelTransfer={handleCancelTransfer}
          onDownloadFile={handleDownloadFile}
          onShareText={handleShareText}
          onLeaveSession={handleLeaveSession}
          onEndSession={handleEndSession}
          onJoinByCode={handleJoinByCode}
          navigate={navigate}
          showToast={showToast}
        />
      ) : (
        <AppShell
          route={routeState.path}
          navigate={navigate}
          t={t}
          lang={lang}
          theme={effectiveTheme}
          onToggleTheme={handleToggleTheme}
          onToggleLang={handleToggleLang}
          session={session}
          wsStatus={wsStatus}
          receivedCount={receivedFiles.length}
          canInstall={Boolean(installPrompt)}
          onInstall={handleInstallPwa}
        >
          {routeState.path === '/web-share' && (
            <WebSharePage
              t={t}
              lang={lang}
              session={session}
              peers={peers}
              peerStates={peerStates}
              peerId={peerId}
              defaultExpiryMinutes={settings.defaultExpiryMinutes}
              onCreateSession={handleCreateSession}
              onEndSession={handleEndSession}
              navigate={navigate}
              showToast={showToast}
            />
          )}

          {routeState.path === '/send' && (
            <SendPage
              t={t}
              lang={lang}
              session={session}
              peers={peers}
              peerId={peerId}
              transportPref={settings.transportPref}
              transfers={transfers}
              sharedTexts={sharedTexts}
              onSendFiles={handleSendFiles}
              onCancelTransfer={handleCancelTransfer}
              onShareText={handleShareText}
              navigate={navigate}
              showToast={showToast}
            />
          )}

          {routeState.path === '/receive' && (
            <ReceivePage
              t={t}
              lang={lang}
              session={session}
              transfers={transfers}
              receivedFiles={receivedFiles}
              sharedTexts={sharedTexts}
              onDownloadFile={handleDownloadFile}
              onCancelTransfer={handleCancelTransfer}
              onShareText={handleShareText}
              navigate={navigate}
              showToast={showToast}
            />
          )}

          {routeState.path === '/history' && (
            <HistoryPage
              t={t}
              lang={lang}
              history={history}
              onClearHistory={handleClearLocalData}
              onDeleteEntry={handleDeleteHistory}
              showToast={showToast}
            />
          )}

          {routeState.path === '/settings' && (
            <SettingsPage
              t={t}
              settings={settings}
              onUpdateSettings={handleUpdateSettings}
              onClearLocalData={handleClearLocalData}
              canInstall={Boolean(installPrompt)}
              onInstall={handleInstallPwa}
              serverConfig={serverConfig}
            />
          )}

          {(routeState.path === '/' || !['/web-share', '/send', '/receive', '/history', '/settings'].includes(routeState.path)) && (
            <HomePage
              t={t}
              lang={lang}
              navigate={navigate}
              session={session}
              peers={peers}
              peerStates={peerStates}
              peerId={peerId}
              history={history}
              onJoinByCode={handleJoinByCode}
              canInstall={Boolean(installPrompt)}
              onInstall={handleInstallPwa}
            />
          )}
        </AppShell>
      )}
    </>
  );
}
