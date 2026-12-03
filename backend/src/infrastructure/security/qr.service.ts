import { Injectable } from '@nestjs/common';
import { CONFIG } from '../../config';
import { PayloadQr, QrSigner, ResultadoVerificacion } from './qr-signer';

/** Adaptador Nest del firmador QR (clave maestra desde la configuración). */
@Injectable()
export class QrService {
  private readonly signer = QrSigner.desdeConfig(CONFIG.qrSecret, CONFIG.qrKeyId, CONFIG.qrPreviousSecrets);

  firmarTiquete(t: { idTiquete: string; viajeId: string; asiento: string }, matricula: string, expSegundos?: number): string {
    return this.signer.firmar({
      tid: t.idTiquete,
      vid: t.viajeId,
      mat: matricula,
      asi: t.asiento,
      ...(expSegundos ? { exp: Math.floor(Date.now() / 1000) + expSegundos } : {}),
    });
  }

  verificar(token: string): ResultadoVerificacion {
    return this.signer.verificar(token);
  }

  /** Claves derivadas del viaje (una por kid vigente) para validación sin conexión en la terminal del capitán. */
  clavesViaje(idViaje: string): { kid: string; clave: string }[] {
    return this.signer.kidsDisponibles.map((kid) => ({ kid, clave: this.signer.derivarClaveViaje(idViaje, kid).toString('hex') }));
  }

  get signerInterno(): QrSigner {
    return this.signer;
  }
}

export type { PayloadQr };
