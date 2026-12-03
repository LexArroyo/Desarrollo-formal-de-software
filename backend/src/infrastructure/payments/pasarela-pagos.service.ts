import { Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { MetodoPago } from '../../domain/enums';

/**
 * Puerto de la pasarela de pagos (Wompi / PSE / Nequi / Daviplata). Implementación sandbox:
 * nunca recibe ni almacena datos de tarjeta (RNF07) — sólo un token emitido por el formulario
 * de la pasarela. El resultado puede forzarse con `simularResultado` para probar el flujo 5a (rechazo).
 */
export interface SolicitudCobro {
  metodo: MetodoPago;
  monto: number;
  referencia: string;
  tokenPago?: string;
  telefono?: string;
  banco?: string;
  simularResultado?: 'APROBADO' | 'RECHAZADO';
}

export interface ResultadoCobro {
  estado: 'APROBADO' | 'RECHAZADO' | 'PENDIENTE';
  referenciaExterna: string;
  mensaje: string;
}

@Injectable()
export class PasarelaPagosService {
  async cobrar(s: SolicitudCobro): Promise<ResultadoCobro> {
    const ref = `${s.metodo.slice(0, 3)}-${randomBytes(5).toString('hex').toUpperCase()}`;
    // Simula la latencia de la pasarela
    await new Promise((r) => setTimeout(r, 150));

    if (s.metodo === MetodoPago.EFECTY) {
      const codigo = String(parseInt(randomBytes(4).toString('hex'), 16) % 100000000).padStart(8, '0');
      return { estado: 'PENDIENTE', referenciaExterna: `EF${codigo}`, mensaje: 'Pague en efectivo en cualquier punto Efecty con esta referencia.' };
    }
    if (s.metodo === MetodoPago.TAQUILLA) {
      return { estado: 'PENDIENTE', referenciaExterna: `TQ-${s.referencia}`, mensaje: 'Pague en la taquilla del muelle antes de la salida.' };
    }
    if (s.metodo === MetodoPago.EFECTIVO_TAQUILLA) {
      return { estado: 'APROBADO', referenciaExterna: ref, mensaje: 'Pago en efectivo recibido en taquilla.' };
    }
    if (s.simularResultado === 'RECHAZADO') {
      return { estado: 'RECHAZADO', referenciaExterna: ref, mensaje: 'La entidad financiera rechazó la transacción por fondos insuficientes.' };
    }
    if ((s.metodo === MetodoPago.NEQUI || s.metodo === MetodoPago.DAVIPLATA) && !/^3\d{9}$/.test(s.telefono ?? '')) {
      return { estado: 'RECHAZADO', referenciaExterna: ref, mensaje: 'Número de celular inválido para la billetera móvil.' };
    }
    if (s.metodo === MetodoPago.TARJETA && !s.tokenPago?.startsWith('tok_')) {
      return { estado: 'RECHAZADO', referenciaExterna: ref, mensaje: 'Token de tarjeta inválido.' };
    }
    if (s.metodo === MetodoPago.PSE && !s.banco) {
      return { estado: 'RECHAZADO', referenciaExterna: ref, mensaje: 'Seleccione un banco para PSE.' };
    }
    return { estado: 'APROBADO', referenciaExterna: ref, mensaje: 'Transacción aprobada.' };
  }

  async reembolsar(metodo: string, monto: number, referenciaOriginal: string | null): Promise<ResultadoCobro> {
    await new Promise((r) => setTimeout(r, 100));
    return {
      estado: 'APROBADO',
      referenciaExterna: `RF-${randomBytes(5).toString('hex').toUpperCase()}`,
      mensaje: `Reembolso de ${monto} COP procesado vía ${metodo}${referenciaOriginal ? ` (pago ${referenciaOriginal})` : ''}.`,
    };
  }
}
