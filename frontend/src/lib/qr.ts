/**
 * Verificación HMAC-SHA256 del QR en el dispositivo (sin conexión), con la clave derivada por viaje
 * que entrega el servidor en el paquete offline. Formato: RS1.<payload b64url>.<firma b64url>.
 */
export interface PayloadQr {
  v: number;
  kid: string;
  tid: string;
  vid: string;
  mat: string;
  asi: string;
  iat: number;
  exp?: number;
}

const b64urlABytes = (s: string) => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const hexABytes = (h: string) => Uint8Array.from(h.match(/.{2}/g) ?? [], (b) => parseInt(b, 16));

export function leerPayload(token: string): PayloadQr | null {
  const p = token.trim().split('.');
  if (p.length !== 3 || p[0] !== 'RS1') return null;
  try {
    return JSON.parse(new TextDecoder().decode(b64urlABytes(p[1])));
  } catch {
    return null;
  }
}

export async function verificarOffline(token: string, claves: { kid: string; clave: string }[]): Promise<{ valido: boolean; payload?: PayloadQr; motivo?: string }> {
  const partes = token.trim().split('.');
  const payload = leerPayload(token);
  if (!payload) return { valido: false, motivo: 'Código no reconocido como tiquete de Ruta Segura' };
  const k = claves.find((c) => c.kid === payload.kid);
  if (!k || !crypto?.subtle) return { valido: false, payload, motivo: 'Tiquete inválido o firma digital alterada' };
  const clave = await crypto.subtle.importKey('raw', hexABytes(k.clave), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('HMAC', clave, b64urlABytes(partes[2]), new TextEncoder().encode(`${partes[0]}.${partes[1]}`));
  if (!ok) return { valido: false, payload, motivo: 'Tiquete inválido o firma digital alterada' };
  if (payload.exp && payload.exp * 1000 < Date.now()) return { valido: false, payload, motivo: 'QR dinámico vencido' };
  return { valido: true, payload };
}
