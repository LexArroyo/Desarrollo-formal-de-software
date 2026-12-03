import L from 'leaflet';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet';

export interface Punto {
  lat: number;
  lng: number;
}

export interface LanchaMapa {
  id: string;
  lat: number;
  lng: number;
  rumbo?: number | null;
  color?: string;
  etiqueta?: ReactNode;
  alerta?: boolean;
  estimada?: boolean;
  seleccionada?: boolean;
  alHacerClic?: () => void;
}

export const CENTRO_BUENAVENTURA: [number, number] = [3.86, -77.18];

function iconoLancha(color: string, rumbo: number, alerta: boolean, estimada: boolean, seleccionada: boolean) {
  const tam = seleccionada ? 40 : 32;
  const anillo = alerta ? `<circle cx="20" cy="20" r="18" fill="none" stroke="#dc2626" stroke-width="3" class="parpadeo"/>` : seleccionada ? `<circle cx="20" cy="20" r="18" fill="none" stroke="#f59e0b" stroke-width="3"/>` : '';
  return L.divIcon({
    className: 'lancha-icono',
    iconSize: [tam, tam],
    iconAnchor: [tam / 2, tam / 2],
    html: `<svg width="${tam}" height="${tam}" viewBox="0 0 40 40" style="opacity:${estimada ? 0.55 : 1}">${anillo}
      <g transform="rotate(${rumbo} 20 20)"><path d="M20 5 L28 30 L20 25 L12 30 Z" fill="${alerta ? '#dc2626' : color}" stroke="white" stroke-width="2" stroke-linejoin="round" ${estimada ? 'stroke-dasharray="3 2"' : ''}/></g></svg>`,
  });
}

/** Marcador con interpolación cinemática: se desplaza suavemente hacia la nueva posición sin saltos. */
function LanchaMarcador({ l }: { l: LanchaMapa }) {
  const [pos, setPos] = useState<[number, number]>([l.lat, l.lng]);
  const desde = useRef<[number, number]>([l.lat, l.lng]);
  useEffect(() => {
    const inicio = performance.now();
    const origen = desde.current;
    const destino: [number, number] = [l.lat, l.lng];
    let id = 0;
    const paso = (t: number) => {
      const f = Math.min(1, (t - inicio) / 1200);
      const p: [number, number] = [origen[0] + (destino[0] - origen[0]) * f, origen[1] + (destino[1] - origen[1]) * f];
      desde.current = p;
      setPos(p);
      if (f < 1) id = requestAnimationFrame(paso);
    };
    id = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(id);
  }, [l.lat, l.lng]);
  const icono = useMemo(() => iconoLancha(l.color ?? '#0f766e', l.rumbo ?? 0, !!l.alerta, !!l.estimada, !!l.seleccionada), [l.color, l.rumbo, l.alerta, l.estimada, l.seleccionada]);
  return (
    <Marker position={pos} icon={icono} eventHandlers={l.alHacerClic ? { click: l.alHacerClic } : undefined} zIndexOffset={l.alerta ? 1000 : l.seleccionada ? 500 : 0}>
      {l.etiqueta && (
        <Tooltip direction="top" offset={[0, -14]} opacity={0.95}>
          {l.etiqueta}
        </Tooltip>
      )}
    </Marker>
  );
}

function Ajustar({ puntos, clave }: { puntos: Punto[]; clave: string }) {
  const map = useMap();
  useEffect(() => {
    if (puntos.length > 1) map.fitBounds(L.latLngBounds(puntos.map((p) => [p.lat, p.lng])), { padding: [30, 30], maxZoom: 13 });
    // sólo al cambiar la clave (ruta), no con cada actualización
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, map]);
  return null;
}

function Centrar({ en }: { en?: [number, number] | null }) {
  const map = useMap();
  useEffect(() => {
    if (en) map.panTo(en, { animate: true });
  }, [en?.[0], en?.[1], map]);
  return null;
}

export function MapaNautico({
  rutas = [],
  lanchas = [],
  muelles = [],
  track,
  extra,
  ajustarA,
  seguir,
  zoom = 11,
  className = 'h-[420px]',
}: {
  rutas?: { id: string; puntos: Punto[]; color?: string; punteada?: boolean; grosor?: number }[];
  lanchas?: LanchaMapa[];
  muelles?: { idMuelle: string; nombre: string; lat?: number; lng?: number }[];
  track?: Punto[];
  extra?: ReactNode;
  ajustarA?: Punto[];
  seguir?: [number, number] | null;
  zoom?: number;
  className?: string;
}) {
  return (
    <div className={`overflow-hidden rounded-2xl ring-1 ring-borde ${className}`}>
      <MapContainer center={CENTRO_BUENAVENTURA} zoom={zoom} scrollWheelZoom className="h-full w-full" attributionControl>
        <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · cartas <a href="https://www.openseamap.org">OpenSeaMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <TileLayer url="https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png" opacity={0.9} />
        {rutas.map((r) => (
          <Polyline key={r.id} positions={r.puntos.map((p) => [p.lat, p.lng])} pathOptions={{ color: r.color ?? '#0f766e', weight: r.grosor ?? 3, opacity: 0.75, dashArray: r.punteada ? '6 8' : undefined }} />
        ))}
        {track && track.length > 1 && <Polyline positions={track.map((p) => [p.lat, p.lng])} pathOptions={{ color: '#f59e0b', weight: 4, opacity: 0.9 }} />}
        {muelles
          .filter((m) => m.lat !== undefined && m.lng !== undefined)
          .map((m) => (
            <CircleMarker key={m.idMuelle} center={[m.lat!, m.lng!]} radius={5} pathOptions={{ color: '#fff', weight: 2, fillColor: '#1e3a5f', fillOpacity: 1 }}>
              <Tooltip direction="right" offset={[6, 0]}>
                {m.nombre}
              </Tooltip>
            </CircleMarker>
          ))}
        {lanchas.map((l) => (
          <LanchaMarcador key={l.id} l={l} />
        ))}
        {extra}
        {ajustarA && <Ajustar puntos={ajustarA} clave={ajustarA.length ? `${ajustarA[0].lat},${ajustarA[ajustarA.length - 1].lng},${ajustarA.length}` : ''} />}
        <Centrar en={seguir} />
      </MapContainer>
    </div>
  );
}
