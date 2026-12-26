const SETTINGS_KEY = 'memo-share-settings';
const PEER_ID_KEY = 'memo-share-peer-id';

export function detectDeviceInfo() {
  const ua = navigator.userAgent || '';
  const isTablet = /iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua);
  const isPhone = !isTablet && /Mobi|Android|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const deviceType = isTablet ? 'tablet' : isPhone ? 'phone' : 'desktop';

  let os = 'Unknown OS';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  const typeLabel = deviceType === 'tablet' ? 'Tablet' : deviceType === 'phone' ? 'Phone' : 'PC';
  return {
    deviceType,
    os,
    browser,
    suggestedName: `${os} ${typeLabel}`
  };
}

export function getPeerId() {
  try {
    let id = sessionStorage.getItem(PEER_ID_KEY);
    if (!id) {
      const arr = new Uint8Array(6);
      crypto.getRandomValues(arr);
      id = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
      sessionStorage.setItem(PEER_ID_KEY, id);
    }
    return id;
  } catch {
    return Math.random().toString(36).slice(2, 12);
  }
}

export function getDefaultSettings() {
  const info = detectDeviceInfo();
  return {
    deviceName: info.suggestedName,
    language: 'ar',
    theme: 'dark',
    defaultExpiryMinutes: 60,
    transportPref: 'auto', // 'auto' | 'webrtc' | 'relay'
    autoDownload: false,
    turnUrl: '',
    turnUsername: '',
    turnCredential: ''
  };
}

export function loadSettings() {
  const defaults = getDefaultSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota errors
  }
}

export function isStandalonePwa() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}
