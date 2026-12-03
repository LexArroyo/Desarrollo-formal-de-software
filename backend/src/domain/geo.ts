/**
 * Geometría náutica sobre el elipsoide WGS 84 (aproximación esférica).
 * Las distancias se expresan en millas náuticas (1 mn = 1852 m).
 */
export interface Coordenada {
  lat: number;
  lng: number;
}

const RADIO_TIERRA_MN = 3440.065; // radio medio terrestre en millas náuticas
const rad = (g: number) => (g * Math.PI) / 180;
const grados = (r: number) => (r * 180) / Math.PI;

/** Distancia ortodrómica (Haversine) en millas náuticas. */
export function distanciaMillas(a: Coordenada, b: Coordenada): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * RADIO_TIERRA_MN * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Rumbo inicial (0-360°, 0 = norte) de a hacia b. */
export function rumbo(a: Coordenada, b: Coordenada): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return (grados(Math.atan2(y, x)) + 360) % 360;
}

/** Punto destino tras navegar `millas` con rumbo `rumboGrados` (estima náutica / Dead Reckoning). */
export function puntoDestino(origen: Coordenada, rumboGrados: number, millas: number): Coordenada {
  const d = millas / RADIO_TIERRA_MN;
  const th = rad(rumboGrados);
  const lat1 = rad(origen.lat);
  const lng1 = rad(origen.lng);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(th));
  const lng2 = lng1 + Math.atan2(Math.sin(th) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: grados(lat2), lng: ((grados(lng2) + 540) % 360) - 180 };
}

/** Interpolación lineal entre dos coordenadas (t ∈ [0,1]). */
export function interpolar(a: Coordenada, b: Coordenada, t: number): Coordenada {
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
}

/** Longitud total de una polilínea en millas náuticas. */
export function longitudPolilinea(puntos: Coordenada[]): number {
  let total = 0;
  for (let i = 1; i < puntos.length; i++) total += distanciaMillas(puntos[i - 1], puntos[i]);
  return total;
}

export interface Proyeccion {
  punto: Coordenada;
  /** índice del segmento [i, i+1] más cercano */
  segmento: number;
  /** fracción dentro del segmento */
  t: number;
  /** distancia (mn) desde la posición hasta la polilínea — desvío de ruta */
  desvioMillas: number;
  /** millas recorridas desde el origen de la polilínea hasta la proyección */
  recorridoMillas: number;
}

/**
 * Proyecta una posición sobre la polilínea de la ruta (proyección plana local, suficiente a escala de bahía).
 * Permite calcular desvío de ruta, progreso porcentual y distancia restante.
 */
export function proyectarSobreRuta(pos: Coordenada, ruta: Coordenada[]): Proyeccion {
  const cosLat = Math.cos(rad(pos.lat));
  let mejor: Proyeccion = { punto: ruta[0], segmento: 0, t: 0, desvioMillas: Infinity, recorridoMillas: 0 };
  let acumulado = 0;
  for (let i = 0; i < ruta.length - 1; i++) {
    const a = ruta[i];
    const b = ruta[i + 1];
    const ax = a.lng * cosLat, ay = a.lat;
    const bx = b.lng * cosLat, by = b.lat;
    const px = pos.lng * cosLat, py = pos.lat;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const punto = interpolar(a, b, t);
    const desvio = distanciaMillas(pos, punto);
    const largoSeg = distanciaMillas(a, b);
    if (desvio < mejor.desvioMillas) {
      mejor = { punto, segmento: i, t, desvioMillas: desvio, recorridoMillas: acumulado + largoSeg * t };
    }
    acumulado += largoSeg;
  }
  return mejor;
}

/** Puntos restantes de la ruta desde la proyección actual hasta el destino. */
export function rutaRestante(pos: Coordenada, ruta: Coordenada[]): Coordenada[] {
  const p = proyectarSobreRuta(pos, ruta);
  return [pos, p.punto, ...ruta.slice(p.segmento + 1)];
}

/** Punto dentro de polígono (ray casting). */
export function dentroDePoligono(p: Coordenada, poligono: Coordenada[]): boolean {
  let dentro = false;
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i++) {
    const xi = poligono[i].lng, yi = poligono[i].lat;
    const xj = poligono[j].lng, yj = poligono[j].lat;
    const cruza = yi > p.lat !== yj > p.lat && p.lng < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi;
    if (cruza) dentro = !dentro;
  }
  return dentro;
}

/**
 * Geocerca aproximada del canal interior de la Bahía de Buenaventura (RN-05: máx. 10 nudos).
 * Fuera de este polígono se considera mar abierto / bocanas.
 */
export const GEOCERCA_BAHIA_INTERNA: Coordenada[] = [
  { lat: 3.915, lng: -77.11 },
  { lat: 3.915, lng: -76.98 },
  { lat: 3.8, lng: -76.98 },
  { lat: 3.8, lng: -77.06 },
  { lat: 3.818, lng: -77.175 },
  { lat: 3.86, lng: -77.175 },
  { lat: 3.885, lng: -77.13 },
];

/** Convierte GeoJSON (LineString / Point) a coordenadas. */
export function lineStringACoords(geo: { coordinates: number[][] } | null | undefined): Coordenada[] {
  return (geo?.coordinates ?? []).map(([lng, lat]) => ({ lat, lng }));
}

export function puntoACoord(geo: { coordinates: number[] } | null | undefined): Coordenada | null {
  if (!geo?.coordinates) return null;
  return { lng: geo.coordinates[0], lat: geo.coordinates[1] };
}

export function coordAPunto(c: Coordenada) {
  return { type: 'Point' as const, coordinates: [c.lng, c.lat] };
}

export function coordsALineString(cs: Coordenada[]) {
  return { type: 'LineString' as const, coordinates: cs.map((c) => [c.lng, c.lat]) };
}
