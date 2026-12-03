import { useQuery } from '@tanstack/react-query';
import { Compass, Gauge, Navigation, Share2, Siren, Timer, Waves } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { avisar } from '../components/Layout';
import { MapaNautico } from '../components/MapaNautico';
import { Aviso, Boton, Cargando, Insignia, Tarjeta } from '../components/ui';
import { get, mensajeError } from '../lib/api';
import { ESTADO_VIAJE, fecha, hace, hora, ZONAS } from '../lib/formato';
import { useEventoSocket, useSeguirViaje } from '../lib/socket';

/** CU-03: seguimiento satelital en tiempo real y cálculo de ETA (pasajero o familiar). */
export default function Seguimiento() {
  const { id = '' } = useParams();
  const inicial = useQuery({ queryKey: ['seguimiento', id], queryFn: () => get(`/telemetria/viajes/${id}/seguimiento`), refetchInterval: 60_000 });
  const [vivo, setVivo] = useState<any>(null);
  const [estado, setEstado] = useState<string | null>(null);
  const [sos, setSos] = useState<string | null>(null);
  const [, setTic] = useState(0);
  const [track, setTrack] = useState<{ lat: number; lng: number }[]>([]);

  useEffect(() => {
    if (!inicial.data) return;
    setTrack(inicial.data.track);
    setEstado(inicial.data.viaje.estado);
  }, [inicial.data]);
  useEffect(() => {
    const t = setInterval(() => setTic((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);

  useSeguirViaje(id);
  useEventoSocket('telemetria', (e: any) => {
    if (e.idViaje !== id) return;
    setVivo(e);
    setTrack((tr) => [...tr.slice(-400), { lat: e.lat, lng: e.lng }]);
  });
  useEventoSocket('viaje:estado', (e: any) => e.idViaje === id && setEstado(e.estado));
  useEventoSocket('sos:estado', (e: any) => setSos(e.mensaje));

  if (inicial.isLoading) return <Cargando texto="Conectando con la embarcación…" />;
  if (inicial.isError) return <Aviso tono="peligro">{mensajeError(inicial.error)}</Aviso>;
  const s = inicial.data;
  const pos = vivo ?? s.posicion;
  const a = vivo ?? s.analitica;
  const sinReporte = pos ? Math.round((Date.now() - new Date(pos.timestamp).getTime()) / 1000) : null;
  const zonaSombra = sinReporte !== null && sinReporte > 60 && ['EN_NAVEGACION', 'EN_EMERGENCIA'].includes(estado ?? '');
  const estimada = zonaSombra ? s.estimada : null;
  const ev = ESTADO_VIAJE[estado ?? s.viaje.estado];
  const enAgua = ['EN_NAVEGACION', 'EN_EMERGENCIA'].includes(estado ?? '');

  async function compartir() {
    const url = location.href;
    try {
      if (navigator.share) await navigator.share({ title: 'Sigue mi lancha en Ruta Segura', text: `${s.viaje.nombreLancha} · ${s.viaje.ruta}`, url });
      else {
        await navigator.clipboard.writeText(url);
        avisar('Enlace copiado: compártelo con tu familia', 'exito');
      }
    } catch {
      /* cancelado */
    }
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap gap-2">
            <Insignia tono={ev?.tono}>{ev?.texto}</Insignia>
            {zonaSombra && <Insignia tono="ambar">Última posición {hace(pos.timestamp)} · navegando en zona de baja señal</Insignia>}
          </div>
          <h1 className="mt-2 text-3xl font-semibold">{s.viaje.nombreLancha}</h1>
          <p className="text-tenue">
            {s.viaje.ruta} · {s.viaje.empresa} · Cap. {s.viaje.capitan} · salida {fecha(s.viaje.horaZarpeReal ?? s.viaje.salida)} {hora(s.viaje.horaZarpeReal ?? s.viaje.salida)}
          </p>
        </div>
        <Boton variante="suave" onClick={compartir}>
          <Share2 className="size-4" /> Compartir con mi familia
        </Boton>
      </div>

      {(sos || estado === 'EN_EMERGENCIA') && (
        <Aviso tono="peligro" className="mb-4" titulo="Emergencia reportada por el capitán">
          {sos ?? 'La Guardacostas fue notificada y la asistencia está en curso. Mantenga la calma y use su chaleco.'}
        </Aviso>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <Tarjeta className="p-2">
          <MapaNautico
            className="h-[min(70dvh,620px)]"
            rutas={[{ id: 'ruta', puntos: s.trazado, punteada: true }]}
            track={track}
            ajustarA={s.trazado}
            muelles={[{ idMuelle: 'o', nombre: 'Origen', ...s.trazado[0] }, { idMuelle: 'd', nombre: s.viaje.destino, ...s.trazado[s.trazado.length - 1] }]}
            lanchas={[
              ...(pos ? [{ id: 'lancha', lat: pos.lat, lng: pos.lng, rumbo: pos.rumboGrados, color: s.viaje.color, alerta: estado === 'EN_EMERGENCIA', etiqueta: `${s.viaje.nombreLancha} · ${pos.velocidadNudos} nudos` }] : []),
              ...(estimada ? [{ id: 'estimada', lat: estimada.lat, lng: estimada.lng, rumbo: pos?.rumboGrados, color: s.viaje.color, estimada: true, etiqueta: 'Posición estimada (estima náutica)' }] : []),
            ]}
          />
        </Tarjeta>
        <div className="space-y-4">
          <Tarjeta>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-tenue">Llegada estimada</div>
            <div className="mt-1 text-4xl font-extrabold text-marea">{enAgua && a?.eta ? hora(a.eta) : estado === 'ARRIBADO' || estado === 'FINALIZADO' ? 'Arribó' : hora(s.viaje.llegadaEstimada)}</div>
            {enAgua && a && (
              <div className="text-sm text-tenue">
                faltan {a.minutosRestantes} min · {a.distanciaRestanteMillas} millas náuticas
              </div>
            )}
            <div className="mt-4">
              <div className="flex justify-between text-xs text-tenue">
                <span>Origen</span>
                <span className="font-bold text-tinta">{a?.progreso ?? (estado === 'ARRIBADO' || estado === 'FINALIZADO' ? 100 : 0)}%</span>
                <span>{s.viaje.destino}</span>
              </div>
              <div className="mt-1 h-3 overflow-hidden rounded-full bg-tinta/10">
                <div className="h-full rounded-full bg-gradient-to-r from-marea to-ambar transition-all duration-1000" style={{ width: `${a?.progreso ?? (estado === 'ARRIBADO' || estado === 'FINALIZADO' ? 100 : 0)}%` }} />
              </div>
            </div>
          </Tarjeta>
          <div className="grid grid-cols-2 gap-3">
            <Metrica icono={<Gauge className="size-4" />} titulo="Velocidad" valor={pos ? `${pos.velocidadNudos} kn` : '—'} detalle={a ? `máx. ${a.velocidadMaxima} kn` : ''} />
            <Metrica icono={<Compass className="size-4" />} titulo="Rumbo" valor={pos?.rumboGrados != null ? `${Math.round(pos.rumboGrados)}°` : '—'} detalle={a ? ZONAS[a.zona] : ''} />
            <Metrica icono={<Waves className="size-4" />} titulo="Marea" valor={a?.marea ? `${a.marea.alturaMts} m` : `${s.marea.alturaMts} m`} detalle={(a?.marea ?? s.marea).tendencia === 'CRECIENTE' ? 'en ascenso' : 'vaciante'} />
            <Metrica icono={<Timer className="size-4" />} titulo="Último reporte" valor={pos ? hace(pos.timestamp) : 'sin datos'} detalle={pos?.origen === 'MQTT' ? 'vía MQTT' : pos?.origen === 'LOTE' ? 'lote diferido' : ''} />
          </div>
          {!pos && (
            <Aviso tono="marea" titulo="Aún sin posición GPS">
              La posición aparecerá cuando el capitán inicie la transmisión de telemetría tras el zarpe.
            </Aviso>
          )}
          {a?.desvioMillas > 0.5 && <Aviso tono="ambar" titulo="Desvío del canal autorizado">{a.desvioMillas} millas fuera del corredor; la autoridad marítima fue alertada.</Aviso>}
          <p className="flex items-start gap-2 text-xs text-tenue">
            <Navigation className="mt-0.5 size-3.5 shrink-0" /> El ETA se recalcula con cada reporte considerando la velocidad observada y la corriente de marea (algoritmo de deriva por mareas). Si la lancha pierde señal por más de 60 s se proyecta una posición estimada.
          </p>
          <p className="flex items-start gap-2 text-xs text-tenue">
            <Siren className="mt-0.5 size-3.5 shrink-0" /> Emergencias en el mar: Guardacostas línea 146.
          </p>
        </div>
      </div>
    </div>
  );
}

function Metrica({ icono, titulo, valor, detalle }: { icono: React.ReactNode; titulo: string; valor: string; detalle?: string }) {
  return (
    <Tarjeta className="p-3.5">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-tenue">
        <span className="text-marea">{icono}</span>
        {titulo}
      </div>
      <div className="mt-1 text-xl font-extrabold">{valor}</div>
      {detalle && <div className="text-xs text-tenue">{detalle}</div>}
    </Tarjeta>
  );
}
