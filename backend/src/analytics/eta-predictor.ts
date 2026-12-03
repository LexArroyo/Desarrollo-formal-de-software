import { Coordenada, distanciaMillas, interpolar, rumbo } from '../domain/geo';

/**
 * com.rutasegura.analytics — Maritime ETA Predictor (Algoritmo 10.2).
 *
 *   V_SOG = V_motor ± (V_corriente × cos(θ))
 *   ETA   = Tiempo_Actual + Σ (Distancia_tramo_i / V_SOG_i) + Tiempo_maniobra_atraque
 *
 * θ es el ángulo entre la dirección hacia la que fluye la corriente y el rumbo del tramo:
 * θ = 0° corriente a favor (suma), θ = 180° corriente en contra (resta).
 * La ruta se divide en tramos de 0.5 millas náuticas.
 */
export const LONGITUD_TRAMO_MILLAS = 0.5;
export const MANIOBRA_ATRAQUE_MIN = 5;
const VELOCIDAD_MINIMA_NUDOS = 2;

export interface Corriente {
  velocidadNudos: number;
  /** dirección hacia la que fluye la corriente (grados verdaderos) */
  direccionGrados: number;
}

export function velocidadSobreFondo(vMotorNudos: number, corriente: Corriente, rumboGrados: number): number {
  const theta = ((corriente.direccionGrados - rumboGrados) * Math.PI) / 180;
  return Math.max(VELOCIDAD_MINIMA_NUDOS, vMotorNudos + corriente.velocidadNudos * Math.cos(theta));
}

export interface Tramo {
  desde: Coordenada;
  hasta: Coordenada;
  distanciaMillas: number;
  rumboGrados: number;
  vSogNudos: number;
  minutos: number;
}

/** Divide una polilínea en tramos de longitud máxima `longitud` millas. */
export function dividirEnTramos(puntos: Coordenada[], longitud = LONGITUD_TRAMO_MILLAS): { desde: Coordenada; hasta: Coordenada }[] {
  const tramos: { desde: Coordenada; hasta: Coordenada }[] = [];
  for (let i = 1; i < puntos.length; i++) {
    const a = puntos[i - 1];
    const b = puntos[i];
    const d = distanciaMillas(a, b);
    if (d === 0) continue;
    const n = Math.max(1, Math.ceil(d / longitud - 1e-6));
    for (let k = 0; k < n; k++) tramos.push({ desde: interpolar(a, b, k / n), hasta: interpolar(a, b, (k + 1) / n) });
  }
  return tramos;
}

export interface EntradaEta {
  /** puntos restantes de la ruta (posición actual → destino) */
  puntos: Coordenada[];
  velocidadMotorNudos: number;
  /** corriente constante o función que la estima por coordenada (modelo hidrodinámico) */
  corriente: Corriente | ((p: Coordenada) => Corriente);
  ahora?: Date;
  maniobraMin?: number;
}

export interface ResultadoEta {
  eta: Date;
  minutosNavegacion: number;
  minutosTotales: number;
  distanciaMillas: number;
  vSogPromedioNudos: number;
  tramos: number;
}

export function calcularEta(e: EntradaEta): ResultadoEta {
  const ahora = e.ahora ?? new Date();
  const maniobra = e.maniobraMin ?? MANIOBRA_ATRAQUE_MIN;
  const tramos = dividirEnTramos(e.puntos);
  let horas = 0;
  let distancia = 0;
  for (const t of tramos) {
    const d = distanciaMillas(t.desde, t.hasta);
    const corriente = typeof e.corriente === 'function' ? e.corriente(t.desde) : e.corriente;
    const v = velocidadSobreFondo(Math.max(e.velocidadMotorNudos, VELOCIDAD_MINIMA_NUDOS), corriente, rumbo(t.desde, t.hasta));
    horas += d / v;
    distancia += d;
  }
  const minutosNavegacion = horas * 60;
  const minutosTotales = minutosNavegacion + (distancia > 0.05 ? maniobra : 0);
  return {
    eta: new Date(ahora.getTime() + minutosTotales * 60_000),
    minutosNavegacion: Math.round(minutosNavegacion * 10) / 10,
    minutosTotales: Math.round(minutosTotales * 10) / 10,
    distanciaMillas: Math.round(distancia * 100) / 100,
    vSogPromedioNudos: horas > 0 ? Math.round((distancia / horas) * 10) / 10 : 0,
    tramos: tramos.length,
  };
}
