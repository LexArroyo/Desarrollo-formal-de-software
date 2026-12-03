import { EstadoViaje } from './enums';

/**
 * Diagrama de Estados UML — Ciclo de vida de un viaje fluvial (Figura 8.3).
 *
 *  PROGRAMADO ──► ABORDANDO ──► EN_NAVEGACION ──► ARRIBADO ──► FINALIZADO
 *      │  ▲            │             │   ▲
 *      ▼  │            │             ▼   │
 *  RETRASADO           │        EN_EMERGENCIA
 *      │               │
 *      └──► CANCELADO ◄┘   (por clima o Capitanía: reembolso automático)
 */
export const TRANSICIONES_VIAJE: Record<EstadoViaje, EstadoViaje[]> = {
  [EstadoViaje.PROGRAMADO]: [EstadoViaje.ABORDANDO, EstadoViaje.RETRASADO, EstadoViaje.CANCELADO],
  [EstadoViaje.RETRASADO]: [EstadoViaje.ABORDANDO, EstadoViaje.RETRASADO, EstadoViaje.CANCELADO],
  [EstadoViaje.ABORDANDO]: [EstadoViaje.EN_NAVEGACION, EstadoViaje.RETRASADO, EstadoViaje.CANCELADO],
  [EstadoViaje.EN_NAVEGACION]: [EstadoViaje.ARRIBADO, EstadoViaje.EN_EMERGENCIA],
  [EstadoViaje.EN_EMERGENCIA]: [EstadoViaje.EN_NAVEGACION, EstadoViaje.ARRIBADO],
  [EstadoViaje.ARRIBADO]: [EstadoViaje.FINALIZADO],
  [EstadoViaje.FINALIZADO]: [],
  [EstadoViaje.CANCELADO]: [],
};

export function puedeTransicionar(desde: EstadoViaje, hacia: EstadoViaje): boolean {
  return TRANSICIONES_VIAJE[desde]?.includes(hacia) ?? false;
}

export class TransicionInvalidaError extends Error {
  constructor(desde: EstadoViaje, hacia: EstadoViaje) {
    super(`Transición de estado no permitida: ${desde} → ${hacia}`);
  }
}

export function validarTransicion(desde: EstadoViaje, hacia: EstadoViaje): void {
  if (!puedeTransicionar(desde, hacia)) throw new TransicionInvalidaError(desde, hacia);
}

/** Estados en los que el viaje aún admite venta de tiquetes en línea. */
export const ESTADOS_VENTA_ABIERTA = [EstadoViaje.PROGRAMADO, EstadoViaje.RETRASADO, EstadoViaje.ABORDANDO];

/** Estados en los que la embarcación está en el agua y transmite telemetría. */
export const ESTADOS_EN_AGUA = [EstadoViaje.EN_NAVEGACION, EstadoViaje.EN_EMERGENCIA];

/** Etiqueta legible para el pasajero (RF31). */
export function etiquetaEstado(estado: EstadoViaje): string {
  const etiquetas: Record<EstadoViaje, string> = {
    PROGRAMADO: 'Programado',
    RETRASADO: 'Retrasado',
    ABORDANDO: 'Abordando',
    EN_NAVEGACION: 'En navegación',
    EN_EMERGENCIA: 'En emergencia',
    ARRIBADO: 'Arribado',
    FINALIZADO: 'Finalizado',
    CANCELADO: 'Cancelado',
  };
  return etiquetas[estado] ?? estado;
}
