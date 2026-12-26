import React, { useEffect, useRef } from 'react';
import QRCode from 'qrcode';

export default function QrCard({ value, size = 196 }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current || !value) return;
    QRCode.toCanvas(
      canvasRef.current,
      value,
      {
        width: size,
        margin: 1,
        color: {
          dark: '#0f172a',
          light: '#ffffff'
        },
        errorCorrectionLevel: 'M'
      },
      () => {}
    );
  }, [value, size]);

  return (
    <div className="qr-frame" aria-label="QR Code">
      <canvas ref={canvasRef} width={size} height={size} />
    </div>
  );
}
