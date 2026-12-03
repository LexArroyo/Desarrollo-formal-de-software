/**
 * com.rutasegura.analytics — Modelo armónico simplificado de mareas semidiurnas de Buenaventura.
 *
 * Las mareas del Pacífico colombiano son semidiurnas con rango de hasta ~4.5 m en sicigia.
 * Se modelan las dos constituyentes principales:
 *   M2 (lunar principal, periodo 12.4206 h) y S2 (solar principal, periodo 12 h).
 * h(t) = Z0 + A_M2·cos(ω_M2·Δt) + A_S2·cos(ω_S2·Δt)
 * En producción estos parámetros se reemplazan por la tabla de predicción del CIOH-DIMAR.
 */
export const PARAMETROS_MAREA = {
  nivelMedioMts: 2.2, // Z0 sobre el nivel de reducción de sondas
  amplitudM2: 1.6,
  amplitudS2: 0.55,
  periodoM2Horas: 12.4206,
  periodoS2Horas: 12.0,
  /** Pleamar de referencia (sicigia) en hora de Colombia. */
  epocaReferencia: Date.parse('2026-01-03T03:10:00-05:00'),
  corrienteMaximaNudos: 1.8,
  /** Dirección hacia la que fluye la corriente en creciente (hacia el interior de la bahía). */
  direccionCreciente: 70,
  /** Dirección hacia la que fluye la corriente en vaciante (hacia mar abierto). */
  direccionVaciante: 250,
};

export type FaseMarea = 'PLEAMAR' | 'MEDIA_MAREA' | 'BAJAMAR';
export type TendenciaMarea = 'CRECIENTE' | 'VACIANTE';

export interface EstadoMarea {
  alturaMts: number;
  fase: FaseMarea;
  tendencia: TendenciaMarea;
  /** amplitud de la marea del día (mitad del rango) */
  amplitudMts: number;
  rangoDiaMts: number;
  corrienteNudos: number;
  direccionCorrienteGrados: number;
  proximaPleamar: Date;
  proximaBajamar: Date;
  descripcion: string;
}

const HORA_MS = 3_600_000;

export function alturaMarea(fecha: Date, p = PARAMETROS_MAREA): number {
  const dtHoras = (fecha.getTime() - p.epocaReferencia) / HORA_MS;
  const wM2 = (2 * Math.PI) / p.periodoM2Horas;
  const wS2 = (2 * Math.PI) / p.periodoS2Horas;
  return p.nivelMedioMts + p.amplitudM2 * Math.cos(wM2 * dtHoras) + p.amplitudS2 * Math.cos(wS2 * dtHoras);
}

/** Derivada dh/dt en m/h (diferencia central). */
export function tasaCambioMarea(fecha: Date): number {
  const h = 0.05; // 3 minutos
  const antes = alturaMarea(new Date(fecha.getTime() - h * HORA_MS));
  const despues = alturaMarea(new Date(fecha.getTime() + h * HORA_MS));
  return (despues - antes) / (2 * h);
}

/** Envolvente de amplitud (varía entre sicigia y cuadratura). */
export function amplitudDelDia(fecha: Date, p = PARAMETROS_MAREA): number {
  const dtHoras = (fecha.getTime() - p.epocaReferencia) / HORA_MS;
  const dw = (2 * Math.PI) / p.periodoS2Horas - (2 * Math.PI) / p.periodoM2Horas;
  return Math.sqrt(p.amplitudM2 ** 2 + p.amplitudS2 ** 2 + 2 * p.amplitudM2 * p.amplitudS2 * Math.cos(dw * dtHoras));
}

function buscarExtremo(desde: Date, tipo: 'max' | 'min'): Date {
  // barrido de 13 h con paso de 5 minutos
  let mejor = desde;
  let valor = tipo === 'max' ? -Infinity : Infinity;
  for (let m = 0; m <= 13 * 60; m += 5) {
    const f = new Date(desde.getTime() + m * 60_000);
    const h = alturaMarea(f);
    if ((tipo === 'max' && h > valor) || (tipo === 'min' && h < valor)) {
      valor = h;
      mejor = f;
    }
  }
  return mejor;
}

export function estadoMarea(fecha: Date, p = PARAMETROS_MAREA): EstadoMarea {
  const altura = alturaMarea(fecha, p);
  const tasa = tasaCambioMarea(fecha);
  const amplitud = amplitudDelDia(fecha, p);
  const desviacion = altura - p.nivelMedioMts;
  let fase: FaseMarea = 'MEDIA_MAREA';
  if (desviacion >= amplitud * 0.5) fase = 'PLEAMAR';
  else if (desviacion <= -amplitud * 0.5) fase = 'BAJAMAR';
  const tendencia: TendenciaMarea = tasa >= 0 ? 'CRECIENTE' : 'VACIANTE';
  // velocidad máxima de cambio ≈ amplitud·ω (m/h)
  const tasaMaxima = amplitud * ((2 * Math.PI) / p.periodoM2Horas);
  const corriente = Math.min(1, Math.abs(tasa) / tasaMaxima) * p.corrienteMaximaNudos;
  const textoFase = { PLEAMAR: 'Pleamar', MEDIA_MAREA: 'Media marea', BAJAMAR: 'Bajamar' }[fase];
  const textoTend = tendencia === 'CRECIENTE' ? 'en ascenso' : 'en descenso (vaciante)';
  return {
    alturaMts: round(altura, 2),
    fase,
    tendencia,
    amplitudMts: round(amplitud, 2),
    rangoDiaMts: round(amplitud * 2, 2),
    corrienteNudos: round(corriente, 2),
    direccionCorrienteGrados: tendencia === 'CRECIENTE' ? p.direccionCreciente : p.direccionVaciante,
    proximaPleamar: buscarExtremo(fecha, 'max'),
    proximaBajamar: buscarExtremo(fecha, 'min'),
    descripcion: `${textoFase} ${textoTend} · ${round(altura, 1)} m`,
  };
}

/** Serie de alturas para graficar la curva de marea de un día. */
export function curvaMarea(desde: Date, horas = 24, pasoMin = 30): { t: string; alturaMts: number }[] {
  const out: { t: string; alturaMts: number }[] = [];
  for (let m = 0; m <= horas * 60; m += pasoMin) {
    const f = new Date(desde.getTime() + m * 60_000);
    out.push({ t: f.toISOString(), alturaMts: round(alturaMarea(f), 2) });
  }
  return out;
}

function round(n: number, d: number) {
  const k = 10 ** d;
  return Math.round(n * k) / k;
}
