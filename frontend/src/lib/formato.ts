const TZ = 'America/Bogota';

const fmtCop = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
export const cop = (n: number | string | null | undefined) => fmtCop.format(Number(n ?? 0));

export const hora = (d: string | Date | null | undefined) => (d ? new Intl.DateTimeFormat('es-CO', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(new Date(d)) : '—');
export const hora24 = (d: string | Date) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(d));
export const fecha = (d: string | Date | null | undefined) => (d ? new Intl.DateTimeFormat('es-CO', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(d)) : '—');
export const fechaLarga = (d: string | Date) => new Intl.DateTimeFormat('es-CO', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d));
export const fechaHora = (d: string | Date | null | undefined) => (d ? `${fecha(d)} · ${hora(d)}` : '—');

/** Fecha local (YYYY-MM-DD) en Colombia, desplazada `dias`. */
export const fechaISO = (dias = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(Date.now() + dias * 86_400_000));

export function duracion(min: number | null | undefined) {
  if (min === null || min === undefined) return '—';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
}

export function hace(d: string | Date) {
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return `hace ${s} s`;
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return `hace ${Math.round(s / 86400)} d`;
}

export const ESTADO_VIAJE: Record<string, { texto: string; tono: 'marea' | 'ambar' | 'peligro' | 'exito' | 'neutro' }> = {
  PROGRAMADO: { texto: 'Programado', tono: 'marea' },
  RETRASADO: { texto: 'Retrasado', tono: 'ambar' },
  ABORDANDO: { texto: 'Abordando', tono: 'ambar' },
  EN_NAVEGACION: { texto: 'En navegación', tono: 'exito' },
  EN_EMERGENCIA: { texto: 'En emergencia', tono: 'peligro' },
  ARRIBADO: { texto: 'Arribado', tono: 'neutro' },
  FINALIZADO: { texto: 'Finalizado', tono: 'neutro' },
  CANCELADO: { texto: 'Cancelado', tono: 'peligro' },
};

export const ESTADO_PAGO: Record<string, { texto: string; tono: 'marea' | 'ambar' | 'peligro' | 'exito' | 'neutro' }> = {
  PENDIENTE: { texto: 'Pendiente de pago', tono: 'ambar' },
  APROBADO: { texto: 'Pagada', tono: 'exito' },
  RECHAZADO: { texto: 'Pago rechazado', tono: 'peligro' },
  EXPIRADO: { texto: 'Vencida', tono: 'neutro' },
  CANCELADO: { texto: 'Cancelada', tono: 'neutro' },
  REEMBOLSADO: { texto: 'Reembolsada', tono: 'marea' },
  REEMBOLSO_PARCIAL: { texto: 'Reembolso parcial', tono: 'marea' },
};

export const METODOS_PAGO: Record<string, string> = {
  NEQUI: 'Nequi',
  DAVIPLATA: 'Daviplata',
  PSE: 'PSE',
  TARJETA: 'Tarjeta',
  EFECTY: 'Efecty',
  TAQUILLA: 'Pago en taquilla',
  EFECTIVO_TAQUILLA: 'Efectivo en taquilla',
};

export const TIPOS_EMERGENCIA: Record<string, string> = {
  AVERIA_MOTOR: 'Avería de motor',
  VIA_DE_AGUA: 'Vía de agua',
  MEDICA: 'Emergencia médica',
  ACCIDENTE: 'Accidente / colisión',
  INCENDIO: 'Conato de incendio',
  ASALTO: 'Asalto / piratería',
  OTRO: 'Otra emergencia',
};

export const ZONAS: Record<string, string> = { BAHIA_INTERNA: 'Bahía interna', MAR_ABIERTO: 'Mar abierto', ESTERO_RIO: 'Esteros y ríos' };
