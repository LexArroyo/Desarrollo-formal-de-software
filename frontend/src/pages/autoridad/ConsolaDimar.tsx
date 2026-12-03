import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Anchor, Bell, BellOff, CheckCircle2, Clock, CloudLightning, FileCheck2, Gauge, Lock, LockOpen, Navigation, Radar, Route, Ship, Siren, Users, Waves } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { CircleMarker, Tooltip as MapTooltip } from 'react-leaflet';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { avisar } from '../../components/Layout';
import { MapaNautico } from '../../components/MapaNautico';
import { Aviso, Boton, Campo, Cargando, Dato, Entrada, Insignia, Modal, Pestanas, Selector, Tarjeta, cx } from '../../components/ui';
import { get, mensajeError, patch, post } from '../../lib/api';
import { duracion, ESTADO_VIAJE, fechaHora, hace, hora, TIPOS_EMERGENCIA, ZONAS } from '../../lib/formato';
import { useEventoSocket } from '../../lib/socket';
import { Manifiesto } from '../operador/Operador';

type Lado = 'flota' | 'zarpes' | 'alertas' | 'clima' | 'trafico';

/** Alarma sonora ininterrumpida mientras exista un SOS sin confirmar (CU-06 paso 5). */
function useAlarma(activa: boolean, habilitada: boolean) {
  const ctx = useRef<AudioContext | null>(null);
  useEffect(() => {
    if (!activa || !habilitada) return;
    ctx.current ??= new AudioContext();
    const c = ctx.current;
    const sonar = () => {
      [0, 0.25].forEach((d) => {
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(960, c.currentTime + d);
        o.frequency.linearRampToValueAtTime(620, c.currentTime + d + 0.22);
        g.gain.value = 0.18;
        o.connect(g);
        g.connect(c.destination);
        o.start(c.currentTime + d);
        o.stop(c.currentTime + d + 0.22);
      });
    };
    sonar();
    const t = setInterval(sonar, 1100);
    return () => clearInterval(t);
  }, [activa, habilitada]);
}

export default function ConsolaDimar() {
  const qc = useQueryClient();
  const radar = useQuery({ queryKey: ['radar'], queryFn: () => get('/authority/fleet-radar'), refetchInterval: 20_000 });
  const [posiciones, setPosiciones] = useState<Record<string, any>>({});
  const [lado, setLado] = useState<Lado>('flota');
  const [seleccion, setSeleccion] = useState<string | null>(null);
  const [filtros, setFiltros] = useState({ empresa: '', zona: '', velMin: '', velMax: '' });
  const [sonido, setSonido] = useState(false);
  const recargar = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refrescar = () => {
    if (recargar.current) return;
    recargar.current = setTimeout(() => {
      recargar.current = null;
      qc.invalidateQueries({ queryKey: ['radar'] });
    }, 800);
  };

  useEventoSocket('telemetria', (e: any) => setPosiciones((p) => ({ ...p, [e.idViaje]: e })));
  useEventoSocket('sos:nuevo', (s: any) => {
    refrescar();
    avisar(`🚨 SOS ${TIPOS_EMERGENCIA[s.tipoAlerta] ?? s.tipoAlerta} — ${s.viaje?.nombreLancha ?? s.matricula}`, 'peligro');
  });
  useEventoSocket('sos:actualizado', refrescar);
  useEventoSocket('alerta', (a: any) => {
    refrescar();
    if (a.tipo !== 'SOS') avisar(a.mensaje, 'ambar');
  });
  useEventoSocket('viaje:estado', refrescar);
  useEventoSocket('zarpe:solicitado', (z: any) => {
    refrescar();
    avisar(`Solicitud de zarpe: ${z.embarcacion} · ${z.ruta} (${z.abordados} a bordo)`, 'marea');
  });
  useEventoSocket('clima:actualizado', refrescar);
  useEventoSocket('puerto:orden', refrescar);

  const d = radar.data;
  const sinConfirmar = (d?.sosActivos ?? []).filter((s: any) => s.estadoAtencion === 'DISPARADA');
  useAlarma(sinConfirmar.length > 0, sonido);

  const flota = useMemo(() => {
    return (d?.flota ?? [])
      .map((f: any) => {
        const vivo = posiciones[f.idViaje];
        const pos = vivo ?? f.posicion;
        const analitica = vivo ?? f.analitica;
        return { ...f, pos, analitica, zona: analitica?.zona ?? f.zonaRuta };
      })
      .filter((f: any) => (!filtros.empresa || f.empresaId === filtros.empresa) && (!filtros.zona || f.zona === filtros.zona))
      .filter((f: any) => {
        const vel = f.pos?.velocidadNudos ?? 0;
        return (!filtros.velMin || vel >= Number(filtros.velMin)) && (!filtros.velMax || vel <= Number(filtros.velMax));
      });
  }, [d, posiciones, filtros]);
  const empresas = useMemo(() => [...new Map((d?.flota ?? []).map((f: any) => [f.empresaId, f.empresa])).entries()] as [string, string][], [d]);

  if (radar.isLoading) return <Cargando texto="Conectando con el radar marítimo…" />;
  if (radar.isError) return <Aviso tono="peligro">{mensajeError(radar.error)}</Aviso>;
  const k = d.kpis;
  const sel = flota.find((f: any) => f.idViaje === seleccion);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[12px] font-semibold uppercase tracking-[0.2em] text-marea">Capitanía de Puerto de Buenaventura · Guardacostas</p>
          <h1 className="mt-1 flex items-center gap-2 text-3xl font-semibold">
            <Radar className="size-7 text-marea" /> Radar marítimo en tiempo real
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Boton variante={sonido ? 'suave' : 'acento'} onClick={() => setSonido((s) => !s)} title="Los navegadores exigen una interacción para reproducir sonido">
            {sonido ? <Bell className="size-4" /> : <BellOff className="size-4" />} {sonido ? 'Alarma sonora activa' : 'Activar alarma sonora'}
          </Boton>
          <span className="text-xs text-tenue">Actualizado {hace(d.generado)}</span>
        </div>
      </div>

      {sinConfirmar.map((s: any) => (
        <BannerSos key={s.idIncidente} s={s} alCambiar={refrescar} />
      ))}
      {(d.sosActivos ?? [])
        .filter((s: any) => s.estadoAtencion === 'EN_ATENCION_SAR')
        .map((s: any) => (
          <Aviso key={s.idIncidente} tono="ambar" className="mb-3" titulo={`Operación SAR en curso — ${s.viaje?.nombreLancha ?? s.matricula} (${TIPOS_EMERGENCIA[s.tipoAlerta]})`}>
            <div className="flex flex-wrap items-center gap-2">
              Confirmada {hora(s.atendidoAt)} · {s.personasABordo} personas · {s.lat?.toFixed(4)}, {s.lng?.toFixed(4)}
              <Boton variante="exito" onClick={async () => { await patch(`/authority/sos/${s.idIncidente}`, { estado: 'RESCATADOS' }); refrescar(); }}>
                Personas rescatadas
              </Boton>
              <Boton variante="suave" onClick={async () => { await patch(`/authority/sos/${s.idIncidente}`, { estado: 'FALSA_ALARMA' }); refrescar(); }}>
                Falsa alarma
              </Boton>
            </div>
          </Aviso>
        ))}
      {!!d.condiciones?.ordenesActivas?.length && (
        <Aviso tono="peligro" className="mb-3" titulo="Orden de puerto cerrado vigente">
          {d.condiciones.ordenesActivas.map((o: any) => `${o.motivo} (${o.alcance === 'TODAS' ? 'todas las rutas' : 'mar abierto'})`).join(' · ')}
        </Aviso>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Dato etiqueta="Rutas activas" valor={k.rutasActivas} detalle={`${k.viajesHoy} viajes hoy`} icono={<Route className="size-4" />} />
        <Dato etiqueta="En operación" valor={k.embarcacionesEnOperacion} detalle="embarcaciones navegando" icono={<Ship className="size-4" />} tono="exito" />
        <Dato etiqueta="Personas en el agua" valor={k.personasEnAgua} icono={<Users className="size-4" />} />
        <Dato etiqueta="Incidentes reportados" valor={k.incidentesReportados} detalle={`${k.sosHoy} SOS hoy`} icono={<AlertTriangle className="size-4" />} tono={k.incidentesReportados ? 'peligro' : 'marea'} />
        <Dato etiqueta="Tiempo promedio" valor={duracion(k.tiempoPromedioViajeMin)} detalle="últimos 30 días" icono={<Clock className="size-4" />} />
        <Dato etiqueta="Zarpes por autorizar" valor={k.zarpesPendientes} icono={<FileCheck2 className="size-4" />} tono={k.zarpesPendientes ? 'ambar' : 'marea'} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
        <div className="space-y-3">
          <Tarjeta className="flex flex-wrap items-end gap-3 p-3">
            <Campo etiqueta="Cooperativa" className="min-w-[180px] flex-1">
              <Selector value={filtros.empresa} onChange={(e) => setFiltros({ ...filtros, empresa: e.target.value })}>
                <option value="">Todas</option>
                {empresas.map(([id, n]) => (
                  <option key={id} value={id}>
                    {n}
                  </option>
                ))}
              </Selector>
            </Campo>
            <Campo etiqueta="Zona" className="min-w-[160px] flex-1">
              <Selector value={filtros.zona} onChange={(e) => setFiltros({ ...filtros, zona: e.target.value })}>
                <option value="">Todas</option>
                {Object.entries(ZONAS).map(([z, t]) => (
                  <option key={z} value={z}>
                    {t}
                  </option>
                ))}
              </Selector>
            </Campo>
            <Campo etiqueta="Velocidad (kn)" className="w-44">
              <div className="flex gap-1">
                <Entrada type="number" placeholder="mín" value={filtros.velMin} onChange={(e) => setFiltros({ ...filtros, velMin: e.target.value })} />
                <Entrada type="number" placeholder="máx" value={filtros.velMax} onChange={(e) => setFiltros({ ...filtros, velMax: e.target.value })} />
              </div>
            </Campo>
          </Tarjeta>
          <Tarjeta className="p-2">
            <MapaNautico
              className="h-[min(68dvh,640px)]"
              muelles={d.muelles}
              rutas={flota.map((f: any) => ({ id: f.idViaje, puntos: f.trazado, color: f.color, punteada: true, grosor: f.idViaje === seleccion ? 4 : 2 }))}
              lanchas={flota
                .filter((f: any) => f.pos)
                .map((f: any) => ({
                  id: f.idViaje,
                  lat: f.pos.lat,
                  lng: f.pos.lng,
                  rumbo: f.pos.rumboGrados,
                  color: f.color,
                  alerta: f.estado === 'EN_EMERGENCIA' || f.analitica?.excesoVelocidad || f.analitica?.desvioMillas > 0.5,
                  seleccionada: f.idViaje === seleccion,
                  estimada: (Date.now() - new Date(f.pos.timestamp).getTime()) / 1000 > 60 && f.estado !== 'ABORDANDO',
                  etiqueta: (
                    <span>
                      <b>{f.nombreLancha}</b> · {f.pos.velocidadNudos} kn
                      <br />
                      {f.empresa} · {f.abordados} a bordo
                    </span>
                  ),
                  alHacerClic: () => {
                    setSeleccion(f.idViaje);
                    setLado('flota');
                  },
                }))}
              extra={(d.sosActivos ?? []).map((s: any) => (
                <CircleMarker key={s.idIncidente} center={[s.lat, s.lng]} radius={16} pathOptions={{ color: '#dc2626', weight: 3, fillColor: '#dc2626', fillOpacity: 0.25, className: 'parpadeo' }}>
                  <MapTooltip permanent direction="top" offset={[0, -14]}>
                    SOS · {s.viaje?.nombreLancha}
                  </MapTooltip>
                </CircleMarker>
              ))}
              seguir={sel?.pos ? [sel.pos.lat, sel.pos.lng] : null}
            />
          </Tarjeta>
        </div>

        <div>
          <Pestanas
            valor={lado}
            cambiar={setLado}
            className="mb-3"
            opciones={[
              { id: 'flota', texto: 'Flota', icono: <Ship className="size-4" /> },
              { id: 'zarpes', texto: 'Zarpes', icono: <FileCheck2 className="size-4" />, contador: k.zarpesPendientes },
              { id: 'alertas', texto: 'Alertas', icono: <AlertTriangle className="size-4" />, contador: d.alertas.length },
              { id: 'clima', texto: 'Clima y puerto', icono: <CloudLightning className="size-4" /> },
              { id: 'trafico', texto: 'Tráfico', icono: <Gauge className="size-4" /> },
            ]}
          />
          {lado === 'flota' && (sel ? <DetalleLancha f={sel} volver={() => setSeleccion(null)} /> : <ListaFlota flota={flota} elegir={setSeleccion} />)}
          {lado === 'zarpes' && <Zarpes alCambiar={refrescar} />}
          {lado === 'alertas' && <Alertas alertas={d.alertas} alCambiar={refrescar} />}
          {lado === 'clima' && <ClimaPuerto condiciones={d.condiciones} alCambiar={refrescar} />}
          {lado === 'trafico' && <Trafico />}
        </div>
      </div>
    </div>
  );
}

function BannerSos({ s, alCambiar }: { s: any; alCambiar: () => void }) {
  const [cargando, setCargando] = useState(false);
  return (
    <div role="alert" className="pulso-sos mb-3 rounded-2xl bg-peligro p-4 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Siren className="parpadeo size-10 shrink-0" />
          <div>
            <div className="text-xl font-extrabold">
              SOS {TIPOS_EMERGENCIA[s.tipoAlerta]?.toUpperCase()} {s.silencioso && '· SILENCIOSO'}
            </div>
            <div className="text-sm opacity-95">
              {s.viaje?.nombreLancha} ({s.matricula}) · {s.viaje?.empresa} · Cap. {s.viaje?.capitan} {s.viaje?.telefonoCapitan} · {s.personasABordo} personas a bordo
            </div>
            <div className="text-sm opacity-95">
              Posición {s.lat?.toFixed(5)}, {s.lng?.toFixed(5)} · rumbo {s.rumboGrados ?? '—'}° · {s.velocidadNudos ?? '—'} kn · {hace(s.createdAt)} · {s.lanchasNotificadas} lanchas cercanas avisadas ·{' '}
              <a href={s.enlaceMapa} target="_blank" rel="noreferrer" className="underline">
                abrir en mapa
              </a>
            </div>
          </div>
        </div>
        <Boton
          variante="suave"
          grande
          cargando={cargando}
          onClick={async () => {
            setCargando(true);
            try {
              await patch(`/authority/sos/${s.idIncidente}`, { estado: 'EN_ATENCION_SAR' });
              avisar('Recepción confirmada: Unidad de Reacción Rápida desplegada', 'exito');
              alCambiar();
            } finally {
              setCargando(false);
            }
          }}
        >
          <CheckCircle2 className="size-5" /> Confirmar recepción · desplegar URR
        </Boton>
      </div>
    </div>
  );
}

function ListaFlota({ flota, elegir }: { flota: any[]; elegir: (id: string) => void }) {
  if (!flota.length) return <Tarjeta className="text-sm text-tenue">No hay embarcaciones en abordaje o navegación con los filtros actuales. (Administración → Simulación permite poner lanchas a navegar para la demostración.)</Tarjeta>;
  return (
    <ul className="max-h-[70dvh] space-y-2 overflow-y-auto pr-1">
      {flota.map((f) => {
        const e = ESTADO_VIAJE[f.estado];
        const sinSenal = f.pos && (Date.now() - new Date(f.pos.timestamp).getTime()) / 1000 > 60 && f.estado !== 'ABORDANDO';
        return (
          <li key={f.idViaje}>
            <button onClick={() => elegir(f.idViaje)} className="tarjeta w-full p-3 text-left hover:ring-2 hover:ring-marea">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-bold">
                  <span className="size-2.5 rounded-full" style={{ background: f.color }} />
                  {f.nombreLancha}
                </span>
                <Insignia tono={e?.tono}>{e?.texto}</Insignia>
              </div>
              <div className="mt-1 text-xs text-tenue">
                {f.ruta} · {f.empresa}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                <span>
                  <b>{f.pos?.velocidadNudos ?? '—'}</b> kn
                </span>
                <span>{f.abordados} a bordo</span>
                {f.analitica && <span>ETA {hora(f.analitica.eta)}</span>}
                {f.analitica?.excesoVelocidad && <span className="font-bold text-peligro">Exceso de velocidad</span>}
                {f.analitica?.desvioMillas > 0.5 && <span className="font-bold text-peligro">Desvío {f.analitica.desvioMillas} mn</span>}
                {sinSenal && <span className="font-bold text-ambar">Sin reporte {hace(f.pos.timestamp)}</span>}
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function DetalleLancha({ f, volver }: { f: any; volver: () => void }) {
  const det = useQuery({ queryKey: ['detalle-dimar', f.idViaje], queryFn: () => get(`/authority/viajes/${f.idViaje}/detalle`) });
  const [manifiesto, setManifiesto] = useState(false);
  const a = f.analitica;
  return (
    <Tarjeta>
      <button onClick={volver} className="mb-2 text-xs font-semibold text-tenue">
        ← Toda la flota
      </button>
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">{f.nombreLancha}</h2>
        <Insignia tono={ESTADO_VIAJE[f.estado]?.tono}>{ESTADO_VIAJE[f.estado]?.texto}</Insignia>
      </div>
      <p className="text-sm text-tenue">
        {f.matricula} · {f.empresa} · {f.ruta}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <Celda icono={<Gauge className="size-4" />} t="Velocidad" v={f.pos ? `${f.pos.velocidadNudos} kn` : '—'} d={a ? `máx. ${a.velocidadMaxima} (${ZONAS[a.zona]})` : ''} />
        <Celda icono={<Navigation className="size-4" />} t="Rumbo" v={f.pos?.rumboGrados != null ? `${Math.round(f.pos.rumboGrados)}°` : '—'} d={f.pos ? hace(f.pos.timestamp) : ''} />
        <Celda icono={<Clock className="size-4" />} t="ETA" v={a ? hora(a.eta) : '—'} d={a ? `${a.distanciaRestanteMillas} mn · ${a.progreso}%` : ''} />
        <Celda icono={<Waves className="size-4" />} t="Marea" v={a?.marea ? `${a.marea.alturaMts} m` : '—'} d={a?.marea?.tendencia === 'CRECIENTE' ? 'creciente' : 'vaciante'} />
        <Celda icono={<Users className="size-4" />} t="A bordo" v={`${f.abordados} / ${f.capacidad}`} d="" />
        <Celda icono={<Anchor className="size-4" />} t="Capitán" v={f.capitan.split(' ').slice(0, 2).join(' ')} d={det.data?.manifiesto?.capitan?.licencia ?? ''} />
      </div>
      {a?.desvioMillas > 0.5 && <Aviso tono="peligro" className="mt-3">Desvío de {a.desvioMillas} mn respecto al canal autorizado</Aviso>}
      <div className="mt-4">
        <div className="mb-1 text-xs font-semibold uppercase text-tenue">Pasajeros a bordo</div>
        {!det.data ? (
          <Cargando />
        ) : (
          <ul className="max-h-48 divide-y divide-borde overflow-y-auto text-sm">
            {det.data.manifiesto.pasajeros.map((p: any) => (
              <li key={p.n} className="flex justify-between py-1.5">
                <span>
                  {p.asiento} · {p.nombre}
                </span>
                <span className="text-xs text-tenue">{p.documento}</span>
              </li>
            ))}
            {!det.data.manifiesto.pasajeros.length && <li className="py-2 text-xs text-tenue">Sin pasajeros registrados a bordo</li>}
          </ul>
        )}
      </div>
      <Boton variante="suave" className="mt-3 w-full" onClick={() => setManifiesto(true)} disabled={!det.data}>
        Ver manifiesto de zarpe
      </Boton>
      {det.data && (
        <Modal abierto={manifiesto} cerrar={() => setManifiesto(false)} titulo="Manifiesto de zarpe" ancho="max-w-3xl">
          <Manifiesto m={det.data.manifiesto} />
        </Modal>
      )}
    </Tarjeta>
  );
}

function Celda({ icono, t, v, d }: { icono: React.ReactNode; t: string; v: string; d: string }) {
  return (
    <div className="rounded-xl bg-tinta/5 p-2.5">
      <div className="flex items-center gap-1 text-[10px] font-semibold uppercase text-tenue">
        {icono}
        {t}
      </div>
      <div className="font-extrabold">{v}</div>
      {d && <div className="text-[11px] text-tenue">{d}</div>}
    </div>
  );
}

function Zarpes({ alCambiar }: { alCambiar: () => void }) {
  const qc = useQueryClient();
  const lista = useQuery({ queryKey: ['zarpes'], queryFn: () => get<any[]>('/authority/zarpes'), refetchInterval: 15_000 });
  const [ver, setVer] = useState<string | null>(null);
  const man = useQuery({ queryKey: ['manifiesto', ver], queryFn: () => get(`/viajes/${ver}/manifiesto`), enabled: !!ver });
  const [error, setError] = useState<string | null>(null);
  const [cancelar, setCancelar] = useState<any>(null);
  const [motivo, setMotivo] = useState('');
  useEventoSocket('zarpe:solicitado', () => qc.invalidateQueries({ queryKey: ['zarpes'] }));
  useEventoSocket('abordaje', () => qc.invalidateQueries({ queryKey: ['zarpes'] }));

  async function autorizar(id: string) {
    setError(null);
    try {
      await post(`/authority/viajes/${id}/autorizar-zarpe`);
      avisar('Zarpe autorizado: el viaje pasa a «En navegación»', 'exito');
      setVer(null);
      qc.invalidateQueries({ queryKey: ['zarpes'] });
      alCambiar();
    } catch (e) {
      setError(mensajeError(e));
    }
  }
  const ordenados = [...(lista.data ?? [])].sort((a, b) => Number(!!b.manifiestoGeneradoAt) - Number(!!a.manifiestoGeneradoAt) || new Date(a.fechaHoraSalida).getTime() - new Date(b.fechaHoraSalida).getTime());
  return (
    <div>
      {error && <Aviso tono="peligro" className="mb-3">{error}</Aviso>}
      {lista.isLoading ? (
        <Cargando />
      ) : (
        <ul className="max-h-[70dvh] space-y-2 overflow-y-auto pr-1">
          {ordenados.map((v) => (
            <li key={v.idViaje} className={cx('tarjeta p-3', v.manifiestoGeneradoAt && v.estado === 'ABORDANDO' && 'ring-2 ring-ambar')}>
              <div className="flex items-center justify-between">
                <b>
                  {hora(v.fechaHoraSalida)} · {v.embarcacion.nombre}
                </b>
                <Insignia tono={ESTADO_VIAJE[v.estado]?.tono}>{ESTADO_VIAJE[v.estado]?.texto}</Insignia>
              </div>
              <div className="text-xs text-tenue">
                {v.ruta} · {v.empresa.razonSocial} · {v.abordados}/{v.capacidad} a bordo · IS {v.indiceSeguridad.score}%
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {v.estado === 'ABORDANDO' && v.manifiestoGeneradoAt ? (
                  <>
                    <Boton variante="suave" onClick={() => setVer(v.idViaje)}>
                      Revisar manifiesto
                    </Boton>
                    <Boton variante="exito" onClick={() => autorizar(v.idViaje)}>
                      Autorizar zarpe
                    </Boton>
                  </>
                ) : (
                  <span className="text-xs text-tenue">{v.estado === 'ABORDANDO' ? 'Abordaje en curso: esperando manifiesto' : 'Aún no inicia el abordaje'}</span>
                )}
                <Boton variante="fantasma" onClick={() => setCancelar(v)}>
                  Cancelar por clima / capitanía
                </Boton>
              </div>
            </li>
          ))}
          {!ordenados.length && <li className="text-sm text-tenue">Sin viajes por despachar hoy.</li>}
        </ul>
      )}
      <Modal abierto={!!ver} cerrar={() => setVer(null)} titulo="Manifiesto de zarpe" ancho="max-w-3xl">
        {man.data ? (
          <>
            <Manifiesto m={man.data} />
            <Boton variante="exito" grande className="mt-4 w-full" onClick={() => ver && autorizar(ver)}>
              Autorizar zarpe
            </Boton>
          </>
        ) : (
          <Cargando />
        )}
      </Modal>
      <Modal abierto={!!cancelar} cerrar={() => setCancelar(null)} titulo="Cancelar viaje">
        <p className="text-sm text-tenue">Los pasajeros reciben reembolso automático del 100 % y notificación por SMS.</p>
        <Entrada className="mt-3" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo: mar de leva, vendaval, orden de capitanía…" />
        <Boton
          variante="peligro"
          className="mt-3 w-full"
          disabled={motivo.length < 3}
          onClick={async () => {
            try {
              await post(`/authority/viajes/${cancelar.idViaje}/cancelar`, { motivo });
              avisar('Viaje cancelado y reembolsado', 'exito');
              setCancelar(null);
              setMotivo('');
              qc.invalidateQueries({ queryKey: ['zarpes'] });
            } catch (e) {
              setError(mensajeError(e));
              setCancelar(null);
            }
          }}
        >
          Confirmar cancelación
        </Boton>
      </Modal>
    </div>
  );
}

const TIPO_ALERTA: Record<string, string> = { SOS: 'SOS', EXCESO_VELOCIDAD: 'Exceso de velocidad', DESVIO_RUTA: 'Desvío de ruta', INACTIVIDAD: 'Inactividad prolongada', FRAUDE_QR: 'Fraude de tiquete', SOBRECUPO: 'Sobrecupo', CIERRE_PUERTO: 'Puerto cerrado' };

function Alertas({ alertas, alCambiar }: { alertas: any[]; alCambiar: () => void }) {
  return (
    <ul className="max-h-[70dvh] space-y-2 overflow-y-auto pr-1">
      {alertas.map((a) => (
        <li key={a.id} className={cx('tarjeta p-3', a.severidad === 'CRITICA' && 'ring-2 ring-peligro')}>
          <div className="flex items-center justify-between gap-2">
            <Insignia tono={a.severidad === 'CRITICA' || a.severidad === 'ALTA' ? 'peligro' : 'ambar'}>{TIPO_ALERTA[a.tipo] ?? a.tipo}</Insignia>
            <span className="text-xs text-tenue">{fechaHora(a.createdAt)}</span>
          </div>
          <p className="mt-1.5 text-sm">{a.mensaje}</p>
          <Boton
            variante="fantasma"
            className="mt-1"
            onClick={async () => {
              await patch(`/authority/alertas/${a.id}/atender`);
              alCambiar();
            }}
          >
            Marcar como atendida
          </Boton>
        </li>
      ))}
      {!alertas.length && <li className="text-sm text-tenue">Sin alertas abiertas. Las alertas por excepción (desvío, exceso de velocidad, inactividad, SOS, fraude QR) aparecen aquí automáticamente.</li>}
    </ul>
  );
}

function ClimaPuerto({ condiciones, alCambiar }: { condiciones: any; alCambiar: () => void }) {
  const [clima, setClima] = useState({ vientoNudos: '38', alturaOlaMts: '3.2', rafagasNudos: '45', descripcion: 'Boya oceanográfica de Bahía Málaga', vigenciaHoras: '6' });
  const [orden, setOrden] = useState({ motivo: '', alcance: 'MAR_ABIERTO' });
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function reportar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const r = await post('/authority/clima', { vientoNudos: Number(clima.vientoNudos), alturaOlaMts: Number(clima.alturaOlaMts), rafagasNudos: Number(clima.rafagasNudos), descripcion: clima.descripcion, vigenciaHoras: Number(clima.vigenciaHoras) });
      setMsg(`Reporte registrado. Índices recalculados; ${r.viajesAfectados} viajes con advertencia enviada a sus pasajeros.`);
      alCambiar();
    } catch (err) {
      setError(mensajeError(err));
    }
  }
  async function emitir(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await post('/authority/ordenes-puerto', orden);
      setOrden({ ...orden, motivo: '' });
      avisar('Orden de puerto cerrado emitida', 'ambar');
      alCambiar();
    } catch (err) {
      setError(mensajeError(err));
    }
  }
  const c = condiciones;
  return (
    <div className="space-y-3">
      <Tarjeta className="p-4">
        <div className="text-xs font-semibold uppercase text-tenue">Condiciones vigentes · {c.clima.fuente}</div>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center">
          <div>
            <div className="text-xl font-extrabold">{c.clima.vientoNudos} kn</div>
            <div className="text-[11px] text-tenue">viento</div>
          </div>
          <div>
            <div className="text-xl font-extrabold">{c.clima.alturaOlaMts} m</div>
            <div className="text-[11px] text-tenue">oleaje</div>
          </div>
          <div>
            <div className="text-xl font-extrabold">{c.marea.alturaMts} m</div>
            <div className="text-[11px] text-tenue">{c.marea.descripcion.split('·')[0]}</div>
          </div>
        </div>
        <div className="mt-3 h-24">
          <ResponsiveContainer>
            <BarChart data={c.curvaMarea.filter((_: any, i: number) => i % 2 === 0)}>
              <XAxis dataKey="t" tickFormatter={(t) => hora(t)} tick={{ fontSize: 9 }} interval={3} />
              <Tooltip labelFormatter={(t) => hora(t as string)} formatter={(x: number) => `${x} m`} />
              <Bar dataKey="alturaMts" fill="#0f766e" name="Marea" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Tarjeta>
      <Tarjeta className="p-4">
        <h3 className="font-semibold">Inyectar reporte meteorológico (CIOH / boya)</h3>
        <form onSubmit={reportar} className="mt-2 grid grid-cols-2 gap-2">
          <Campo etiqueta="Viento (kn)">
            <Entrada type="number" step={0.1} value={clima.vientoNudos} onChange={(e) => setClima({ ...clima, vientoNudos: e.target.value })} />
          </Campo>
          <Campo etiqueta="Ola (m)">
            <Entrada type="number" step={0.1} value={clima.alturaOlaMts} onChange={(e) => setClima({ ...clima, alturaOlaMts: e.target.value })} />
          </Campo>
          <Campo etiqueta="Ráfagas (kn)">
            <Entrada type="number" value={clima.rafagasNudos} onChange={(e) => setClima({ ...clima, rafagasNudos: e.target.value })} />
          </Campo>
          <Campo etiqueta="Vigencia (h)">
            <Entrada type="number" value={clima.vigenciaHoras} onChange={(e) => setClima({ ...clima, vigenciaHoras: e.target.value })} />
          </Campo>
          <Entrada className="col-span-2" value={clima.descripcion} onChange={(e) => setClima({ ...clima, descripcion: e.target.value })} aria-label="Descripción" />
          <Boton type="submit" variante="acento" className="col-span-2">
            Registrar reporte y recalcular índices
          </Boton>
        </form>
        {msg && <Aviso tono="marea" className="mt-2">{msg}</Aviso>}
      </Tarjeta>
      <Tarjeta className="p-4">
        <h3 className="font-semibold">Órdenes de puerto</h3>
        {c.ordenesActivas.map((o: any) => (
          <div key={o.id} className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-peligro-suave p-2 text-sm">
            <span>
              <Lock className="mr-1 inline size-4" /> {o.motivo} · {o.alcance === 'TODAS' ? 'todas' : 'mar abierto'}
            </span>
            <Boton
              variante="suave"
              onClick={async () => {
                await post(`/authority/ordenes-puerto/${o.id}/levantar`);
                alCambiar();
              }}
            >
              <LockOpen className="size-4" /> Levantar
            </Boton>
          </div>
        ))}
        <form onSubmit={emitir} className="mt-3 space-y-2">
          <Entrada value={orden.motivo} onChange={(e) => setOrden({ ...orden, motivo: e.target.value })} placeholder="Motivo: mar de leva con olas de 3 m en las bocanas" required minLength={5} aria-label="Motivo de la orden" />
          <div className="flex gap-2">
            <Selector value={orden.alcance} onChange={(e) => setOrden({ ...orden, alcance: e.target.value })} aria-label="Alcance">
              <option value="MAR_ABIERTO">Rutas por bocanas / mar abierto</option>
              <option value="TODAS">Todas las rutas</option>
            </Selector>
            <Boton type="submit" variante="peligro">
              Cerrar puerto
            </Boton>
          </div>
        </form>
        {error && <Aviso tono="peligro" className="mt-2">{error}</Aviso>}
      </Tarjeta>
    </div>
  );
}

function Trafico() {
  const [dias, setDias] = useState('7');
  const t = useQuery({ queryKey: ['trafico', dias], queryFn: () => get(`/authority/trafico?dias=${dias}`) });
  return (
    <Tarjeta className="p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Análisis de tráfico fluvial</h3>
        <Selector value={dias} onChange={(e) => setDias(e.target.value)} className="!w-auto !min-h-9 !py-1 text-sm" aria-label="Periodo">
          <option value="1">24 h</option>
          <option value="7">7 días</option>
          <option value="30">30 días</option>
        </Selector>
      </div>
      {!t.data ? (
        <Cargando />
      ) : (
        <>
          <div className="mt-3 h-64">
            <ResponsiveContainer>
              <BarChart data={t.data.porRuta.slice(0, 10)} layout="vertical" margin={{ left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                <XAxis type="number" tick={{ fontSize: 10 }} />
                <YAxis type="category" dataKey="codigo_ruta" tick={{ fontSize: 10 }} width={70} />
                <Tooltip />
                <Bar dataKey="pasajeros" name="Pasajeros" fill="#0f766e" />
                <Bar dataKey="viajes" name="Viajes" fill="#f59e0b" />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {t.data.alertasPorTipo.map((a: any) => (
              <Insignia key={a.tipo} tono="ambar">
                {TIPO_ALERTA[a.tipo] ?? a.tipo}: {a.total}
              </Insignia>
            ))}
          </div>
        </>
      )}
    </Tarjeta>
  );
}
