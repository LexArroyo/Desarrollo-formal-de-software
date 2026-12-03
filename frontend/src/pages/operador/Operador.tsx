import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, CalendarPlus, ClipboardList, Coins, LayoutDashboard, Map as MapaIcono, Plus, Radar, Route, Ship, Store, Users } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChipIndice } from '../../components/Indice';
import { avisar } from '../../components/Layout';
import { MapaAsientos } from '../../components/MapaAsientos';
import { MapaNautico } from '../../components/MapaNautico';
import { QrTiquete } from '../../components/QrTiquete';
import { Aviso, Boton, Campo, Cargando, Dato, Encabezado, Entrada, Insignia, Modal, Pestanas, Selector, Tabla, Tarjeta, Texto, cx } from '../../components/ui';
import { get, mensajeError, patch, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { cop, duracion, ESTADO_VIAJE, fecha, fechaISO, hora, METODOS_PAGO, ZONAS } from '../../lib/formato';
import { useEventoSocket } from '../../lib/socket';

type Pestana = 'resumen' | 'viajes' | 'programar' | 'flota' | 'capitanes' | 'rutas' | 'taquilla' | 'liquidacion' | 'radar';

export default function Operador() {
  const { usuario } = useAuth();
  const [p, setP] = useState<Pestana>('resumen');
  const empresa = useQuery({ queryKey: ['mi-empresa'], queryFn: () => get('/empresas/mia') });
  const aprobada = empresa.data?.estado === 'APROBADA';
  return (
    <div>
      <Encabezado antetitulo="Portal de la cooperativa" titulo={empresa.data?.razonSocial ?? 'Mi empresa'}>
        NIT {empresa.data?.nit} · Habilitación {empresa.data?.habilitacionMintransporte ?? '—'} · Despachador: {usuario?.nombreCompleto}
      </Encabezado>
      {empresa.data && !aprobada && (
        <Aviso tono={empresa.data.estado === 'SUSPENDIDA' ? 'peligro' : 'ambar'} className="mb-5" titulo={empresa.data.estado === 'SUSPENDIDA' ? 'Empresa suspendida' : 'Empresa pendiente de aprobación'}>
          Mientras tanto puede registrar su flota y capitanes; la programación de viajes y la venta se habilitan cuando el administrador apruebe la empresa (RF47).
        </Aviso>
      )}
      <Pestanas
        valor={p}
        cambiar={setP}
        className="mb-6"
        opciones={[
          { id: 'resumen', texto: 'Resumen', icono: <LayoutDashboard className="size-4" /> },
          { id: 'viajes', texto: 'Viajes', icono: <ClipboardList className="size-4" /> },
          { id: 'programar', texto: 'Programar', icono: <CalendarPlus className="size-4" /> },
          { id: 'taquilla', texto: 'Taquilla', icono: <Store className="size-4" /> },
          { id: 'flota', texto: 'Embarcaciones', icono: <Ship className="size-4" /> },
          { id: 'capitanes', texto: 'Capitanes', icono: <Users className="size-4" /> },
          { id: 'rutas', texto: 'Rutas', icono: <Route className="size-4" /> },
          { id: 'liquidacion', texto: 'Liquidación', icono: <Coins className="size-4" /> },
          { id: 'radar', texto: 'Radar de flota', icono: <Radar className="size-4" /> },
        ]}
      />
      {p === 'resumen' && <Resumen ir={setP} />}
      {p === 'viajes' && <Viajes />}
      {p === 'programar' && <Programar aprobada={aprobada} />}
      {p === 'taquilla' && <Taquilla />}
      {p === 'flota' && <Flota />}
      {p === 'capitanes' && <Capitanes />}
      {p === 'rutas' && <Rutas aprobada={aprobada} />}
      {p === 'liquidacion' && <Liquidacion />}
      {p === 'radar' && <RadarFlota />}
    </div>
  );
}

function Resumen({ ir }: { ir: (p: Pestana) => void }) {
  const r = useQuery({ queryKey: ['op-resumen'], queryFn: () => get('/operador/resumen'), refetchInterval: 30_000 });
  const hoy = useQuery({ queryKey: ['op-viajes', fechaISO(0), fechaISO(0)], queryFn: () => get<any[]>(`/viajes/gestion/lista?desde=${fechaISO(0)}&hasta=${fechaISO(0)}`) });
  const d = r.data;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Dato etiqueta="Viajes hoy" valor={d?.viajes_hoy ?? '—'} icono={<ClipboardList className="size-4" />} />
        <Dato etiqueta="Navegando ahora" valor={d?.navegando ?? '—'} icono={<Ship className="size-4" />} tono="exito" />
        <Dato etiqueta="Pasajeros hoy" valor={d?.pasajeros_hoy ?? '—'} icono={<Users className="size-4" />} />
        <Dato etiqueta="Ventas de hoy" valor={d ? cop(d.ventas_hoy) : '—'} detalle={d?.calificacion ? `★ ${d.calificacion} calificación promedio` : undefined} icono={<Coins className="size-4" />} tono="ambar" />
      </div>
      <Tarjeta>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-semibold">Despachos de hoy</h2>
          <Boton variante="suave" onClick={() => ir('viajes')}>
            Gestionar viajes
          </Boton>
        </div>
        {hoy.isLoading ? <Cargando /> : <TablaViajes viajes={hoy.data ?? []} />}
      </Tarjeta>
    </div>
  );
}

function TablaViajes({ viajes, alSeleccionar }: { viajes: any[]; alSeleccionar?: (v: any) => void }) {
  return (
    <Tabla columnas={['Salida', 'Ruta', 'Embarcación', 'Capitán', 'Ocupación', 'Tarifa', 'IS', 'Estado', '']} vacio={!viajes.length}>
      {viajes.map((v) => {
        const e = ESTADO_VIAJE[v.estado];
        const vendidos = v.capacidad - v.cuposDisponibles;
        return (
          <tr key={v.idViaje} className="hover:bg-tinta/[0.03]">
            <td className="px-3 py-2.5 whitespace-nowrap">
              <b>{hora(v.fechaHoraSalida)}</b>
              <div className="text-xs text-tenue">{fecha(v.fechaHoraSalida)}</div>
            </td>
            <td className="px-3 py-2.5">{v.ruta}</td>
            <td className="px-3 py-2.5">{v.embarcacion?.nombre}</td>
            <td className="px-3 py-2.5">{v.capitan?.nombre?.split(' ').slice(0, 2).join(' ')}</td>
            <td className="px-3 py-2.5 tabular-nums">
              {vendidos}/{v.capacidad} {v.abordados > 0 && <span className="text-xs text-tenue">· {v.abordados} a bordo</span>}
            </td>
            <td className="px-3 py-2.5">{cop(v.tarifaCop)}</td>
            <td className="px-3 py-2.5">
              <ChipIndice score={v.indiceSeguridad.score} />
            </td>
            <td className="px-3 py-2.5">
              <Insignia tono={e?.tono}>{e?.texto}</Insignia>
            </td>
            <td className="px-3 py-2.5 text-right">
              {alSeleccionar && (
                <Boton variante="suave" onClick={() => alSeleccionar(v)}>
                  Gestionar
                </Boton>
              )}
            </td>
          </tr>
        );
      })}
    </Tabla>
  );
}

function Viajes() {
  const qc = useQueryClient();
  const [desde, setDesde] = useState(fechaISO(0));
  const [hasta, setHasta] = useState(fechaISO(2));
  const [sel, setSel] = useState<any>(null);
  const lista = useQuery({ queryKey: ['op-viajes', desde, hasta], queryFn: () => get<any[]>(`/viajes/gestion/lista?desde=${desde}&hasta=${hasta}`) });
  useEventoSocket('viaje:estado', () => qc.invalidateQueries({ queryKey: ['op-viajes'] }));
  useEventoSocket('abordaje', () => qc.invalidateQueries({ queryKey: ['op-viajes'] }));
  return (
    <Tarjeta>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Campo etiqueta="Desde">
          <Entrada type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </Campo>
        <Campo etiqueta="Hasta">
          <Entrada type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </Campo>
        <span className="pb-3 text-sm text-tenue">{lista.data?.length ?? 0} viajes</span>
      </div>
      {lista.isLoading ? <Cargando /> : <TablaViajes viajes={lista.data ?? []} alSeleccionar={setSel} />}
      {sel && <GestionViaje viaje={sel} cerrar={() => setSel(null)} alCambiar={() => qc.invalidateQueries({ queryKey: ['op-viajes'] })} />}
    </Tarjeta>
  );
}

function GestionViaje({ viaje, cerrar, alCambiar }: { viaje: any; cerrar: () => void; alCambiar: () => void }) {
  const [vista, setVista] = useState<'ocupacion' | 'pasajeros' | 'estado' | 'tarifa' | 'manifiesto'>('ocupacion');
  const ocupacion = useQuery({ queryKey: ['ocupacion', viaje.idViaje], queryFn: () => get(`/viajes/${viaje.idViaje}/ocupacion`) });
  const pasajeros = useQuery({ queryKey: ['pasajeros', viaje.idViaje], queryFn: () => get(`/viajes/${viaje.idViaje}/pasajeros`), enabled: vista === 'pasajeros' });
  const manifiesto = useQuery({ queryKey: ['manifiesto', viaje.idViaje], queryFn: () => get(`/viajes/${viaje.idViaje}/manifiesto`), enabled: vista === 'manifiesto' });
  const [motivo, setMotivo] = useState('');
  const [retraso, setRetraso] = useState('20');
  const [tarifa, setTarifa] = useState({ tarifaCop: String(viaje.tarifaCop), tarifaComunitariaCop: String(viaje.tarifaComunitariaCop) });
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState<string | null>(null);
  const v = ocupacion.data?.viaje ?? viaje;

  async function estado(e: string) {
    setError(null);
    setCargando(e);
    try {
      const r = await post(`/viajes/${viaje.idViaje}/estado`, { estado: e, ...(e === 'RETRASADO' ? { retrasoMin: Number(retraso) } : {}), ...(motivo ? { motivo } : {}) });
      avisar(`Viaje ${ESTADO_VIAJE[r.estado]?.texto.toLowerCase()}${r.reservasReembolsadas ? ` · ${r.reservasReembolsadas} reservas reembolsadas` : ''}`, 'exito');
      alCambiar();
      ocupacion.refetch();
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setCargando(null);
    }
  }
  async function guardarTarifa() {
    setCargando('tarifa');
    try {
      await patch(`/viajes/${viaje.idViaje}/tarifa`, { tarifaCop: Number(tarifa.tarifaCop), tarifaComunitariaCop: Number(tarifa.tarifaComunitariaCop) });
      avisar('Tarifa actualizada', 'exito');
      alCambiar();
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setCargando(null);
    }
  }

  return (
    <Modal abierto cerrar={cerrar} titulo={`${viaje.ruta} · ${fecha(viaje.fechaHoraSalida)} ${hora(viaje.fechaHoraSalida)}`} ancho="max-w-3xl">
      <Pestanas
        valor={vista}
        cambiar={setVista}
        className="mb-4"
        opciones={[
          { id: 'ocupacion', texto: 'Ocupación' },
          { id: 'pasajeros', texto: 'Pasajeros' },
          { id: 'estado', texto: 'Estado' },
          { id: 'tarifa', texto: 'Tarifa' },
          { id: 'manifiesto', texto: 'Manifiesto' },
        ]}
      />
      {error && <Aviso tono="peligro" className="mb-3">{error}</Aviso>}
      {vista === 'ocupacion' &&
        (!ocupacion.data ? (
          <Cargando />
        ) : (
          <div className="grid gap-4 sm:grid-cols-[1fr_260px]">
            <div className="grid grid-cols-2 gap-2 self-start">
              <Dato etiqueta="Vendidos" valor={ocupacion.data.vendidos} />
              <Dato etiqueta="Disponibles" valor={ocupacion.data.disponibles} />
              <Dato etiqueta="Reservados sin pagar" valor={ocupacion.data.reservadosSinPagar} />
              <Dato etiqueta="A bordo" valor={ocupacion.data.abordados} />
              <Dato etiqueta="Recaudo" valor={cop(ocupacion.data.recaudoCop)} detalle={`Comisión plataforma ${cop(ocupacion.data.comisionCop)}`} />
            </div>
            <MapaAsientos
              asientos={ocupacion.data.asientos.map((a: any) => a.asiento)}
              ocupados={ocupacion.data.asientos.filter((a: any) => ['PAGADO', 'ABORDADO'].includes(a.estado)).map((a: any) => a.asiento)}
              bloqueados={ocupacion.data.asientos.filter((a: any) => a.estado === 'RESERVADO').map((a: any) => a.asiento)}
              seleccion={[]}
              alternar={() => undefined}
              maximo={0}
            />
          </div>
        ))}
      {vista === 'pasajeros' &&
        (!pasajeros.data ? (
          <Cargando />
        ) : (
          <Tabla columnas={['Asiento', 'Pasajero', 'Documento', 'Edad', 'Tarifa', 'Emergencia', 'Estado']} vacio={!pasajeros.data.pasajeros.length}>
            {pasajeros.data.pasajeros.map((t: any) => (
              <tr key={t.idTiquete}>
                <td className="px-3 py-2 font-bold">{t.asiento}</td>
                <td className="px-3 py-2">{t.nombre}</td>
                <td className="px-3 py-2">{t.documento}</td>
                <td className="px-3 py-2">{t.edad}</td>
                <td className="px-3 py-2 text-xs">{t.tipoTarifa.toLowerCase()}</td>
                <td className="px-3 py-2">{t.telefonoEmergencia}</td>
                <td className="px-3 py-2">
                  <Insignia tono={t.estado === 'ABORDADO' ? 'exito' : t.estado === 'PAGADO' ? 'marea' : 'ambar'}>{t.estado.toLowerCase()}</Insignia>
                </td>
              </tr>
            ))}
          </Tabla>
        ))}
      {vista === 'estado' && (
        <div className="space-y-4">
          <p className="text-sm text-tenue">
            Estado actual: <Insignia tono={ESTADO_VIAJE[v.estado]?.tono}>{ESTADO_VIAJE[v.estado]?.texto}</Insignia> — el zarpe (En navegación) lo autoriza la Autoridad Marítima.
          </p>
          <Campo etiqueta="Motivo / observación (obligatorio para cancelar)">
            <Texto rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej. Falla mecánica, condiciones del mar…" />
          </Campo>
          <div className="flex flex-wrap items-end gap-2">
            {['PROGRAMADO', 'RETRASADO'].includes(v.estado) && (
              <>
                <Campo etiqueta="Minutos de retraso" className="w-36">
                  <Entrada type="number" min={1} value={retraso} onChange={(e) => setRetraso(e.target.value)} />
                </Campo>
                <Boton variante="acento" onClick={() => estado('RETRASADO')} cargando={cargando === 'RETRASADO'}>
                  Reportar retraso
                </Boton>
                <Boton onClick={() => estado('ABORDANDO')} cargando={cargando === 'ABORDANDO'}>
                  Iniciar abordaje
                </Boton>
              </>
            )}
            {['PROGRAMADO', 'RETRASADO', 'ABORDANDO'].includes(v.estado) && (
              <Boton variante="peligro" onClick={() => estado('CANCELADO')} cargando={cargando === 'CANCELADO'} disabled={!motivo}>
                Cancelar viaje (reembolso automático)
              </Boton>
            )}
            {v.estado === 'EN_NAVEGACION' && (
              <Boton onClick={() => estado('ARRIBADO')} cargando={cargando === 'ARRIBADO'}>
                Registrar arribo
              </Boton>
            )}
            {v.estado === 'ARRIBADO' && (
              <Boton onClick={() => estado('FINALIZADO')} cargando={cargando === 'FINALIZADO'}>
                Finalizar y liquidar
              </Boton>
            )}
          </div>
        </div>
      )}
      {vista === 'tarifa' && (
        <div className="space-y-3">
          <p className="text-sm text-tenue">El cambio aplica a nuevas ventas; los tiquetes vendidos conservan su precio (RF41).</p>
          <div className="grid grid-cols-2 gap-3">
            <Campo etiqueta="Tarifa general (COP)">
              <Entrada type="number" step={1000} value={tarifa.tarifaCop} onChange={(e) => setTarifa({ ...tarifa, tarifaCop: e.target.value })} />
            </Campo>
            <Campo etiqueta="Tarifa comunitaria (COP)">
              <Entrada type="number" step={1000} value={tarifa.tarifaComunitariaCop} onChange={(e) => setTarifa({ ...tarifa, tarifaComunitariaCop: e.target.value })} />
            </Campo>
          </div>
          <Boton onClick={guardarTarifa} cargando={cargando === 'tarifa'}>
            Guardar tarifa
          </Boton>
        </div>
      )}
      {vista === 'manifiesto' && (!manifiesto.data ? <Cargando /> : <Manifiesto m={manifiesto.data} />)}
    </Modal>
  );
}

export function Manifiesto({ m }: { m: any }) {
  return (
    <div className="text-sm">
      <div className="mb-3 flex flex-wrap justify-between gap-2">
        <div>
          <div className="font-bold">{m.empresa.razonSocial}</div>
          <div className="text-xs text-tenue">
            NIT {m.empresa.nit} · Habilitación {m.empresa.habilitacion}
          </div>
        </div>
        <div className="text-right text-xs">
          <div>
            <b>{m.embarcacion.nombre}</b> · {m.embarcacion.matricula}
          </div>
          <div className="text-tenue">
            Capitán {m.capitan.nombre} · Lic. {m.capitan.licencia}
          </div>
        </div>
      </div>
      <Tabla columnas={['#', 'Pasajero', 'Documento', 'Edad', 'Asiento', 'Seguro', 'Contacto']} vacio={!m.pasajeros.length}>
        {m.pasajeros.map((p: any) => (
          <tr key={p.n}>
            <td className="px-3 py-1.5">{p.n}</td>
            <td className="px-3 py-1.5">{p.nombre}</td>
            <td className="px-3 py-1.5">{p.documento}</td>
            <td className="px-3 py-1.5">{p.edad}</td>
            <td className="px-3 py-1.5">{p.asiento}</td>
            <td className="px-3 py-1.5">{p.seguroFluvial ? 'Sí' : 'No'}</td>
            <td className="px-3 py-1.5">{p.telefonoEmergencia}</td>
          </tr>
        ))}
      </Tabla>
      <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-tenue">
        <span>
          A bordo: <b className="text-tinta">{m.totalABordo}</b> de {m.embarcacion.capacidad} · chalecos verificados: {m.chalecosVerificados ?? '—'}
        </span>
        <span>{m.zarpe ? `Zarpe autorizado ${hora(m.zarpe.autorizadoAt)} por ${m.zarpe.autorizadoPor}` : m.generadoAt ? `Generado ${hora(m.generadoAt)} · pendiente de autorización` : 'Manifiesto aún no generado'}</span>
      </div>
      <Boton variante="suave" className="no-imprimir mt-3" onClick={() => window.print()}>
        Imprimir manifiesto
      </Boton>
    </div>
  );
}

function Programar({ aprobada }: { aprobada: boolean }) {
  const rutas = useQuery({ queryKey: ['rutas'], queryFn: () => get<any[]>('/catalogo/rutas') });
  const lanchas = useQuery({ queryKey: ['flota'], queryFn: () => get<any[]>('/flota/embarcaciones') });
  const capitanes = useQuery({ queryKey: ['capitanes'], queryFn: () => get<any[]>('/flota/capitanes') });
  const [f, setF] = useState({ codigoRuta: '', matriculaLancha: '', capitanId: '', fecha: fechaISO(1), hastaFecha: fechaISO(1), horas: '08:00, 14:00', tarifaCop: '35000', tarifaComunitariaCop: '', dias: [] as number[] });
  const [r, setR] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const ruta = rutas.data?.find((x) => x.codigoRuta === f.codigoRuta);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCargando(true);
    try {
      const res = await post('/viajes/programar', {
        codigoRuta: f.codigoRuta,
        matriculaLancha: f.matriculaLancha,
        capitanId: f.capitanId,
        fecha: f.fecha,
        hastaFecha: f.hastaFecha,
        horas: f.horas.split(/[,\s]+/).filter(Boolean),
        tarifaCop: Number(f.tarifaCop),
        ...(f.tarifaComunitariaCop ? { tarifaComunitariaCop: Number(f.tarifaComunitariaCop) } : {}),
        ...(f.dias.length ? { diasSemana: f.dias } : {}),
      });
      setR(res);
      avisar(`${res.creados} viajes programados`, 'exito');
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setCargando(false);
    }
  }
  const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <Tarjeta>
        <h2 className="text-xl font-semibold">Programar horarios de salida (RF40)</h2>
        {!aprobada && <Aviso tono="ambar" className="mt-3">La empresa debe estar aprobada para programar viajes.</Aviso>}
        <form onSubmit={enviar} className="mt-4 grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Ruta" className="sm:col-span-2">
            <Selector value={f.codigoRuta} onChange={(e) => setF({ ...f, codigoRuta: e.target.value })} required>
              <option value="">Seleccione…</option>
              {rutas.data?.map((x) => (
                <option key={x.codigoRuta} value={x.codigoRuta}>
                  {x.nombre} · {Number(x.distanciaMillas).toFixed(1)} mn · {duracion(x.tiempoPromedioMin)}
                </option>
              ))}
            </Selector>
          </Campo>
          <Campo etiqueta="Embarcación">
            <Selector value={f.matriculaLancha} onChange={(e) => setF({ ...f, matriculaLancha: e.target.value })} required>
              <option value="">Seleccione…</option>
              {lanchas.data?.filter((l) => l.estado === 'OPERATIVA').map((l) => (
                <option key={l.matriculaDimar} value={l.matriculaDimar}>
                  {l.nombreLancha} ({l.capacidadPasajeros} pax)
                </option>
              ))}
            </Selector>
          </Campo>
          <Campo etiqueta="Capitán">
            <Selector value={f.capitanId} onChange={(e) => setF({ ...f, capitanId: e.target.value })} required>
              <option value="">Seleccione…</option>
              {capitanes.data?.filter((c) => c.activo).map((c) => (
                <option key={c.idUsuario} value={c.idUsuario}>
                  {c.nombreCompleto}
                </option>
              ))}
            </Selector>
          </Campo>
          <Campo etiqueta="Desde">
            <Entrada type="date" min={fechaISO(0)} value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value, hastaFecha: e.target.value > f.hastaFecha ? e.target.value : f.hastaFecha })} required />
          </Campo>
          <Campo etiqueta="Hasta (repetir diariamente)">
            <Entrada type="date" min={f.fecha} value={f.hastaFecha} onChange={(e) => setF({ ...f, hastaFecha: e.target.value })} required />
          </Campo>
          <Campo etiqueta="Horas de salida" ayuda="Separadas por coma, formato 24 h" className="sm:col-span-2">
            <Entrada value={f.horas} onChange={(e) => setF({ ...f, horas: e.target.value })} required />
          </Campo>
          <div className="sm:col-span-2">
            <span className="mb-1.5 block text-[12px] font-semibold uppercase tracking-wide text-tenue">Días de la semana (vacío = todos)</span>
            <div className="flex flex-wrap gap-1.5">
              {DIAS.map((d, i) => (
                <button type="button" key={d} onClick={() => setF({ ...f, dias: f.dias.includes(i) ? f.dias.filter((x) => x !== i) : [...f.dias, i] })} className={cx('rounded-lg px-3 py-2 text-sm font-semibold ring-1', f.dias.includes(i) ? 'bg-marea text-white ring-marea' : 'ring-borde')}>
                  {d}
                </button>
              ))}
            </div>
          </div>
          <Campo etiqueta="Tarifa general (COP)">
            <Entrada type="number" step={1000} min={1000} value={f.tarifaCop} onChange={(e) => setF({ ...f, tarifaCop: e.target.value })} required />
          </Campo>
          <Campo etiqueta="Tarifa comunitaria (COP)" ayuda="Por defecto 70 % de la general">
            <Entrada type="number" step={1000} value={f.tarifaComunitariaCop} onChange={(e) => setF({ ...f, tarifaComunitariaCop: e.target.value })} />
          </Campo>
          {error && <Aviso tono="peligro" className="sm:col-span-2">{error}</Aviso>}
          <Boton type="submit" grande className="sm:col-span-2" cargando={cargando} disabled={!aprobada}>
            <CalendarPlus className="size-5" /> Programar viajes
          </Boton>
        </form>
      </Tarjeta>
      <div className="space-y-4">
        {ruta && (
          <Tarjeta className="p-2">
            <MapaNautico className="h-[260px]" rutas={[{ id: ruta.codigoRuta, puntos: ruta.trazado }]} ajustarA={ruta.trazado} />
            <p className="p-2 text-xs text-tenue">
              {ZONAS[ruta.zona]} · {ruta.marAbierto ? 'cruza bocana abierta' : 'aguas protegidas'} · calado requerido {ruta.caladoRequeridoMts} m
            </p>
          </Tarjeta>
        )}
        {r && (
          <Tarjeta>
            <div className="font-bold">{r.creados} viajes creados</div>
            {!!r.omitidos.length && (
              <ul className="mt-2 space-y-1 text-xs text-peligro">
                {r.omitidos.map((o: any, i: number) => (
                  <li key={i}>
                    {fecha(o.salida)} {hora(o.salida)}: {o.motivo}
                  </li>
                ))}
              </ul>
            )}
          </Tarjeta>
        )}
      </div>
    </div>
  );
}

function Flota() {
  const qc = useQueryClient();
  const lista = useQuery({ queryKey: ['flota'], queryFn: () => get<any[]>('/flota/embarcaciones') });
  const [edit, setEdit] = useState<any>(null);
  return (
    <Tarjeta>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-semibold">Embarcaciones (RF37)</h2>
        <Boton onClick={() => setEdit({})}>
          <Plus className="size-4" /> Registrar embarcación
        </Boton>
      </div>
      {lista.isLoading ? (
        <Cargando />
      ) : (
        <Tabla columnas={['Matrícula', 'Nombre', 'Tipo', 'Capacidad', 'Motores', 'Chalecos', 'Inspección', 'Póliza', 'Estado', '']} vacio={!lista.data?.length}>
          {lista.data?.map((l) => {
            const vencida = l.fechaVenceInspeccion < fechaISO(0);
            const pronto = !vencida && l.fechaVenceInspeccion < fechaISO(15);
            return (
              <tr key={l.matriculaDimar}>
                <td className="px-3 py-2 font-mono text-xs">{l.matriculaDimar}</td>
                <td className="px-3 py-2 font-semibold">{l.nombreLancha}</td>
                <td className="px-3 py-2 text-xs">{l.tipo.toLowerCase()}</td>
                <td className="px-3 py-2">{l.capacidadPasajeros}</td>
                <td className="px-3 py-2 text-xs">
                  {l.numeroMotores}× · {l.potenciaMotoresHp} HP · {l.velocidadCruceroNudos} kn
                </td>
                <td className="px-3 py-2">{l.chalecosCertificados}</td>
                <td className="px-3 py-2">
                  <Insignia tono={vencida ? 'peligro' : pronto ? 'ambar' : 'exito'}>{l.fechaVenceInspeccion}</Insignia>
                </td>
                <td className="px-3 py-2 text-xs">{l.polizaVigenteHasta ?? '—'}</td>
                <td className="px-3 py-2">
                  <Insignia tono={l.estado === 'OPERATIVA' ? 'exito' : 'ambar'}>{l.estado.toLowerCase()}</Insignia>
                </td>
                <td className="px-3 py-2 text-right">
                  <Boton variante="fantasma" onClick={() => setEdit(l)}>
                    Editar
                  </Boton>
                </td>
              </tr>
            );
          })}
        </Tabla>
      )}
      {edit && <FormEmbarcacion inicial={edit} cerrar={() => setEdit(null)} alGuardar={() => qc.invalidateQueries({ queryKey: ['flota'] })} />}
    </Tarjeta>
  );
}

function FormEmbarcacion({ inicial, cerrar, alGuardar }: { inicial: any; cerrar: () => void; alGuardar: () => void }) {
  const nueva = !inicial.matriculaDimar;
  const [f, setF] = useState({
    matriculaDimar: inicial.matriculaDimar ?? '',
    nombreLancha: inicial.nombreLancha ?? '',
    tipo: inicial.tipo ?? 'LANCHA',
    capacidadPasajeros: String(inicial.capacidadPasajeros ?? 20),
    potenciaMotoresHp: String(inicial.potenciaMotoresHp ?? 200),
    numeroMotores: String(inicial.numeroMotores ?? 1),
    velocidadCruceroNudos: String(inicial.velocidadCruceroNudos ?? 18),
    chalecosCertificados: String(inicial.chalecosCertificados ?? 22),
    fechaVenceInspeccion: inicial.fechaVenceInspeccion ?? fechaISO(180),
    polizaVigenteHasta: inicial.polizaVigenteHasta ?? fechaISO(365),
    estado: inicial.estado ?? 'OPERATIVA',
  });
  const [error, setError] = useState<string | null>(null);
  async function guardar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const num = (s: string) => Number(s);
    const cuerpo: any = {
      nombreLancha: f.nombreLancha,
      tipo: f.tipo,
      capacidadPasajeros: num(f.capacidadPasajeros),
      potenciaMotoresHp: num(f.potenciaMotoresHp),
      numeroMotores: num(f.numeroMotores),
      velocidadCruceroNudos: num(f.velocidadCruceroNudos),
      chalecosCertificados: num(f.chalecosCertificados),
      fechaVenceInspeccion: f.fechaVenceInspeccion,
      polizaVigenteHasta: f.polizaVigenteHasta,
    };
    try {
      if (nueva) await post('/flota/embarcaciones', { ...cuerpo, matriculaDimar: f.matriculaDimar });
      else await patch(`/flota/embarcaciones/${inicial.matriculaDimar}`, { ...cuerpo, estado: f.estado });
      avisar('Embarcación guardada', 'exito');
      alGuardar();
      cerrar();
    } catch (err) {
      setError(mensajeError(err));
    }
  }
  return (
    <Modal abierto cerrar={cerrar} titulo={nueva ? 'Registrar embarcación' : `Editar ${inicial.nombreLancha}`}>
      <form onSubmit={guardar} className="grid grid-cols-2 gap-3">
        <Campo etiqueta="Matrícula DIMAR">
          <Entrada value={f.matriculaDimar} onChange={(e) => setF({ ...f, matriculaDimar: e.target.value.toUpperCase() })} disabled={!nueva} placeholder="MC-01-0550" required />
        </Campo>
        <Campo etiqueta="Nombre">
          <Entrada value={f.nombreLancha} onChange={(e) => setF({ ...f, nombreLancha: e.target.value })} required />
        </Campo>
        <Campo etiqueta="Tipo">
          <Selector value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}>
            <option value="LANCHA">Lancha</option>
            <option value="MOTONAVE">Motonave</option>
            <option value="PANGA">Panga</option>
          </Selector>
        </Campo>
        <Campo etiqueta="Capacidad certificada">
          <Entrada type="number" min={1} value={f.capacidadPasajeros} onChange={(e) => setF({ ...f, capacidadPasajeros: e.target.value })} required />
        </Campo>
        <Campo etiqueta="Potencia total (HP)">
          <Entrada type="number" value={f.potenciaMotoresHp} onChange={(e) => setF({ ...f, potenciaMotoresHp: e.target.value })} required />
        </Campo>
        <Campo etiqueta="Número de motores">
          <Entrada type="number" min={1} max={4} value={f.numeroMotores} onChange={(e) => setF({ ...f, numeroMotores: e.target.value })} />
        </Campo>
        <Campo etiqueta="Velocidad crucero (kn)">
          <Entrada type="number" value={f.velocidadCruceroNudos} onChange={(e) => setF({ ...f, velocidadCruceroNudos: e.target.value })} />
        </Campo>
        <Campo etiqueta="Chalecos certificados">
          <Entrada type="number" value={f.chalecosCertificados} onChange={(e) => setF({ ...f, chalecosCertificados: e.target.value })} required />
        </Campo>
        <Campo etiqueta="Vence inspección DIMAR">
          <Entrada type="date" value={f.fechaVenceInspeccion} onChange={(e) => setF({ ...f, fechaVenceInspeccion: e.target.value })} required />
        </Campo>
        <Campo etiqueta="Póliza vigente hasta">
          <Entrada type="date" value={f.polizaVigenteHasta} onChange={(e) => setF({ ...f, polizaVigenteHasta: e.target.value })} />
        </Campo>
        {!nueva && (
          <Campo etiqueta="Estado" className="col-span-2">
            <Selector value={f.estado} onChange={(e) => setF({ ...f, estado: e.target.value })}>
              <option value="OPERATIVA">Operativa</option>
              <option value="MANTENIMIENTO">Mantenimiento</option>
              <option value="SUSPENDIDA">Suspendida</option>
            </Selector>
          </Campo>
        )}
        {error && <Aviso tono="peligro" className="col-span-2">{error}</Aviso>}
        <Boton type="submit" className="col-span-2">
          Guardar
        </Boton>
      </form>
    </Modal>
  );
}

function Capitanes() {
  const qc = useQueryClient();
  const lista = useQuery({ queryKey: ['capitanes'], queryFn: () => get<any[]>('/flota/capitanes') });
  const [nuevo, setNuevo] = useState(false);
  const [f, setF] = useState({ nombreCompleto: '', correo: '', telefono: '', password: '', licenciaDimar: '', aniosExperiencia: '5', vigenciaCertificado: fechaISO(365) });
  const [error, setError] = useState<string | null>(null);
  async function crear(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await post('/flota/capitanes', { ...f, aniosExperiencia: Number(f.aniosExperiencia) });
      avisar('Capitán registrado', 'exito');
      setNuevo(false);
      qc.invalidateQueries({ queryKey: ['capitanes'] });
    } catch (err) {
      setError(mensajeError(err));
    }
  }
  async function alternar(c: any) {
    await patch(`/flota/capitanes/${c.idUsuario}`, { activo: !c.activo });
    qc.invalidateQueries({ queryKey: ['capitanes'] });
  }
  return (
    <Tarjeta>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-xl font-semibold">Capitanes y patrones (RF38)</h2>
        <Boton onClick={() => setNuevo(true)}>
          <Plus className="size-4" /> Registrar capitán
        </Boton>
      </div>
      {lista.isLoading ? (
        <Cargando />
      ) : (
        <Tabla columnas={['Nombre', 'Licencia DIMAR', 'Experiencia', 'Certificado vigente', 'Contacto', 'Estado', '']} vacio={!lista.data?.length}>
          {lista.data?.map((c) => (
            <tr key={c.idUsuario}>
              <td className="px-3 py-2 font-semibold">{c.nombreCompleto}</td>
              <td className="px-3 py-2 font-mono text-xs">{c.licenciaDimar}</td>
              <td className="px-3 py-2">{c.aniosExperiencia} años</td>
              <td className="px-3 py-2">
                <Insignia tono={c.vigenciaCertificado < fechaISO(0) ? 'peligro' : 'exito'}>{c.vigenciaCertificado}</Insignia>
              </td>
              <td className="px-3 py-2 text-xs">
                {c.telefono}
                <br />
                {c.correo}
              </td>
              <td className="px-3 py-2">
                <Insignia tono={c.activo ? 'exito' : 'neutro'}>{c.activo ? 'activo' : 'inactivo'}</Insignia>
              </td>
              <td className="px-3 py-2 text-right">
                <Boton variante="fantasma" onClick={() => alternar(c)}>
                  {c.activo ? 'Desactivar' : 'Activar'}
                </Boton>
              </td>
            </tr>
          ))}
        </Tabla>
      )}
      <Modal abierto={nuevo} cerrar={() => setNuevo(false)} titulo="Registrar capitán">
        <form onSubmit={crear} className="grid grid-cols-2 gap-3">
          <Campo etiqueta="Nombre completo" className="col-span-2">
            <Entrada value={f.nombreCompleto} onChange={(e) => setF({ ...f, nombreCompleto: e.target.value })} required />
          </Campo>
          <Campo etiqueta="Correo">
            <Entrada type="email" value={f.correo} onChange={(e) => setF({ ...f, correo: e.target.value })} required />
          </Campo>
          <Campo etiqueta="Celular">
            <Entrada value={f.telefono} onChange={(e) => setF({ ...f, telefono: e.target.value })} required />
          </Campo>
          <Campo etiqueta="Licencia DIMAR">
            <Entrada value={f.licenciaDimar} onChange={(e) => setF({ ...f, licenciaDimar: e.target.value })} required />
          </Campo>
          <Campo etiqueta="Años de experiencia">
            <Entrada type="number" value={f.aniosExperiencia} onChange={(e) => setF({ ...f, aniosExperiencia: e.target.value })} required />
          </Campo>
          <Campo etiqueta="Vigencia del certificado">
            <Entrada type="date" value={f.vigenciaCertificado} onChange={(e) => setF({ ...f, vigenciaCertificado: e.target.value })} required />
          </Campo>
          <Campo etiqueta="Contraseña inicial">
            <Entrada type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required minLength={8} />
          </Campo>
          {error && <Aviso tono="peligro" className="col-span-2">{error}</Aviso>}
          <Boton type="submit" className="col-span-2">
            Registrar
          </Boton>
        </form>
      </Modal>
    </Tarjeta>
  );
}

function Rutas({ aprobada }: { aprobada: boolean }) {
  const qc = useQueryClient();
  const rutas = useQuery({ queryKey: ['rutas'], queryFn: () => get<any[]>('/catalogo/rutas') });
  const muelles = useQuery({ queryKey: ['muelles'], queryFn: () => get<any[]>('/catalogo/muelles') });
  const [sel, setSel] = useState<string | null>(null);
  const [nueva, setNueva] = useState(false);
  const [f, setF] = useState({ origenId: 'BUN-TUR', destinoId: '', zona: 'BAHIA_INTERNA', marAbierto: false, caladoRequeridoMts: '1', waypoints: '' });
  const [error, setError] = useState<string | null>(null);
  const ruta = rutas.data?.find((r) => r.codigoRuta === sel) ?? rutas.data?.[0];
  async function crear(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const waypoints = f.waypoints
        .split('\n')
        .map((l) => l.split(',').map((x) => Number(x.trim())))
        .filter((p) => p.length === 2 && p.every(Number.isFinite))
        .map(([lat, lng]) => ({ lat, lng }));
      await post('/catalogo/rutas', { origenId: f.origenId, destinoId: f.destinoId, zona: f.zona, marAbierto: f.marAbierto, caladoRequeridoMts: Number(f.caladoRequeridoMts), waypoints });
      avisar('Ruta registrada', 'exito');
      setNueva(false);
      qc.invalidateQueries({ queryKey: ['rutas'] });
    } catch (err) {
      setError(mensajeError(err));
    }
  }
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
      <Tarjeta>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-semibold">Rutas ofrecidas (RF39)</h2>
          <Boton onClick={() => setNueva(true)} disabled={!aprobada}>
            <Plus className="size-4" /> Nueva ruta
          </Boton>
        </div>
        <ul className="max-h-[520px] divide-y divide-borde overflow-y-auto text-sm">
          {rutas.data?.map((r) => (
            <li key={r.codigoRuta}>
              <button onClick={() => setSel(r.codigoRuta)} className={cx('flex w-full items-center justify-between px-2 py-2.5 text-left', ruta?.codigoRuta === r.codigoRuta && 'bg-marea-suave')}>
                <span>
                  <b>{r.nombre}</b>
                  <span className="block text-xs text-tenue">
                    {r.codigoRuta} · {ZONAS[r.zona]}
                  </span>
                </span>
                <span className="text-xs text-tenue">
                  {Number(r.distanciaMillas).toFixed(1)} mn · {duracion(r.tiempoPromedioMin)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Tarjeta>
      <Tarjeta className="p-2">
        {ruta && <MapaNautico className="h-[560px]" rutas={[{ id: ruta.codigoRuta, puntos: ruta.trazado }]} ajustarA={ruta.trazado} muelles={muelles.data ?? []} />}
      </Tarjeta>
      <Modal abierto={nueva} cerrar={() => setNueva(false)} titulo="Registrar ruta">
        <form onSubmit={crear} className="grid grid-cols-2 gap-3">
          <Campo etiqueta="Origen">
            <Selector value={f.origenId} onChange={(e) => setF({ ...f, origenId: e.target.value })}>
              {muelles.data?.map((m) => (
                <option key={m.idMuelle} value={m.idMuelle}>
                  {m.nombre}
                </option>
              ))}
            </Selector>
          </Campo>
          <Campo etiqueta="Destino">
            <Selector value={f.destinoId} onChange={(e) => setF({ ...f, destinoId: e.target.value })} required>
              <option value="">Seleccione…</option>
              {muelles.data?.filter((m) => m.idMuelle !== f.origenId).map((m) => (
                <option key={m.idMuelle} value={m.idMuelle}>
                  {m.nombre}
                </option>
              ))}
            </Selector>
          </Campo>
          <Campo etiqueta="Zona">
            <Selector value={f.zona} onChange={(e) => setF({ ...f, zona: e.target.value })}>
              {Object.entries(ZONAS).map(([k, t]) => (
                <option key={k} value={k}>
                  {t}
                </option>
              ))}
            </Selector>
          </Campo>
          <Campo etiqueta="Calado requerido (m)">
            <Entrada type="number" step={0.1} value={f.caladoRequeridoMts} onChange={(e) => setF({ ...f, caladoRequeridoMts: e.target.value })} />
          </Campo>
          <label className="col-span-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.marAbierto} onChange={(e) => setF({ ...f, marAbierto: e.target.checked })} /> Cruza bocanas abiertas (aplica restricción por mar de leva)
          </label>
          <Campo etiqueta="Puntos intermedios del canal (lat, lng por línea)" className="col-span-2" ayuda="Opcional. La distancia y el tiempo promedio se calculan del trazado.">
            <Texto rows={4} value={f.waypoints} onChange={(e) => setF({ ...f, waypoints: e.target.value })} placeholder={'3.880, -77.110\n3.862, -77.160'} />
          </Campo>
          {error && <Aviso tono="peligro" className="col-span-2">{error}</Aviso>}
          <Boton type="submit" className="col-span-2">
            Registrar ruta
          </Boton>
        </form>
      </Modal>
    </div>
  );
}

function Taquilla() {
  const qc = useQueryClient();
  const viajes = useQuery({ queryKey: ['op-viajes', fechaISO(0), fechaISO(1)], queryFn: () => get<any[]>(`/viajes/gestion/lista?desde=${fechaISO(0)}&hasta=${fechaISO(1)}`) });
  const pendientes = useQuery({ queryKey: ['taquilla-pendientes'], queryFn: () => get<any[]>('/taquilla/pendientes') });
  const [idViaje, setIdViaje] = useState('');
  const asientos = useQuery({ queryKey: ['asientos', idViaje], queryFn: () => get(`/viajes/${idViaje}/asientos`), enabled: !!idViaje });
  const [sel, setSel] = useState<string[]>([]);
  const [pas, setPas] = useState<Record<string, { nombre: string; documento: string; edad: string; tipoTarifa: string }>>({});
  const [contacto, setContacto] = useState('');
  const [codigo, setCodigo] = useState('');
  const [venta, setVenta] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState<string | null>(null);
  const vendibles = useMemo(() => (viajes.data ?? []).filter((v) => ['PROGRAMADO', 'RETRASADO', 'ABORDANDO'].includes(v.estado) && new Date(v.fechaHoraSalida).getTime() > Date.now() - 10 * 60_000), [viajes.data]);
  useEffect(() => setSel([]), [idViaje]);

  async function vender(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCargando('venta');
    try {
      const r = await post('/taquilla/venta', {
        viajeId: idViaje,
        telefonoContacto: contacto,
        pasajeros: sel.map((a) => ({ asiento: a, nombre: pas[a]?.nombre ?? '', documento: pas[a]?.documento ?? '', edad: Number(pas[a]?.edad ?? 30), telefonoEmergencia: contacto, tipoTarifa: pas[a]?.tipoTarifa ?? 'TURISTA' })),
      });
      setVenta(r.reserva);
      setSel([]);
      setPas({});
      qc.invalidateQueries({ queryKey: ['asientos', idViaje] });
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setCargando(null);
    }
  }
  async function confirmar(c: string) {
    setError(null);
    setCargando('confirmar');
    try {
      const r = await post('/taquilla/confirmar-pago', { codigo: c });
      setVenta(r.reserva);
      setCodigo('');
      avisar('Pago en efectivo confirmado', 'exito');
      qc.invalidateQueries({ queryKey: ['taquilla-pendientes'] });
    } catch (err) {
      setError(mensajeError(err));
    } finally {
      setCargando(null);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <Tarjeta>
        <h2 className="text-xl font-semibold">Venta asistida en efectivo</h2>
        <p className="text-sm text-tenue">Para pasajeros no bancarizados: el tiquete QR queda respaldado en la misma base de datos y se envía por SMS (DO-3). La tarifa comunitaria se verifica con el documento físico.</p>
        <form onSubmit={vender} className="mt-4 space-y-4">
          <Campo etiqueta="Viaje">
            <Selector value={idViaje} onChange={(e) => setIdViaje(e.target.value)} required>
              <option value="">Seleccione…</option>
              {vendibles.map((v) => (
                <option key={v.idViaje} value={v.idViaje}>
                  {fecha(v.fechaHoraSalida)} {hora(v.fechaHoraSalida)} · {v.ruta} · {v.embarcacion.nombre} · {v.cuposDisponibles} cupos
                </option>
              ))}
            </Selector>
          </Campo>
          {asientos.data && (
            <div className="grid gap-4 md:grid-cols-[auto_1fr]">
              <MapaAsientos asientos={asientos.data.asientos} ocupados={asientos.data.ocupados} bloqueados={asientos.data.bloqueados} seleccion={sel} alternar={(a) => setSel((s) => (s.includes(a) ? s.filter((x) => x !== a) : [...s, a]))} maximo={10} />
              <div className="space-y-3">
                {sel.map((a) => (
                  <div key={a} className="grid grid-cols-2 gap-2 rounded-xl p-2 ring-1 ring-borde">
                    <div className="col-span-2 text-xs font-bold text-tenue">Asiento {a}</div>
                    <Entrada className="col-span-2" placeholder="Nombre" value={pas[a]?.nombre ?? ''} onChange={(e) => setPas({ ...pas, [a]: { ...pas[a], nombre: e.target.value } })} required />
                    <Entrada placeholder="Documento" value={pas[a]?.documento ?? ''} onChange={(e) => setPas({ ...pas, [a]: { ...pas[a], documento: e.target.value } })} required />
                    <Entrada type="number" placeholder="Edad" value={pas[a]?.edad ?? ''} onChange={(e) => setPas({ ...pas, [a]: { ...pas[a], edad: e.target.value } })} required />
                    <Selector className="col-span-2" value={pas[a]?.tipoTarifa ?? 'TURISTA'} onChange={(e) => setPas({ ...pas, [a]: { ...pas[a], tipoTarifa: e.target.value } })}>
                      <option value="TURISTA">Tarifa general</option>
                      <option value="COMUNITARIO">Tarifa comunitaria (documento verificado)</option>
                    </Selector>
                  </div>
                ))}
                {!!sel.length && (
                  <>
                    <Campo etiqueta="Celular para enviar el tiquete">
                      <Entrada value={contacto} onChange={(e) => setContacto(e.target.value)} required pattern="\+?\d{7,15}" />
                    </Campo>
                    <Boton type="submit" grande className="w-full" cargando={cargando === 'venta'}>
                      Cobrar en efectivo y emitir {sel.length} tiquete(s)
                    </Boton>
                  </>
                )}
              </div>
            </div>
          )}
          {error && <Aviso tono="peligro">{error}</Aviso>}
        </form>
      </Tarjeta>
      <div className="space-y-4">
        <Tarjeta>
          <h2 className="font-semibold">Confirmar pago pendiente</h2>
          <p className="text-xs text-tenue">Reservas «pagar en taquilla» o referencias Efecty.</p>
          <div className="mt-3 flex gap-2">
            <Entrada value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase())} placeholder="RS-XXXXXX o EF00000000" aria-label="Código de reserva o referencia" />
            <Boton onClick={() => confirmar(codigo)} disabled={!codigo} cargando={cargando === 'confirmar'}>
              Confirmar
            </Boton>
          </div>
          <ul className="mt-3 divide-y divide-borde text-sm">
            {pendientes.data?.map((r) => (
              <li key={r.idReserva} className="flex items-center justify-between py-2">
                <span>
                  <b>{r.codigo}</b> · {METODOS_PAGO[r.metodoPago]}
                  <span className="block text-xs text-tenue">
                    {r.viaje.ruta} · {hora(r.viaje.fechaHoraSalida)} · {cop(r.totalPagar)}
                  </span>
                </span>
                <Boton variante="suave" onClick={() => confirmar(r.codigo)}>
                  Cobrar
                </Boton>
              </li>
            ))}
            {!pendientes.data?.length && <li className="py-3 text-center text-xs text-tenue">Sin pagos pendientes</li>}
          </ul>
        </Tarjeta>
        {venta && (
          <Tarjeta>
            <h2 className="font-semibold">Tiquetes emitidos · {venta.codigo}</h2>
            <p className="text-xs text-tenue">Total cobrado {cop(venta.totalPagar)}. Imprima o muestre los QR al pasajero.</p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              {venta.tiquetes.map((t: any) => (
                <div key={t.idTiquete} className="text-center text-xs">
                  {t.qrToken && <QrTiquete token={t.qrToken} tam={140} className="mx-auto rounded-lg bg-white p-1" />}
                  <div className="mt-1 font-bold">
                    {t.asiento} · {t.nombrePasajero}
                  </div>
                </div>
              ))}
            </div>
            <Boton variante="suave" className="no-imprimir mt-3 w-full" onClick={() => window.print()}>
              Imprimir tiquetes
            </Boton>
          </Tarjeta>
        )}
      </div>
    </div>
  );
}

function Liquidacion() {
  const [desde, setDesde] = useState(fechaISO(-29));
  const [hasta, setHasta] = useState(fechaISO(0));
  const l = useQuery({ queryKey: ['liquidacion', desde, hasta], queryFn: () => get(`/operador/liquidacion?desde=${desde}&hasta=${hasta}`) });
  const d = l.data;
  return (
    <div className="space-y-5">
      <Tarjeta className="flex flex-wrap items-end gap-3">
        <Campo etiqueta="Desde">
          <Entrada type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </Campo>
        <Campo etiqueta="Hasta">
          <Entrada type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </Campo>
      </Tarjeta>
      {!d ? (
        <Cargando />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Dato etiqueta="Recaudo" valor={cop(d.totales.recaudo)} detalle={`${d.totales.tiquetes} tiquetes`} icono={<Coins className="size-4" />} />
            <Dato etiqueta="Comisión plataforma" valor={cop(d.totales.comision)} tono="ambar" icono={<BarChart3 className="size-4" />} />
            <Dato etiqueta="Reembolsos" valor={cop(d.totales.reembolsos)} tono="peligro" icono={<Coins className="size-4" />} />
            <Dato etiqueta="Neto a liquidar" valor={cop(d.totales.neto)} detalle="sin tasas de muelle" tono="exito" icono={<Coins className="size-4" />} />
          </div>
          <Tarjeta>
            <h2 className="mb-3 font-semibold">Recaudo diario</h2>
            <div className="h-64">
              <ResponsiveContainer>
                <BarChart data={[...d.dias].reverse()}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.15} />
                  <XAxis dataKey="dia" tick={{ fontSize: 11 }} tickFormatter={(x) => x.slice(5)} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={(x) => `${Math.round(x / 1000)}k`} />
                  <Tooltip formatter={(x: number) => cop(x)} />
                  <Bar dataKey="neto" name="Neto" stackId="a" fill="#0f766e" />
                  <Bar dataKey="comision" name="Comisión" stackId="a" fill="#f59e0b" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Tarjeta>
          <Tabla columnas={['Día', 'Reservas', 'Tiquetes', 'Recaudo', 'Tasas muelle', 'Comisión', 'Reembolsos', 'Neto']} vacio={!d.dias.length}>
            {d.dias.map((x: any) => (
              <tr key={x.dia}>
                <td className="px-3 py-2">{x.dia}</td>
                <td className="px-3 py-2">{x.reservas}</td>
                <td className="px-3 py-2">{x.tiquetes}</td>
                <td className="px-3 py-2">{cop(x.recaudo)}</td>
                <td className="px-3 py-2">{cop(x.tasas_muelle)}</td>
                <td className="px-3 py-2">{cop(x.comision)}</td>
                <td className="px-3 py-2">{cop(x.reembolsos)}</td>
                <td className="px-3 py-2 font-bold">{cop(x.neto)}</td>
              </tr>
            ))}
          </Tabla>
          <Tarjeta>
            <h2 className="mb-2 font-semibold">Por método de pago</h2>
            <div className="flex flex-wrap gap-2">
              {d.porMetodo.map((m: any) => (
                <Insignia key={m.metodo} tono="marea">
                  {METODOS_PAGO[m.metodo] ?? m.metodo}: {cop(m.recaudo)} ({m.reservas})
                </Insignia>
              ))}
            </div>
          </Tarjeta>
        </>
      )}
    </div>
  );
}

function RadarFlota() {
  const qc = useQueryClient();
  const radar = useQuery({ queryKey: ['op-radar'], queryFn: () => get<any[]>('/operador/radar'), refetchInterval: 30_000 });
  const [posiciones, setPosiciones] = useState<Record<string, any>>({});
  useEventoSocket('telemetria', (e: any) => setPosiciones((p) => ({ ...p, [e.idViaje]: e })));
  useEventoSocket('viaje:estado', () => qc.invalidateQueries({ queryKey: ['op-radar'] }));
  const flota = radar.data ?? [];
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <Tarjeta className="p-2">
        <MapaNautico
          className="h-[560px]"
          rutas={flota.map((f) => ({ id: f.idViaje, puntos: f.trazado, color: f.color, punteada: true, grosor: 2 }))}
          lanchas={flota
            .map((f) => {
              const p = posiciones[f.idViaje] ?? f.posicion;
              return p ? { id: f.idViaje, lat: p.lat, lng: p.lng, rumbo: p.rumboGrados, color: f.color, alerta: f.estado === 'EN_EMERGENCIA', etiqueta: `${f.nombreLancha} · ${p.velocidadNudos} kn` } : null;
            })
            .filter((x): x is NonNullable<typeof x> => !!x)}
        />
      </Tarjeta>
      <Tarjeta>
        <h2 className="mb-3 flex items-center gap-2 font-semibold">
          <MapaIcono className="size-4" /> Flota activa ({flota.length})
        </h2>
        {!flota.length && <p className="text-sm text-tenue">Ninguna embarcación en abordaje o navegación.</p>}
        <ul className="space-y-2 text-sm">
          {flota.map((f) => {
            const p = posiciones[f.idViaje];
            return (
              <li key={f.idViaje} className="rounded-xl p-3 ring-1 ring-borde">
                <div className="flex items-center justify-between">
                  <b>{f.nombreLancha}</b>
                  <Insignia tono={ESTADO_VIAJE[f.estado]?.tono}>{ESTADO_VIAJE[f.estado]?.texto}</Insignia>
                </div>
                <div className="text-xs text-tenue">
                  {f.ruta} · {f.abordados}/{f.capacidad} a bordo
                </div>
                {(p ?? f.analitica) && <div className="mt-1 text-xs">ETA {hora((p ?? f.analitica).eta)} · {(p ?? f.analitica).progreso}%</div>}
              </li>
            );
          })}
        </ul>
      </Tarjeta>
    </div>
  );
}
