import { randomInt } from 'crypto';

export const TZ_COLOMBIA = 'America/Bogota';

/** Fecha local (YYYY-MM-DD) en Colombia. */
export function fechaColombia(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ_COLOMBIA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Inicio y fin (instantes UTC) del día local colombiano indicado. */
export function rangoDiaColombia(fecha: string): { desde: Date; hasta: Date } {
  const desde = new Date(`${fecha}T00:00:00-05:00`);
  return { desde, hasta: new Date(desde.getTime() + 86_400_000) };
}

export function horaColombia(d: Date): string {
  return new Intl.DateTimeFormat('es-CO', { timeZone: TZ_COLOMBIA, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

export function formatoCop(n: number): string {
  return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(n);
}

export function codigoAleatorio(prefijo: string, largo = 6): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = prefijo;
  for (let i = 0; i < largo; i++) s += abc[randomInt(abc.length)];
  return s;
}

export function etiquetaAsiento(i: number): string {
  return `${String.fromCharCode(65 + Math.floor(i / 4))}${(i % 4) + 1}`;
}

export function indiceAsiento(etiqueta: string): number {
  const m = /^([A-Z])([1-4])$/.exec(etiqueta);
  if (!m) return -1;
  return (m[1].charCodeAt(0) - 65) * 4 + (Number(m[2]) - 1);
}

export const round = (n: number, d = 0) => Math.round(n * 10 ** d) / 10 ** d;
