import { FaseMarea, TendenciaMarea } from './tide-model';

/**
 * com.rutasegura.analytics — SafetyIndex Engine (Algoritmo 10.1 del Documento Técnico).
 *
 *   IS = (W_clima × F_clima) + (W_marea × F_marea) + (W_hist × F_hist) + (W_lancha × F_lancha)
 *
 *   W_clima = 0.35   F_clima = 100 − (2.5 × V_v) − (15 × H_o)   (limitado entre 0 y 100)
 *   W_marea = 0.25   F_marea = 100 en pleamar/media marea; 45 en bajamar (riesgo de varadura)
 *   W_hist  = 0.20   F_hist  = max(0, 100 − 20 × num_incidentes)  (mismo tramo y mes, últimos 3 años)
 *   W_lancha= 0.20   F_lancha= 100 si inspección/póliza/chalecos al día; 0 si vencida
 *
 * Interpretación: IS ≥ 75 RECOMENDADO · 55 ≤ IS < 75 PRECAUCIÓN · IS < 55 NO RECOMENDADO / RESTRINGIDO
 */
export const PESOS_INDICE = { clima: 0.35, marea: 0.25, historial: 0.2, lancha: 0.2 } as const;

/** FA-2 / R02: umbrales de restricción automática en bocanas abiertas. */
export const UMBRAL_VIENTO_RESTRICCION_NUDOS = 25;
export const UMBRAL_OLA_RESTRICCION_MTS = 2.5;

export type ClasificacionIndice = 'RECOMENDADO' | 'PRECAUCION' | 'NO_RECOMENDADO' | 'RESTRINGIDO';

export interface EntradaIndice {
  vientoNudos: number;
  alturaOlaMts: number;
  faseMarea: FaseMarea;
  tendenciaMarea?: TendenciaMarea;
  alturaMareaMts?: number;
  caladoRequeridoMts?: number;
  numIncidentes: number;
  lanchaAlDia: boolean;
  marAbierto?: boolean;
  puertoCerrado?: boolean;
  motivoCierre?: string;
  horaSalida?: Date;
}

export interface FactorIndice {
  clave: 'clima' | 'marea' | 'historial' | 'lancha';
  nombre: string;
  peso: number;
  valor: number;
  aporte: number;
  descripcion: string;
}

export interface ResultadoIndice {
  score: number;
  clasificacion: ClasificacionIndice;
  esRecomendado: boolean;
  restringido: boolean;
  recomendacion: string;
  advertencia: string | null;
  cambioFechaSinPenalidad: boolean;
  semaforo: 'VERDE' | 'AMBAR' | 'ROJO';
  factores: FactorIndice[];
  hora: string;
}

const clamp = (n: number, min = 0, max = 100) => Math.max(min, Math.min(max, n));

export function factorClima(vientoNudos: number, alturaOlaMts: number): number {
  return clamp(100 - 2.5 * vientoNudos - 15 * alturaOlaMts);
}

export function factorMarea(fase: FaseMarea, alturaMareaMts?: number, caladoRequeridoMts?: number): number {
  if (fase === 'BAJAMAR') return 45;
  if (alturaMareaMts !== undefined && caladoRequeridoMts !== undefined && alturaMareaMts < caladoRequeridoMts) return 45;
  return 100;
}

export function factorHistorial(numIncidentes: number): number {
  return Math.max(0, 100 - 20 * numIncidentes);
}

export function factorLancha(alDia: boolean): number {
  return alDia ? 100 : 0;
}

export function clasificar(score: number, restringido: boolean): ClasificacionIndice {
  if (restringido) return 'RESTRINGIDO';
  if (score >= 75) return 'RECOMENDADO';
  if (score >= 55) return 'PRECAUCION';
  return 'NO_RECOMENDADO';
}

function describirClima(v: number, h: number): string {
  const viento = v <= 10 ? `viento suave ${v} nudos` : v <= 18 ? `viento moderado ${v} nudos` : v <= 25 ? `viento fuerte ${v} nudos` : `ráfagas peligrosas ${v} nudos`;
  const estado = v <= 10 && h <= 1.2 ? 'Buenas' : v <= 18 && h <= 2 ? 'Aceptables' : v <= 25 && h <= 2.5 ? 'Adversas' : 'Peligrosas';
  return `${estado} (${viento}, oleaje de ${h} m)`;
}

function describirHora(fecha: Date | undefined, fase: FaseMarea, tendencia?: TendenciaMarea): string {
  const f = fecha ?? new Date();
  const h = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: 'America/Bogota' }).format(f));
  const franja = h < 5 ? 'Madrugada' : h < 12 ? 'Mañana' : h < 17 ? 'Tarde' : h < 19 ? 'Crepúsculo' : 'Noche';
  const hora = new Intl.DateTimeFormat('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' }).format(f);
  const marea =
    fase === 'BAJAMAR'
      ? 'bajamar: riesgo de varadura en esteros'
      : tendencia === 'CRECIENTE'
        ? 'marea en ascenso favorable'
        : fase === 'PLEAMAR'
          ? 'pleamar, calado seguro'
          : 'media marea en descenso';
  return `${franja} (${hora} – ${marea})`;
}

export function calcularIndiceSeguridad(e: EntradaIndice): ResultadoIndice {
  const fClima = factorClima(e.vientoNudos, e.alturaOlaMts);
  const fMarea = factorMarea(e.faseMarea, e.alturaMareaMts, e.caladoRequeridoMts);
  const fHist = factorHistorial(e.numIncidentes);
  const fLancha = factorLancha(e.lanchaAlDia);

  const factores: FactorIndice[] = [
    { clave: 'clima', nombre: 'Condiciones climáticas', peso: PESOS_INDICE.clima, valor: fClima, aporte: PESOS_INDICE.clima * fClima, descripcion: describirClima(e.vientoNudos, e.alturaOlaMts) },
    { clave: 'marea', nombre: 'Estado de la marea', peso: PESOS_INDICE.marea, valor: fMarea, aporte: PESOS_INDICE.marea * fMarea, descripcion: describirHora(e.horaSalida, e.faseMarea, e.tendenciaMarea) },
    {
      clave: 'historial',
      nombre: 'Historial de incidentes',
      peso: PESOS_INDICE.historial,
      valor: fHist,
      aporte: PESOS_INDICE.historial * fHist,
      descripcion: e.numIncidentes === 0 ? 'Sin incidentes registrados en este tramo y mes (últimos 3 años)' : `${e.numIncidentes} incidente(s) en este tramo y mes (últimos 3 años)`,
    },
    {
      clave: 'lancha',
      nombre: 'Condición técnica de la embarcación',
      peso: PESOS_INDICE.lancha,
      valor: fLancha,
      aporte: PESOS_INDICE.lancha * fLancha,
      descripcion: e.lanchaAlDia ? 'Inspección DIMAR, póliza y chalecos al día' : 'Inspección o póliza vencida / chalecos insuficientes',
    },
  ];

  const score = Math.round(factores.reduce((s, f) => s + f.aporte, 0));
  const restriccionClima = !!e.marAbierto && (e.vientoNudos > UMBRAL_VIENTO_RESTRICCION_NUDOS || e.alturaOlaMts > UMBRAL_OLA_RESTRICCION_MTS);
  const restringido = !!e.puertoCerrado || restriccionClima;
  const clasificacion = clasificar(score, restringido);

  const recomendaciones: Record<ClasificacionIndice, string> = {
    RECOMENDADO: 'Viaje recomendado',
    PRECAUCION: 'Viaje en precaución: navegar con piloto experimentado',
    NO_RECOMENDADO: 'Viaje no recomendado',
    RESTRINGIDO: e.puertoCerrado ? 'Viaje restringido por Capitanía de Puerto' : 'Viaje restringido por alerta meteomarina',
  };

  let advertencia: string | null = null;
  if (e.puertoCerrado) advertencia = e.motivoCierre ?? 'Puerto cerrado por condiciones meteorológicas adversas';
  else if (restriccionClima) advertencia = `Restricción automática: viento de ${e.vientoNudos} nudos u oleaje de ${e.alturaOlaMts} m en bocana abierta`;
  else if (score < 50) advertencia = 'Viaje no recomendado: Fuertes ráfagas de viento y oleaje elevado en la bocana';
  else if (score < 55) advertencia = 'Condiciones desfavorables para navegar';

  return {
    score,
    clasificacion,
    esRecomendado: clasificacion === 'RECOMENDADO',
    restringido,
    recomendacion: recomendaciones[clasificacion],
    advertencia,
    cambioFechaSinPenalidad: restringido || score < 50,
    semaforo: clasificacion === 'RECOMENDADO' ? 'VERDE' : clasificacion === 'PRECAUCION' ? 'AMBAR' : 'ROJO',
    factores: factores.map((f) => ({ ...f, aporte: Math.round(f.aporte * 10) / 10 })),
    hora: (e.horaSalida ?? new Date()).toISOString(),
  };
}
