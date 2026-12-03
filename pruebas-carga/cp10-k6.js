/**
 * CP-10 — Prueba de carga y estrés (temporada alta: Festival Folclórico / avistamiento de ballenas).
 *
 * Objetivo del Plan de Calidad: 5.000 usuarios concurrentes buscando de forma continua y ~50
 * transacciones por segundo, con tasa de error < 0,05 % y latencia media < 950 ms.
 *
 * Ejecución (requiere k6: https://k6.io):
 *   # en el backend, eleve el límite del API Gateway para la prueba: THROTTLE_LIMIT=1000000
 *   k6 run -e API=http://localhost:3000/api/v1 -e VUS=5000 pruebas-carga/cp10-k6.js
 * Para una prueba corta en un portátil use -e VUS=200 -e DURACION=1m
 */
import http from 'k6/http';
import { check, sleep } from 'k6';

const API = __ENV.API || 'http://localhost:3000/api/v1';
const VUS = Number(__ENV.VUS || 5000);
const DURACION = __ENV.DURACION || '5m';
const TPS = Number(__ENV.TPS || 50);

const DESTINOS = ['JUA', 'LAD', 'LBO', 'PIA', 'BAZ', 'RAP', 'CAJ', 'DAG', 'ANC'];
const fecha = (dias) => new Date(Date.now() + dias * 86400000 - 5 * 3600000).toISOString().slice(0, 10);

export const options = {
  scenarios: {
    busquedas: { executor: 'constant-vus', vus: VUS, duration: DURACION, exec: 'buscar' },
    transacciones: { executor: 'constant-arrival-rate', rate: TPS, timeUnit: '1s', duration: DURACION, preAllocatedVUs: 200, maxVUs: 1000, exec: 'cotizar' },
  },
  thresholds: {
    http_req_failed: ['rate<0.0005'],
    http_req_duration: ['avg<950'],
  },
};

export function setup() {
  // viajes disponibles para cotizar
  const r = http.get(`${API}/viajes/buscar?origen=BUN-TUR&destino=JUA&fecha=${fecha(1)}`);
  const viajes = (r.json('resultados') || []).map((v) => v.idViaje);
  return { viajes };
}

export function buscar() {
  const destino = DESTINOS[Math.floor(Math.random() * DESTINOS.length)];
  const r = http.get(`${API}/viajes/buscar?origen=BUN-TUR&destino=${destino}&fecha=${fecha(1 + Math.floor(Math.random() * 7))}`, { tags: { nombre: 'buscar' } });
  check(r, { 'búsqueda 200': (x) => x.status === 200 });
  sleep(1 + Math.random() * 2);
}

export function cotizar(datos) {
  if (!datos.viajes.length) return;
  const viajeId = datos.viajes[Math.floor(Math.random() * datos.viajes.length)];
  const r = http.post(`${API}/reservas/cotizar`, JSON.stringify({ viajeId, pasajeros: [{ edad: 30 }, { edad: 8 }] }), { headers: { 'Content-Type': 'application/json' }, tags: { nombre: 'cotizar' } });
  check(r, { 'cotización 201': (x) => x.status === 201 });
}
