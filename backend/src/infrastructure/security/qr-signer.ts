import { createHmac, timingSafeEqual } from 'crypto';

/**
 * com.rutasegura.infrastructure.security — Firma criptográfica de tiquetes QR (HMAC-SHA256).
 *
 * Formato del token:  RS1.<payload base64url>.<firma base64url>
 *   firma = HMAC-SHA256(claveViaje, "RS1." + payload)
 *   claveViaje = HMAC-SHA256(claveMaestra[kid], "viaje:" + idViaje)
 *
 * La clave derivada por viaje permite que la terminal del capitán valide los QR SIN conexión
 * (CU-05b / CU-07) sin exponer la clave maestra. `kid` soporta la rotación mensual de claves (R06).
 * Tokens dinámicos (FA-3) incluyen `exp` y caducan a los 90 s.
 */
export interface PayloadQr {
  v: 1;
  kid: string;
  /** id del tiquete */
  tid: string;
  /** id del viaje */
  vid: string;
  /** matrícula DIMAR de la embarcación */
  mat: string;
  /** asiento */
  asi: string;
  /** emitido (epoch s) */
  iat: number;
  /** expiración (epoch s) — sólo QR dinámicos */
  exp?: number;
}

export type MotivoQrInvalido = 'FORMATO' | 'FIRMA' | 'CLAVE_DESCONOCIDA' | 'EXPIRADO';

export interface ResultadoVerificacion {
  valido: boolean;
  payload?: PayloadQr;
  motivo?: MotivoQrInvalido;
}

const PREFIJO = 'RS1';
const b64url = (buf: Buffer) => buf.toString('base64url');

export class QrSigner {
  constructor(
    private readonly claves: Record<string, string>,
    private readonly kidActual: string,
  ) {
    if (!claves[kidActual]) throw new Error(`No existe la clave QR para kid=${kidActual}`);
  }

  static desdeConfig(secretoActual: string, kidActual: string, anteriores = ''): QrSigner {
    const claves: Record<string, string> = {};
    for (const par of anteriores.split(',').map((s) => s.trim()).filter(Boolean)) {
      const [kid, ...resto] = par.split(':');
      if (kid && resto.length) claves[kid] = resto.join(':');
    }
    claves[kidActual] = secretoActual;
    return new QrSigner(claves, kidActual);
  }

  get kid(): string {
    return this.kidActual;
  }

  get kidsDisponibles(): string[] {
    return Object.keys(this.claves);
  }

  /** Clave derivada por viaje (32 bytes) usada para firmar y validar sin conexión. */
  derivarClaveViaje(idViaje: string, kid = this.kidActual): Buffer {
    const maestra = this.claves[kid];
    if (!maestra) throw new Error('CLAVE_DESCONOCIDA');
    return createHmac('sha256', maestra).update(`viaje:${idViaje}`).digest();
  }

  firmar(datos: Omit<PayloadQr, 'v' | 'kid' | 'iat'> & { iat?: number }): string {
    const payload: PayloadQr = { v: 1, kid: this.kidActual, iat: datos.iat ?? Math.floor(Date.now() / 1000), ...datos };
    const cuerpo = b64url(Buffer.from(JSON.stringify(payload), 'utf8'));
    const mensaje = `${PREFIJO}.${cuerpo}`;
    const firma = createHmac('sha256', this.derivarClaveViaje(payload.vid, payload.kid)).update(mensaje).digest();
    return `${mensaje}.${b64url(firma)}`;
  }

  verificar(token: string, ahora = Date.now()): ResultadoVerificacion {
    const partes = (token ?? '').trim().split('.');
    if (partes.length !== 3 || partes[0] !== PREFIJO) return { valido: false, motivo: 'FORMATO' };
    let payload: PayloadQr;
    try {
      payload = JSON.parse(Buffer.from(partes[1], 'base64url').toString('utf8'));
    } catch {
      return { valido: false, motivo: 'FORMATO' };
    }
    if (!payload?.vid || !payload?.tid || !payload?.kid) return { valido: false, motivo: 'FORMATO' };
    if (!this.claves[payload.kid]) return { valido: false, motivo: 'CLAVE_DESCONOCIDA' };
    const esperada = createHmac('sha256', this.derivarClaveViaje(payload.vid, payload.kid)).update(`${partes[0]}.${partes[1]}`).digest();
    let recibida: Buffer;
    try {
      recibida = Buffer.from(partes[2], 'base64url');
    } catch {
      return { valido: false, motivo: 'FIRMA' };
    }
    if (recibida.length !== esperada.length || !timingSafeEqual(recibida, esperada)) return { valido: false, motivo: 'FIRMA', payload };
    if (payload.exp && payload.exp * 1000 < ahora) return { valido: false, motivo: 'EXPIRADO', payload };
    return { valido: true, payload };
  }
}
