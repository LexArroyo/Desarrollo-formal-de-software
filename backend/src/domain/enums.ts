/**
 * com.rutasegura.domain — Enumeraciones del dominio náutico (Diagrama de Clases, sección 7).
 */
export enum Rol {
  PASAJERO = 'PASAJERO',
  CAPITAN = 'CAPITAN',
  OPERADOR = 'OPERADOR',
  AUTORIDAD = 'AUTORIDAD',
  ADMIN = 'ADMIN',
}

export enum EstadoViaje {
  PROGRAMADO = 'PROGRAMADO',
  RETRASADO = 'RETRASADO',
  ABORDANDO = 'ABORDANDO',
  EN_NAVEGACION = 'EN_NAVEGACION',
  EN_EMERGENCIA = 'EN_EMERGENCIA',
  ARRIBADO = 'ARRIBADO',
  FINALIZADO = 'FINALIZADO',
  CANCELADO = 'CANCELADO',
}

export enum EstadoPago {
  PENDIENTE = 'PENDIENTE',
  APROBADO = 'APROBADO',
  RECHAZADO = 'RECHAZADO',
  EXPIRADO = 'EXPIRADO',
  CANCELADO = 'CANCELADO',
  REEMBOLSADO = 'REEMBOLSADO',
  REEMBOLSO_PARCIAL = 'REEMBOLSO_PARCIAL',
}

export enum EstadoTiquete {
  RESERVADO = 'RESERVADO',
  PAGADO = 'PAGADO',
  ABORDADO = 'ABORDADO',
  CANCELADO = 'CANCELADO',
  EXPIRADO = 'EXPIRADO',
}

export enum MetodoPago {
  NEQUI = 'NEQUI',
  DAVIPLATA = 'DAVIPLATA',
  PSE = 'PSE',
  TARJETA = 'TARJETA',
  EFECTY = 'EFECTY',
  TAQUILLA = 'TAQUILLA',
  EFECTIVO_TAQUILLA = 'EFECTIVO_TAQUILLA',
}

export enum TipoTarifa {
  TURISTA = 'TURISTA',
  COMUNITARIO = 'COMUNITARIO',
  INFANTE = 'INFANTE',
}

export enum EstadoEmpresa {
  PENDIENTE = 'PENDIENTE',
  APROBADA = 'APROBADA',
  SUSPENDIDA = 'SUSPENDIDA',
}

export enum EstadoEmbarcacion {
  OPERATIVA = 'OPERATIVA',
  MANTENIMIENTO = 'MANTENIMIENTO',
  SUSPENDIDA = 'SUSPENDIDA',
}

export enum TipoEmergencia {
  AVERIA_MOTOR = 'AVERIA_MOTOR',
  VIA_DE_AGUA = 'VIA_DE_AGUA',
  MEDICA = 'MEDICA',
  ACCIDENTE = 'ACCIDENTE',
  INCENDIO = 'INCENDIO',
  ASALTO = 'ASALTO',
  OTRO = 'OTRO',
}

export enum EstadoSOS {
  DISPARADA = 'DISPARADA',
  EN_ATENCION_SAR = 'EN_ATENCION_SAR',
  RESCATADOS = 'RESCATADOS',
  FALSA_ALARMA = 'FALSA_ALARMA',
}

export enum ZonaNavegacion {
  BAHIA_INTERNA = 'BAHIA_INTERNA',
  MAR_ABIERTO = 'MAR_ABIERTO',
  ESTERO_RIO = 'ESTERO_RIO',
}

/** RN-05: velocidad máxima reglamentaria por zona (nudos). */
export const VELOCIDAD_MAXIMA_NUDOS: Record<ZonaNavegacion, number> = {
  [ZonaNavegacion.BAHIA_INTERNA]: 10,
  [ZonaNavegacion.MAR_ABIERTO]: 25,
  [ZonaNavegacion.ESTERO_RIO]: 15,
};

/** Estados de tiquete que ocupan un asiento (índice único parcial). */
export const ESTADOS_TIQUETE_ACTIVOS = [EstadoTiquete.RESERVADO, EstadoTiquete.PAGADO, EstadoTiquete.ABORDADO];
