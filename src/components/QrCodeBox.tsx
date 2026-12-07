import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeBoxProps {
  value: string;
  size?: number;
  label: string;
}

export function QrCodeBox({ value, size = 148, label }: QrCodeBoxProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      color: {
        dark: '#0B0E14',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  return (
    <div
      className="inline-flex items-center justify-center rounded-xl bg-white p-2.5 shrink-0"
      style={{ width: size + 20, height: size + 20 }}
    >
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={label}
          width={size}
          height={size}
          referrerPolicy="no-referrer"
          className="block rounded-sm"
        />
      ) : (
        <div
          className="flex items-center justify-center rounded-sm bg-slate-100 text-xs text-slate-500"
          style={{ width: size, height: size }}
        >
          Gerando...
        </div>
      )}
    </div>
  );
}
