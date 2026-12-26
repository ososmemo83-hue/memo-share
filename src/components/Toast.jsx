import React from 'react';
import { IconCheck, IconX } from './Icons';

export default function ToastContainer({ toasts }) {
  if (!toasts || toasts.length === 0) return null;
  return (
    <div className="toast-container" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast is-${toast.type || 'info'}`}>
          {toast.type === 'success' && <IconCheck style={{ width: 17, height: 17, color: 'var(--emerald)', flexShrink: 0 }} />}
          {toast.type === 'error' && <IconX style={{ width: 17, height: 17, color: 'var(--danger)', flexShrink: 0 }} />}
          <span>{toast.message}</span>
        </div>
      ))}
    </div>
  );
}
