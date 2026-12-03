import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

/** Renderiza el token firmado como código QR (funciona sin conexión: se genera en el dispositivo). */
export function QrTiquete({ token, tam = 240, className }: { token: string; tam?: number; className?: string }) {
  const [url, setUrl] = useState<string>('');
  useEffect(() => {
    QRCode.toDataURL(token, { errorCorrectionLevel: 'M', margin: 1, width: tam * 2, color: { dark: '#0b2b2a', light: '#ffffff' } })
      .then(setUrl)
      .catch(() => setUrl(''));
  }, [token, tam]);
  if (!url) return <div style={{ width: tam, height: tam }} className="animate-pulse rounded-xl bg-tinta/10" />;
  return <img src={url} width={tam} height={tam} alt="Código QR del tiquete de abordaje" className={className} />;
}

/** RF27: descarga del tiquete como imagen PNG (QR + datos del viaje). */
export async function descargarTiquetePng(t: { token: string; pasajero: string; asiento: string; ruta: string; salida: string; codigo: string; lancha: string }) {
  const qr = await QRCode.toDataURL(t.token, { errorCorrectionLevel: 'M', margin: 1, width: 520 });
  const img = new Image();
  img.src = qr;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = 720;
  c.height = 1040;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#0f766e';
  g.fillRect(0, 0, c.width, 120);
  g.fillStyle = '#ffffff';
  g.font = 'bold 44px Georgia, serif';
  g.fillText('Ruta Segura', 40, 76);
  g.font = '22px sans-serif';
  g.fillText('Tiquete de abordaje', 470, 76);
  g.drawImage(img, 100, 150, 520, 520);
  g.fillStyle = '#0b2b2a';
  g.font = 'bold 34px sans-serif';
  g.fillText(t.ruta, 40, 730);
  g.font = '26px sans-serif';
  const lineas = [`Salida: ${t.salida}`, `Pasajero: ${t.pasajero}`, `Asiento: ${t.asiento}   ·   Lancha: ${t.lancha}`, `Reserva: ${t.codigo}`];
  lineas.forEach((l, i) => g.fillText(l, 40, 790 + i * 46));
  g.fillStyle = '#6b7f80';
  g.font = '20px sans-serif';
  g.fillText('Preséntese en el muelle 30 minutos antes. QR firmado (HMAC-SHA256), válido una sola vez.', 40, 1000);
  const a = document.createElement('a');
  a.href = c.toDataURL('image/png');
  a.download = `tiquete-${t.codigo}-${t.asiento}.png`;
  a.click();
}
