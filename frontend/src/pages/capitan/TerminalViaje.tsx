import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Capacitor } from '@capacitor/core';
import type { MqttClient } from 'mqtt';
import QrScanner from 'qr-scanner';
import { ArrowLeft, Camera, CameraOff, CheckCircle2, ImageUp, ClipboardList, CloudOff, Flag, Navigation, Radio, RefreshCw, ScanLine, Siren, Upload, XCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { avisar } from '../../components/Layout';
import { MapaNautico } from '../../components/MapaNautico';
import { Aviso, Boton, Cargando, Entrada, Insignia, Pestanas, Selector, Tarjeta, cx } from '../../components/ui';
import { get, mensajeError, post, sesion } from '../../lib/api';
import { ESTADO_VIAJE, fecha, hace, hora, TIPOS_EMERGENCIA } from '../../lib/formato';
import { conectarMqtt, publicar } from '../../lib/mqtt';
import { colaTelemetria, colaValidaciones, paquetesOffline, type MuestraLocal } from '../../lib/offline';
import { leerPayload, verificarOffline } from '../../lib/qr';
import { useEventoSocket, useSeguirViaje } from '../../lib/socket';
import { uuid } from '../../lib/uuid';

const GUARDACOSTAS_SMS = '146';
type Pestana = 'abordaje' | 'navegacion' | 'sos';

// En la app nativa se fuerza el decodificador JavaScript (Web Worker): la API BarcodeDetector del
// WebView de Android requiere Google Play Services y puede cerrar la aplicación.
if (Capacitor.isNativePlatform()) (QrScanner as unknown as { _disableBarcodeDetector: boolean })._disableBarcodeDetector = true;

function tono(ok: boolean) {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = ok ? 'sine' : 'square';
    o.frequency.value = ok ? 880 : 180;
    g.gain.value = 0.25;
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (ok ? 0.18 : 0.7));
  } catch {
    /* sin audio */
  }
}

// --- geometría mínima para el simulador de GPS ---
const R = 3440.065;
const rad = (g: number) => (g * Math.PI) / 180;
function distMn(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function rumbo(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
function puntoEnRuta(ruta: { lat: number; lng: number }[], millas: number) {
  let acum = 0;
  for (let i = 1; i < ruta.length; i++) {
    const d = distMn(ruta[i - 1], ruta[i]);
    if (acum + d >= millas) {
      const f = (millas - acum) / d;
      return { lat: ruta[i - 1].lat + (ruta[i].lat - ruta[i - 1].lat) * f, lng: ruta[i - 1].lng + (ruta[i].lng - ruta[i - 1].lng) * f, rumbo: rumbo(ruta[i - 1], ruta[i]), fin: false };
    }
    acum += d;
  }
  const u = ruta[ruta.length - 1];
  return { ...u, rumbo: 0, fin: true };
}

export default function TerminalViaje() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const [pestana, setPestana] = useState<Pestana>('abordaje');
  const [simplificado, setSimplificado] = useState(false);
  const viaje = useQuery({ queryKey: ['viaje', id], queryFn: () => get(`/viajes/${id}`), refetchInterval: 20_000 });
  const v = viaje.data;

  useSeguirViaje(id);
  useEventoSocket('viaje:estado', (e: any) => {
    if (e.idViaje !== id) return;
    qc.invalidateQueries({ queryKey: ['viaje', id] });
    if (e.estado === 'EN_NAVEGACION') {
      avisar('Zarpe autorizado por DIMAR: inicie la transmisión de telemetría', 'exito');
      setPestana('navegacion');
    }
  });

  // SOS silencioso: tres toques rápidos sobre el encabezado (equivale a la combinación física de botones)
  const toques = useRef<number[]>([]);
  const [silencioso, setSilencioso] = useState<string | null>(null);
  const sosSilencioso = useCallback(async () => {
    const pos = await posicionActual();
    try {
      await post('/sos', { idViaje: id, tipoAlerta: 'ASALTO', silencioso: true, ...(pos ?? {}) });
      setSilencioso('ok');
    } catch {
      setSilencioso('error');
    }
    setTimeout(() => setSilencioso(null), 4000);
  }, [id]);
  function toqueEncabezado() {
    const ahora = Date.now();
    toques.current = [...toques.current.filter((t) => ahora - t < 1200), ahora];
    if (toques.current.length >= 3) {
      toques.current = [];
      void sosSilencioso();
    }
  }

  if (viaje.isLoading) return <Cargando />;
  if (viaje.isError) return <Aviso tono="peligro">{mensajeError(viaje.error)}</Aviso>;
  const e = ESTADO_VIAJE[v.estado];

  return (
    <div className={cx(simplificado && 'text-lg')}>
      <Link to="/capitan" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-tenue">
        <ArrowLeft className="size-4" /> Mis viajes
      </Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3" onClick={toqueEncabezado}>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Insignia tono={e?.tono}>{e?.texto}</Insignia>
            <span className="text-sm text-tenue">
              {fecha(v.fechaHoraSalida)} · {hora(v.fechaHoraSalida)}
            </span>
            {silencioso && <span className="text-[10px] text-tenue">{silencioso === 'ok' ? '·' : '··'}</span>}
          </div>
          <h1 className="mt-1 text-3xl font-semibold">
            {v.origen.comunidad} → {v.destino.comunidad}
          </h1>
          <p className="text-sm text-tenue">
            {v.embarcacion.nombre} · {v.embarcacion.matricula} · capacidad {v.capacidad}
          </p>
        </div>
        <label className="flex items-center gap-2 rounded-xl bg-tarjeta px-3 py-2 text-sm font-semibold ring-1 ring-borde" onClick={(ev) => ev.stopPropagation()}>
          <input type="checkbox" checked={simplificado} onChange={(ev) => setSimplificado(ev.target.checked)} className="size-4" /> Modo capitán simplificado
        </label>
      </div>
      <Pestanas
        valor={pestana}
        cambiar={setPestana}
        className="mb-5"
        opciones={[
          { id: 'abordaje', texto: 'Abordaje', icono: <ScanLine className="size-4" /> },
          { id: 'navegacion', texto: 'Navegación GPS', icono: <Navigation className="size-4" /> },
          { id: 'sos', texto: 'SOS', icono: <Siren className="size-4" /> },
        ]}
      />
      <div hidden={pestana !== 'abordaje'}>
        <Abordaje v={v} simplificado={simplificado} />
      </div>
      <div hidden={pestana !== 'navegacion'}>
        <NavegacionGps v={v} />
      </div>
      <div hidden={pestana !== 'sos'}>
        <PanelSos v={v} />
      </div>
    </div>
  );
}

async function posicionActual(): Promise<{ lat: number; lng: number; velocidadNudos?: number; rumboGrados?: number } | null> {
  const ultima = sessionStorage.getItem('rs.ultimaPos');
  if (ultima) return JSON.parse(ultima);
  return new Promise((ok) => {
    if (!navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition(
      (p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, velocidadNudos: p.coords.speed ? p.coords.speed * 1.94384 : undefined, rumboGrados: p.coords.heading ?? undefined }),
      () => ok(null),
      { enableHighAccuracy: true, timeout: 4000 },
    );
  });
}

// =====================================================================================
// Abordaje (CU-07 / CU-05b)
// =====================================================================================
function Abordaje({ v, simplificado }: { v: any; simplificado: boolean }) {
  const qc = useQueryClient();
  const video = useRef<HTMLVideoElement>(null);
  const archivo = useRef<HTMLInputElement>(null);
  const [leyendoFoto, setLeyendoFoto] = useState(false);
  const escaner = useRef<QrScanner | null>(null);
  const ultimo = useRef<{ token: string; t: number } | null>(null);
  const [camara, setCamara] = useState(false);
  const [manual, setManual] = useState('');
  const [resultado, setResultado] = useState<any>(null);
  const [paquete, setPaquete] = useState<any>(null);
  const [pendientes, setPendientes] = useState(0);
  const [chalecos, setChalecos] = useState('');
  const [cargando, setCargando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargarPaquete = useCallback(async () => {
    try {
      const p = await get(`/abordaje/viajes/${v.idViaje}/paquete-offline`);
      await paquetesOffline.guardar(v.idViaje, p);
      setPaquete(p);
    } catch {
      const local = await paquetesOffline.obtener(v.idViaje);
      if (local) setPaquete(local);
    }
    setPendientes((await colaValidaciones.pendientes(v.idViaje)).length);
  }, [v.idViaje]);
  useEffect(() => {
    void cargarPaquete();
  }, [cargarPaquete, v.estado]);
  useEventoSocket('abordaje', (d: any) => d.idViaje === v.idViaje && setPaquete((p: any) => (p ? { ...p, abordados: d.abordados } : p)));

  const validar = useCallback(
    async (token: string) => {
      token = token.trim();
      if (!token) return;
      if (ultimo.current && ultimo.current.token === token && Date.now() - ultimo.current.t < 3000) return;
      ultimo.current = { token, t: Date.now() };
      let r: any;
      if (navigator.onLine) {
        try {
          r = await post('/abordaje/validar', { token, viajeId: v.idViaje });
          if (r.resultado === 'VALIDO') {
            setPaquete((p: any) => p && { ...p, abordados: r.abordados, tiquetes: p.tiquetes.map((t: any) => (t.idTiquete === r.pasajero.idTiquete ? { ...t, estado: 'ABORDADO', abordadoAt: new Date().toISOString() } : t)) });
          }
        } catch (e) {
          r = { resultado: 'ERROR', mensaje: mensajeError(e) };
        }
      } else {
        // Validación sin conexión: firma HMAC con la clave derivada del viaje + bloqueo local de doble check-in
        const p = paquete ?? (await paquetesOffline.obtener(v.idViaje));
        if (!p) r = { resultado: 'ERROR', mensaje: 'No hay paquete offline descargado para este viaje' };
        else {
          const ver = await verificarOffline(token, p.claves);
          const pay = leerPayload(token);
          const t = p.tiquetes.find((x: any) => x.idTiquete === pay?.tid);
          if (!ver.valido) r = { resultado: 'FIRMA_INVALIDA', mensaje: ver.motivo };
          else if (pay?.vid !== v.idViaje) r = { resultado: 'OTRO_VIAJE', mensaje: 'El tiquete corresponde a otro viaje' };
          else if (!t) r = { resultado: 'NO_ENCONTRADO', mensaje: 'Tiquete no está en el manifiesto descargado' };
          else if (t.estado === 'ABORDADO') r = { resultado: 'YA_UTILIZADO', mensaje: `Tiquete ya utilizado a las ${hora(t.abordadoAt)}` };
          else if (p.abordados >= p.capacidad) r = { resultado: 'SOBRECUPO', mensaje: 'Capacidad máxima alcanzada' };
          else {
            const nuevo = { ...p, abordados: p.abordados + 1, tiquetes: p.tiquetes.map((x: any) => (x.idTiquete === t.idTiquete ? { ...x, estado: 'ABORDADO', abordadoAt: new Date().toISOString() } : x)) };
            await paquetesOffline.guardar(v.idViaje, nuevo);
            await colaValidaciones.agregar(v.idViaje, token);
            setPaquete(nuevo);
            setPendientes((n) => n + 1);
            r = { resultado: 'VALIDO', mensaje: `Abordaje autorizado sin conexión — asiento ${t.asiento} (se sincronizará)`, pasajero: { nombre: t.nombre, asiento: t.asiento }, abordados: nuevo.abordados, capacidad: nuevo.capacidad };
          }
        }
      }
      tono(r.resultado === 'VALIDO');
      if ('vibrate' in navigator) navigator.vibrate(r.resultado === 'VALIDO' ? 80 : [200, 100, 200]);
      setResultado(r);
    },
    [paquete, v.idViaje],
  );

  async function iniciarCamara() {
    setError(null);
    if (!video.current) return;
    try {
      escaner.current = new QrScanner(video.current, (res) => void validar(res.data), { preferredCamera: 'environment', highlightScanRegion: true, highlightCodeOutline: true, returnDetailedScanResult: true });
      await escaner.current.start();
      setCamara(true);
    } catch {
      setError('No fue posible abrir la cámara. Conceda el permiso o pegue el código manualmente.');
    }
  }
  function detenerCamara() {
    escaner.current?.stop();
    escaner.current?.destroy();
    escaner.current = null;
    setCamara(false);
  }
  useEffect(() => () => detenerCamara(), []);

  async function escanearFoto(f: File) {
    setError(null);
    setLeyendoFoto(true);
    try {
      const r = await QrScanner.scanImage(f, { returnDetailedScanResult: true });
      ultimo.current = null;
      await validar(r.data);
    } catch {
      tono(false);
      setResultado({ resultado: 'SIN_QR', mensaje: 'No se detectó un código QR en la foto. Acérquese al código y vuelva a intentarlo.' });
    } finally {
      setLeyendoFoto(false);
    }
  }

  async function sincronizar() {
    setCargando('sync');
    try {
      const lista = await colaValidaciones.pendientes(v.idViaje);
      if (lista.length) {
        const r = await post('/abordaje/sincronizar', { viajeId: v.idViaje, validaciones: lista.map((x) => ({ token: x.token, escaneadoAt: x.escaneadoAt })) });
        await colaValidaciones.purgar(lista.map((x) => x.clave));
        avisar(`${r.procesadas} validaciones sincronizadas`, 'exito');
      }
      await cargarPaquete();
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(null);
    }
  }
  useEffect(() => {
    const on = () => void sincronizar();
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  });

  async function accion(estado: string) {
    setCargando(estado);
    setError(null);
    try {
      await post(`/viajes/${v.idViaje}/estado`, { estado });
      qc.invalidateQueries({ queryKey: ['viaje', v.idViaje] });
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(null);
    }
  }

  async function manifiesto() {
    setCargando('manifiesto');
    setError(null);
    try {
      await post(`/viajes/${v.idViaje}/manifiesto`, { chalecosVerificados: Number(chalecos) });
      avisar('Manifiesto de zarpe generado. Esperando autorización de DIMAR.', 'exito');
      qc.invalidateQueries({ queryKey: ['viaje', v.idViaje] });
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(null);
    }
  }

  const abordados = paquete?.abordados ?? v.abordados;
  const ok = resultado?.resultado === 'VALIDO';

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
      <div className="space-y-4">
        {['PROGRAMADO', 'RETRASADO'].includes(v.estado) && (
          <Tarjeta className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-bold">El abordaje aún no ha iniciado</div>
              <div className="text-sm text-tenue">Al iniciar, los pasajeros reciben el aviso para presentar su QR.</div>
            </div>
            <Boton grande onClick={() => accion('ABORDANDO')} cargando={cargando === 'ABORDANDO'}>
              <ScanLine className="size-5" /> Iniciar abordaje
            </Boton>
          </Tarjeta>
        )}
        <Tarjeta>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-tenue">A bordo</div>
              <div className="text-5xl font-extrabold tabular-nums">
                {abordados} <span className="text-2xl text-tenue">de {v.capacidad}</span>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {!camara ? (
                <Boton grande onClick={iniciarCamara} disabled={v.estado !== 'ABORDANDO'}>
                  <Camera className="size-5" /> Escanear QR
                </Boton>
              ) : (
                <Boton grande variante="suave" onClick={detenerCamara}>
                  <CameraOff className="size-5" /> Detener
                </Boton>
              )}
              <Boton grande variante="suave" onClick={() => archivo.current?.click()} disabled={v.estado !== 'ABORDANDO' || leyendoFoto} cargando={leyendoFoto}>
                <ImageUp className="size-5" /> Foto del QR
              </Boton>
            </div>
          </div>
          {/* Respaldo robusto: la cámara nativa toma la foto y el QR se decodifica de la imagen */}
          <input
            ref={archivo}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            aria-label="Foto del código QR"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void escanearFoto(f);
              e.target.value = '';
            }}
          />
          <div className="mt-3 h-3 overflow-hidden rounded-full bg-tinta/10">
            <div className="h-full rounded-full bg-marea transition-all" style={{ width: `${(abordados / v.capacidad) * 100}%` }} />
          </div>
          <video ref={video} className={cx('mt-4 aspect-square w-full max-w-md rounded-2xl bg-black object-cover', !camara && 'hidden')} muted playsInline />
          {resultado && (
            <div role="status" className={cx('mt-4 flex items-center gap-4 rounded-2xl p-5', ok ? 'bg-exito text-white' : 'bg-peligro text-white')}>
              {ok ? <CheckCircle2 className="size-12 shrink-0" /> : <XCircle className="size-12 shrink-0" />}
              <div>
                <div className={cx('font-extrabold', simplificado ? 'text-3xl' : 'text-2xl')}>{ok ? 'ABORDAJE AUTORIZADO' : 'ACCESO RECHAZADO'}</div>
                <div className="font-semibold">{resultado.mensaje}</div>
                {resultado.pasajero && (
                  <div className="text-sm opacity-90">
                    {resultado.pasajero.nombre} · asiento {resultado.pasajero.asiento}
                  </div>
                )}
              </div>
            </div>
          )}
          {!simplificado && (
            <form
              className="mt-4 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                ultimo.current = null;
                void validar(manual);
                setManual('');
              }}
            >
              <Entrada value={manual} onChange={(e) => setManual(e.target.value)} placeholder="o pegue el código del tiquete (RS1.…)" aria-label="Código del tiquete" disabled={v.estado !== 'ABORDANDO'} />
              <Boton type="submit" variante="suave" disabled={!manual || v.estado !== 'ABORDANDO'}>
                Validar
              </Boton>
            </form>
          )}
          {!navigator.onLine && <p className="mt-3 flex items-center gap-1.5 text-sm text-ambar"><CloudOff className="size-4" /> Sin conexión: validando con la firma HMAC descargada; {pendientes} validaciones por sincronizar.</p>}
          {pendientes > 0 && navigator.onLine && (
            <Boton className="mt-3" variante="acento" onClick={sincronizar} cargando={cargando === 'sync'}>
              <RefreshCw className="size-4" /> Sincronizar {pendientes} validaciones
            </Boton>
          )}
          {error && <Aviso tono="peligro" className="mt-3">{error}</Aviso>}
        </Tarjeta>

        {v.estado === 'ABORDANDO' && (
          <Tarjeta>
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <ClipboardList className="size-5 text-marea" /> Manifiesto de zarpe
            </h2>
            {v.manifiestoGeneradoAt ? (
              <Aviso tono="marea" className="mt-3" titulo="Manifiesto generado">
                Esperando que el inspector de DIMAR / Capitanía autorice el zarpe. El estado cambiará automáticamente a «En navegación».
              </Aviso>
            ) : (
              <>
                <p className="mt-1 text-sm text-tenue">Verifique que el número de chalecos salvavidas colocados coincida con las personas a bordo ({abordados}).</p>
                <div className="mt-3 flex gap-2">
                  <Entrada type="number" min={0} value={chalecos} onChange={(e) => setChalecos(e.target.value)} placeholder="Chalecos colocados" aria-label="Chalecos colocados" />
                  <Boton onClick={manifiesto} cargando={cargando === 'manifiesto'} disabled={chalecos === '' || abordados < 1}>
                    Generar manifiesto
                  </Boton>
                </div>
              </>
            )}
          </Tarjeta>
        )}
      </div>
      <Tarjeta className="max-h-[640px] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Pasajeros con reserva</h2>
          <button onClick={() => void cargarPaquete()} className="rounded-lg p-1.5 text-tenue hover:bg-tinta/5" aria-label="Actualizar">
            <RefreshCw className="size-4" />
          </button>
        </div>
        {!paquete ? (
          <Cargando />
        ) : (
          <ul className="mt-3 divide-y divide-borde text-sm">
            {paquete.tiquetes.map((t: any) => (
              <li key={t.idTiquete} className="flex items-center justify-between py-2">
                <span>
                  <b className="mr-2 inline-block w-8">{t.asiento}</b>
                  {t.nombre}
                </span>
                {t.estado === 'ABORDADO' ? <Insignia tono="exito">a bordo</Insignia> : <Insignia tono="neutro">pendiente</Insignia>}
              </li>
            ))}
            {!paquete.tiquetes.length && <li className="py-6 text-center text-tenue">Sin tiquetes vendidos</li>}
          </ul>
        )}
        {paquete && <p className="mt-3 text-[11px] text-tenue">Paquete offline descargado {hace(paquete.generado)} — permite validar QR sin señal.</p>}
      </Tarjeta>
    </div>
  );
}

// =====================================================================================
// Navegación: telemetría GPS con Store-and-Forward (CU-05)
// =====================================================================================
function NavegacionGps({ v }: { v: any }) {
  const qc = useQueryClient();
  const [activo, setActivo] = useState(false);
  const [fuente, setFuente] = useState<'gps' | 'simulador'>('simulador');
  const [velocidadSim, setVelocidadSim] = useState(18);
  const [sinCobertura, setSinCobertura] = useState(false);
  const [pendientes, setPendientes] = useState(0);
  const [mqttOk, setMqttOk] = useState(false);
  const [ultimo, setUltimo] = useState<any>(null);
  const [registro, setRegistro] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const mqtt = useRef<MqttClient | null>(null);
  const gps = useRef<{ lat: number; lng: number; vel: number; rumbo: number; precision: number } | null>(null);
  const simMillas = useRef(0);
  const enviando = useRef(false);
  const navegando = ['EN_NAVEGACION', 'EN_EMERGENCIA'].includes(v.estado);
  const log = (t: string) => setRegistro((r) => [`${hora(new Date())} ${t}`, ...r].slice(0, 12));

  const refrescar = useCallback(async () => setPendientes(await colaTelemetria.contar(v.idViaje)), [v.idViaje]);
  useEffect(() => {
    void refrescar();
  }, [refrescar]);

  // MQTT (tópico fleet/{matricula}/telemetry)
  useEffect(() => {
    if (!activo) return;
    const token = sesion.token();
    if (!token) return;
    const c = conectarMqtt(token);
    c.on('connect', () => setMqttOk(true));
    c.on('close', () => setMqttOk(false));
    c.on('error', () => setMqttOk(false));
    mqtt.current = c;
    return () => {
      c.end(true);
      mqtt.current = null;
      setMqttOk(false);
    };
  }, [activo]);

  // Fuente GPS real
  useEffect(() => {
    if (!activo || fuente !== 'gps' || !navigator.geolocation) return;
    const w = navigator.geolocation.watchPosition(
      (p) => (gps.current = { lat: p.coords.latitude, lng: p.coords.longitude, vel: (p.coords.speed ?? 0) * 1.94384, rumbo: p.coords.heading ?? 0, precision: p.coords.accuracy }),
      () => setError('No se obtiene señal GPS: revise los permisos de ubicación en primer y segundo plano.'),
      { enableHighAccuracy: true, maximumAge: 2000 },
    );
    return () => navigator.geolocation.clearWatch(w);
  }, [activo, fuente]);

  // Inicializa el simulador en la última posición conocida
  useEffect(() => {
    if (fuente !== 'simulador' || !v.trazado) return;
    get(`/telemetria/viajes/${v.idViaje}/seguimiento`)
      .then((s) => {
        if (s.analitica) {
          let total = 0;
          for (let i = 1; i < v.trazado.length; i++) total += distMn(v.trazado[i - 1], v.trazado[i]);
          simMillas.current = (total * s.analitica.progreso) / 100;
        }
      })
      .catch(() => undefined);
  }, [fuente, v.idViaje, v.trazado]);

  const vaciarCola = useCallback(async () => {
    if (enviando.current || sinCobertura || !navigator.onLine) return;
    const lista = await colaTelemetria.pendientes(v.idViaje);
    if (!lista.length) return;
    enviando.current = true;
    try {
      for (let i = 0; i < lista.length; i += 1000) {
        const lote = lista.slice(i, i + 1000);
        const r = await post('/telemetria/lote', { idViaje: v.idViaje, muestras: lote.map(({ estado, idViaje, ...m }) => (void estado, void idViaje, m)) });
        await colaTelemetria.purgar(r.ack);
        log(`Lote enviado: ${r.recibidas} muestras (ACK ${r.ack.length}, nuevas ${r.insertadas})`);
      }
    } catch (e) {
      log(`Reenvío pendiente: ${mensajeError(e)}`);
    } finally {
      enviando.current = false;
      await refrescar();
    }
  }, [sinCobertura, v.idViaje, refrescar]);

  // Ciclo de muestreo cada 5 s (persistencia local cada 10 s en el peor caso)
  useEffect(() => {
    if (!activo || !navegando) return;
    const tick = async () => {
      let p = gps.current;
      if (fuente === 'simulador') {
        simMillas.current += (velocidadSim * 5) / 3600;
        const q = puntoEnRuta(v.trazado, simMillas.current);
        p = { lat: q.lat, lng: q.lng, vel: q.fin ? 0 : velocidadSim + (Math.random() - 0.5), rumbo: q.rumbo, precision: 6 };
      }
      if (!p) return;
      let bateria: number | undefined;
      try {
        bateria = Math.round(((await (navigator as any).getBattery?.())?.level ?? 0.8) * 100);
      } catch {
        bateria = undefined;
      }
      const m: MuestraLocal = { muestraId: uuid(), idViaje: v.idViaje, lat: p.lat, lng: p.lng, velocidadNudos: Math.max(0, Math.round(p.vel * 10) / 10), rumboGrados: Math.round(p.rumbo), precisionMts: Math.round(p.precision), nivelBateria: bateria, timestamp: new Date().toISOString(), estado: 'PENDIENTE' };
      sessionStorage.setItem('rs.ultimaPos', JSON.stringify({ lat: m.lat, lng: m.lng, velocidadNudos: m.velocidadNudos, rumboGrados: m.rumboGrados }));
      setUltimo(m);
      const { estado, idViaje, ...muestra } = m;
      void estado;
      if (sinCobertura || !navigator.onLine) {
        await colaTelemetria.agregar(m); // Store: tabla local offline_telemetry_queue
        await refrescar();
        return;
      }
      try {
        if (mqtt.current?.connected) await publicar(mqtt.current, `fleet/${v.embarcacion.matricula}/telemetry`, { idViaje, muestras: [muestra] });
        else await post('/telemetria', { idViaje, muestra });
      } catch {
        await colaTelemetria.agregar(m);
        await refrescar();
      }
      void vaciarCola(); // Forward: al recuperar cobertura se envía el lote acumulado
    };
    void tick();
    const t = setInterval(tick, 5000);
    return () => clearInterval(t);
  }, [activo, navegando, fuente, velocidadSim, sinCobertura, v.idViaje, v.trazado, v.embarcacion.matricula, refrescar, vaciarCola]);

  useEffect(() => {
    if (!sinCobertura) void vaciarCola();
  }, [sinCobertura, vaciarCola]);

  async function arribar() {
    try {
      await post(`/viajes/${v.idViaje}/estado`, { estado: 'ARRIBADO' });
      setActivo(false);
      await vaciarCola();
      qc.invalidateQueries({ queryKey: ['viaje', v.idViaje] });
      avisar('Arribo registrado. ¡Buen trabajo, capitán!', 'exito');
    } catch (e) {
      setError(mensajeError(e));
    }
  }

  if (!navegando)
    return (
      <Tarjeta>
        <Aviso tono="marea" titulo={v.estado === 'ARRIBADO' || v.estado === 'FINALIZADO' ? 'Viaje finalizado' : 'Esperando autorización de zarpe'}>
          {v.estado === 'ARRIBADO' || v.estado === 'FINALIZADO' ? `Arribo registrado ${hora(v.horaArriboReal)}.` : 'La transmisión de telemetría se habilita cuando DIMAR autoriza el zarpe (estado «En navegación»).'}
        </Aviso>
        {pendientes > 0 && (
          <Boton className="mt-3" onClick={vaciarCola}>
            <Upload className="size-4" /> Enviar {pendientes} muestras pendientes
          </Boton>
        )}
      </Tarjeta>
    );

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
      <Tarjeta className="p-2">
        <MapaNautico className="h-[480px]" rutas={[{ id: 'r', puntos: v.trazado, punteada: true }]} ajustarA={v.trazado} lanchas={ultimo ? [{ id: 'yo', lat: ultimo.lat, lng: ultimo.lng, rumbo: ultimo.rumboGrados, color: '#f59e0b', etiqueta: `${ultimo.velocidadNudos} kn` }] : []} seguir={ultimo ? [ultimo.lat, ultimo.lng] : null} />
      </Tarjeta>
      <div className="space-y-4">
        <Tarjeta>
          <Boton grande variante={activo ? 'peligro' : 'exito'} className="w-full" onClick={() => setActivo((a) => !a)}>
            <Radio className="size-5" /> {activo ? 'Detener transmisión' : 'Iniciar transmisión GPS'}
          </Boton>
          <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-xl bg-tinta/5 p-3">
              <div className="text-[11px] uppercase text-tenue">Velocidad</div>
              <div className="text-2xl font-extrabold">{ultimo ? `${ultimo.velocidadNudos} kn` : '—'}</div>
            </div>
            <div className="rounded-xl bg-tinta/5 p-3">
              <div className="text-[11px] uppercase text-tenue">Rumbo</div>
              <div className="text-2xl font-extrabold">{ultimo ? `${ultimo.rumboGrados}°` : '—'}</div>
            </div>
            <div className={cx('rounded-xl p-3', pendientes ? 'bg-ambar-suave' : 'bg-tinta/5')}>
              <div className="text-[11px] uppercase text-tenue">Cola local</div>
              <div className="text-2xl font-extrabold">{pendientes}</div>
            </div>
            <div className="rounded-xl bg-tinta/5 p-3">
              <div className="text-[11px] uppercase text-tenue">Canal</div>
              <div className="text-sm font-bold">{sinCobertura || !navigator.onLine ? 'Sin cobertura' : mqttOk ? 'MQTT QoS 1' : 'HTTP'}</div>
            </div>
          </div>
        </Tarjeta>
        <Tarjeta className="space-y-3 text-sm">
          <label className="block">
            <span className="text-[11px] font-semibold uppercase text-tenue">Fuente de posición</span>
            <Selector value={fuente} onChange={(e) => setFuente(e.target.value as 'gps' | 'simulador')}>
              <option value="simulador">Simulador de GPS sobre la ruta (demostración)</option>
              <option value="gps">GPS del dispositivo</option>
            </Selector>
          </label>
          {fuente === 'simulador' && (
            <label className="block">
              <span className="text-[11px] font-semibold uppercase text-tenue">Velocidad simulada: {velocidadSim} nudos</span>
              <input type="range" min={4} max={30} value={velocidadSim} onChange={(e) => setVelocidadSim(Number(e.target.value))} className="w-full" />
            </label>
          )}
          <label className="flex items-center gap-2 rounded-xl bg-ambar-suave p-3 font-semibold">
            <input type="checkbox" checked={sinCobertura} onChange={(e) => setSinCobertura(e.target.checked)} className="size-4" />
            <CloudOff className="size-4" /> Simular zona sin cobertura (modo avión)
          </label>
          {pendientes > 0 && !sinCobertura && (
            <Boton variante="acento" className="w-full" onClick={vaciarCola}>
              <Upload className="size-4" /> Enviar lote de {pendientes} muestras
            </Boton>
          )}
          <Boton variante="suave" className="w-full" onClick={arribar}>
            <Flag className="size-4" /> Registrar arribo a {v.destino.comunidad}
          </Boton>
          {error && <Aviso tono="peligro">{error}</Aviso>}
        </Tarjeta>
        {!!registro.length && (
          <Tarjeta className="text-xs">
            <div className="mb-1 font-semibold text-tenue">Registro de sincronización</div>
            {registro.map((r, i) => (
              <div key={i} className="font-mono">
                {r}
              </div>
            ))}
          </Tarjeta>
        )}
      </div>
    </div>
  );
}

// =====================================================================================
// SOS (CU-06)
// =====================================================================================
function PanelSos({ v }: { v: any }) {
  const [tipo, setTipo] = useState('AVERIA_MOTOR');
  const [progreso, setProgreso] = useState(0);
  const [cuenta, setCuenta] = useState<number | null>(null);
  const [estado, setEstado] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const presion = useRef<number | null>(null);
  const intervalo = useRef<ReturnType<typeof setInterval> | null>(null);

  useEventoSocket('sos:estado', (e: any) => setEstado((s: any) => ({ ...(s ?? {}), mensaje: e.mensaje, estadoAtencion: e.estado })));

  const enviar = useCallback(async () => {
    setCuenta(null);
    setError(null);
    const pos = await posicionActual();
    const cuerpo = { idViaje: v.idViaje, tipoAlerta: tipo, ...(pos ?? {}) };
    try {
      if (!navigator.onLine) throw new Error('sin red');
      const r = await post('/sos', cuerpo);
      setEstado({ ...r.incidente, mensaje: 'Alerta recibida por la consola DIMAR / Guardacostas. Mantenga la calma.' });
      tono(false);
    } catch (e) {
      // Respaldo: SMS codificado a Guardacostas con la posición
      const texto = `SOS ${tipo} ${v.embarcacion.matricula} ${v.embarcacion.nombre} POB ${v.abordados + 1} POS ${pos?.lat?.toFixed(5) ?? '?'},${pos?.lng?.toFixed(5) ?? '?'}`;
      setError(`No hay datos móviles (${mensajeError(e)}). Envíe el SMS de emergencia preparado.`);
      window.location.href = `sms:${GUARDACOSTAS_SMS}?body=${encodeURIComponent(texto)}`;
    }
  }, [tipo, v]);

  // Paso 2: confirmación o disparo automático a los 5 s
  useEffect(() => {
    if (cuenta === null) return;
    if (cuenta === 0) {
      void enviar();
      return;
    }
    const t = setTimeout(() => setCuenta((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cuenta, enviar]);

  // Paso 1: pulsación sostenida de 3 segundos
  function iniciar() {
    presion.current = Date.now();
    intervalo.current = setInterval(() => {
      const p = Math.min(100, ((Date.now() - (presion.current ?? Date.now())) / 3000) * 100);
      setProgreso(p);
      if (p >= 100) {
        soltar();
        setCuenta(5);
        tono(false);
      }
    }, 50);
  }
  function soltar() {
    if (intervalo.current) clearInterval(intervalo.current);
    intervalo.current = null;
    presion.current = null;
    setProgreso(0);
  }

  if (estado)
    return (
      <Tarjeta className="mx-auto max-w-xl text-center">
        <Siren className="mx-auto size-14 text-peligro" />
        <h2 className="mt-3 text-2xl font-semibold">SOS enviado</h2>
        <p className="mt-2 text-tenue">{estado.mensaje}</p>
        <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-tinta/5 p-3">
            <div className="text-[11px] uppercase text-tenue">Estado</div>
            <div className="font-bold">{(estado.estadoAtencion ?? 'DISPARADA').replaceAll('_', ' ')}</div>
          </div>
          <div className="rounded-xl bg-tinta/5 p-3">
            <div className="text-[11px] uppercase text-tenue">Lanchas avisadas (5 mn)</div>
            <div className="font-bold">{estado.lanchasNotificadas ?? '—'}</div>
          </div>
        </div>
        {estado.enlaceMapa && (
          <a href={estado.enlaceMapa} target="_blank" rel="noreferrer" className="mt-4 inline-block text-sm font-semibold text-marea underline">
            Posición enviada
          </a>
        )}
      </Tarjeta>
    );

  return (
    <div className="mx-auto max-w-xl text-center">
      <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {Object.entries(TIPOS_EMERGENCIA).map(([k, t]) => (
          <button key={k} onClick={() => setTipo(k)} aria-pressed={tipo === k} className={cx('rounded-xl px-3 py-3 text-sm font-bold ring-1', tipo === k ? 'bg-peligro text-white ring-peligro' : 'bg-tarjeta ring-borde')}>
            {t}
          </button>
        ))}
      </div>
      {cuenta !== null ? (
        <Tarjeta className="ring-2 ring-peligro">
          <div className="text-6xl font-extrabold text-peligro tabular-nums">{cuenta}</div>
          <p className="mt-1 font-semibold">La alerta se enviará automáticamente</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Boton grande variante="peligro" onClick={() => void enviar()}>
              Confirmar ahora
            </Boton>
            <Boton grande variante="suave" onClick={() => setCuenta(null)}>
              Cancelar
            </Boton>
          </div>
        </Tarjeta>
      ) : (
        <>
          <button
            onPointerDown={iniciar}
            onPointerUp={soltar}
            onPointerLeave={soltar}
            onContextMenu={(e) => e.preventDefault()}
            className="pulso-sos relative mx-auto grid size-64 touch-none select-none place-items-center rounded-full bg-peligro text-white shadow-2xl"
            aria-label="Mantener presionado 3 segundos para enviar SOS de emergencia"
          >
            <svg className="absolute inset-0 -rotate-90" viewBox="0 0 100 100" aria-hidden>
              <circle cx="50" cy="50" r="47" fill="none" stroke="white" strokeOpacity="0.95" strokeWidth="4" strokeDasharray={`${(progreso / 100) * 295} 295`} />
            </svg>
            <span>
              <Siren className="mx-auto size-14" />
              <span className="mt-2 block text-2xl font-extrabold">SOS DE EMERGENCIA</span>
              <span className="block text-sm opacity-90">Mantener presionado 3 s</span>
            </span>
          </button>
          <p className="mt-5 text-sm text-tenue">
            Se envía la posición GPS, rumbo, velocidad, matrícula, su nombre y el censo de {v.abordados} pasajeros a la consola DIMAR, por SMS a Guardacostas y a las lanchas a menos de 5 millas. Sin datos móviles se prepara un SMS de emergencia.
          </p>
          <p className="mt-2 text-xs text-tenue">SOS silencioso: toque tres veces seguidas el encabezado del viaje. No emite sonidos ni muestra alertas en pantalla.</p>
        </>
      )}
      {error && <Aviso tono="peligro" className="mt-4">{error}</Aviso>}
    </div>
  );
}
