export function formatBytes(bytes = 0) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let val = n / 1024;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[i]}`;
}

export function formatSpeed(bytesPerSec = 0) {
  if (!bytesPerSec || !Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '—';
  return `${formatBytes(bytesPerSec)}/s`;
}

export function formatEta(seconds = 0, lang = 'ar') {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return '—';
  if (seconds < 1) return lang === 'ar' ? '< 1 ث' : '< 1s';
  const s = Math.round(seconds);
  if (s < 60) return lang === 'ar' ? `${s} ث` : `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return lang === 'ar' ? `${m} د ${remS} ث` : `${m}m ${remS}s`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return lang === 'ar' ? `${h} س ${remM} د` : `${h}h ${remM}m`;
}

export function formatCountdown(expiresAt, lang = 'ar') {
  const diff = Math.max(0, expiresAt - Date.now());
  const totalSec = Math.floor(diff / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (v) => String(v).padStart(2, '0');
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}

export function formatTimestamp(ts, lang = 'ar') {
  if (!ts) return '';
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
      month: 'short',
      day: 'numeric'
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export function getFileBadge(name = '', mimeType = '') {
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  if (mimeType.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'heic'].includes(ext)) {
    return { label: (ext || 'IMG').toUpperCase(), category: 'image', color: 'sky' };
  }
  if (mimeType.startsWith('video/') || ['mp4', 'mkv', 'mov', 'webm', 'avi'].includes(ext)) {
    return { label: (ext || 'VID').toUpperCase(), category: 'video', color: 'amber' };
  }
  if (mimeType.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac'].includes(ext)) {
    return { label: (ext || 'AUD').toUpperCase(), category: 'audio', color: 'emerald' };
  }
  if (ext === 'pdf' || mimeType === 'application/pdf') {
    return { label: 'PDF', category: 'pdf', color: 'danger' };
  }
  if (['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'csv'].includes(ext)) {
    return { label: ext.toUpperCase(), category: 'doc', color: 'sky' };
  }
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) {
    return { label: ext.toUpperCase(), category: 'archive', color: 'amber' };
  }
  if (['js', 'jsx', 'ts', 'tsx', 'py', 'html', 'css', 'json', 'java', 'c', 'cpp', 'go', 'rs', 'php', 'sql', 'sh', 'md'].includes(ext)) {
    return { label: ext.toUpperCase(), category: 'code', color: 'accent' };
  }
  return { label: (ext || 'FILE').slice(0, 4).toUpperCase(), category: 'file', color: 'default' };
}

export function isSafeHttpUrl(text = '') {
  try {
    const trimmed = String(text).trim();
    if (!/^https?:\/\//i.test(trimmed)) return false;
    const u = new URL(trimmed);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function copyToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'file';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1500);
}

export function triggerUrlDownload(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'file';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => document.body.removeChild(a), 500);
}
