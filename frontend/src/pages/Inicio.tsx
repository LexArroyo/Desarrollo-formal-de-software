import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, CalendarDays, Clock, CloudSun, Filter, MapPin, Search, Ship, Star, Users, Waves, Wind } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChipIndice } from '../components/Indice';
import { Aviso, Boton, Cargando, Insignia, Selector, Tarjeta, Vacio, cx } from '../components/ui';
import { get, mensajeError } from '../lib/api';
import { cop, duracion, fecha, fechaISO, hora, ZONAS } from '../lib/formato';

export function Inicio() {
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const origen = params.get('origen') ?? 'BUN-TUR';
  const destino = params.get('destino') ?? '';
  const dia = params.get('fecha') ?? fechaISO(0);
  const pasajeros = Number(params.get('pasajeros') ?? 1);
  const [form, setForm] = useState({ origen, destino, fecha: dia, pasajeros });
  const [orden, setOrden] = useState('salida');
  const [filtros, setFiltros] = useState({ precioMax: '', horaDesde: '', horaHasta: '', empresa: '', tipo: '' });
  const [verFiltros, setVerFiltros] = useState(false);

  const muelles = useQuery({ queryKey: ['muelles'], queryFn: () => get<any[]>('/catalogo/muelles') });
  const destinos = useQuery({ queryKey: ['destinos', form.origen], queryFn: () => get<any[]>(`/catalogo/muelles/${form.origen}/destinos`), enabled: !!form.origen });
  const condiciones = useQuery({ queryKey: ['condiciones'], queryFn: () => get('/seguridad/condiciones'), refetchInterval: 120_000 });
  const busqueda = useQuery({
    queryKey: ['buscar', origen, destino, dia, orden, filtros],
    queryFn: () => {
      const q = new URLSearchParams({ origen, fecha: dia, pasajeros: String(pasajeros), orden });
      if (destino) q.set('destino', destino);
      if (filtros.precioMax) q.set('precioMax', filtros.precioMax);
      if (filtros.horaDesde) q.set('horaDesde', filtros.horaDesde);
      if (filtros.horaHasta) q.set('horaHasta', filtros.horaHasta);
      if (filtros.empresa) q.set('empresa', filtros.empresa);
      if (filtros.tipo) q.set('tipoEmbarcacion', filtros.tipo);
      return get(`/viajes/buscar?${q}`);
    },
    enabled: params.has('origen'),
  });

  const origenes = (muelles.data ?? []).filter((m) => ['BUN-TUR', 'JUA', 'LAD', 'LBO', 'PIA'].includes(m.idMuelle) || m.tipo === 'PUERTO');
  const empresas = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const r of busqueda.data?.resultados ?? []) mapa.set(r.empresa.idEmpresa, r.empresa.razonSocial);
    return [...mapa];
  }, [busqueda.data]);

  function buscar(cambios: Partial<typeof form> = {}) {
    const f = { ...form, ...cambios };
    setForm(f);
    const q = new URLSearchParams({ origen: f.origen, fecha: f.fecha, pasajeros: String(f.pasajeros) });
    if (f.destino) q.set('destino', f.destino);
    setParams(q);
    setTimeout(() => document.getElementById('resultados')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  const c = condiciones.data;
  const cierre = c?.ordenesActivas?.[0];

  return (
    <div>
      <section className="grid gap-6 lg:grid-cols-[1.4fr_1fr] lg:items-end">
        <div>
          <p className="text-[12px] font-semibold uppercase tracking-[0.22em] text-marea">Buenaventura · Valle del Cauca</p>
          <h1 className="mt-2 max-w-[18ch] text-4xl font-semibold text-balance sm:text-5xl">Tu lancha hacia la bahía y los ríos, con seguridad</h1>
          <p className="mt-3 max-w-[56ch] text-tenue">
            Consulta horarios y tarifas reguladas, revisa el Índice de Seguridad del viaje, compra tu tiquete con código QR y sigue la embarcación en tiempo real hacia Juanchaco, Ladrilleros, La Bocana, Pianguita y los ríos del Pacífico.
          </p>
        </div>
        <Tarjeta className="p-4" aria-label="Condiciones actuales en la bahía">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-tenue">Condiciones en la bahía</span>
            {c && <span className="text-[11px] text-tenue">Fuente: {c.clima.fuente === 'OPEN_METEO' ? 'Open-Meteo' : c.clima.fuente === 'CIOH_SINTETICO' ? 'CIOH / boya' : c.clima.fuente.toLowerCase()}</span>}
          </div>
          {c ? (
            <div className="grid grid-cols-3 gap-3 text-center">
              <div>
                <Wind className="mx-auto size-5 text-marea" />
                <div className="mt-1 text-lg font-extrabold">{c.clima.vientoNudos} kn</div>
                <div className="text-[11px] text-tenue">viento</div>
              </div>
              <div>
                <Waves className="mx-auto size-5 text-marea" />
                <div className="mt-1 text-lg font-extrabold">{c.clima.alturaOlaMts} m</div>
                <div className="text-[11px] text-tenue">oleaje</div>
              </div>
              <div>
                <CloudSun className="mx-auto size-5 text-ambar" />
                <div className="mt-1 text-lg font-extrabold">{c.marea.alturaMts} m</div>
                <div className="text-[11px] text-tenue">{c.marea.fase === 'PLEAMAR' ? 'pleamar' : c.marea.fase === 'BAJAMAR' ? 'bajamar' : 'media marea'} {c.marea.tendencia === 'CRECIENTE' ? '↑' : '↓'}</div>
              </div>
              <div className="col-span-3 rounded-lg bg-tinta/5 px-3 py-2 text-left text-xs text-tenue">
                Próxima pleamar <b className="text-tinta">{hora(c.marea.proximaPleamar)}</b> · próxima bajamar <b className="text-tinta">{hora(c.marea.proximaBajamar)}</b>
              </div>
            </div>
          ) : (
            <div className="h-24 animate-pulse rounded-lg bg-tinta/5" />
          )}
        </Tarjeta>
      </section>

      {cierre && (
        <Aviso tono="peligro" className="mt-6" titulo="Puerto cerrado por Capitanía de Puerto (DIMAR)">
          {cierre.motivo} — {cierre.alcance === 'MAR_ABIERTO' ? 'aplica a rutas que cruzan bocanas abiertas' : 'aplica a todas las rutas'}.
        </Aviso>
      )}

      {/* Buscador */}
      <form
        className="tarjeta mt-6 grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-[1.3fr_1.5fr_1fr_0.8fr_auto] lg:p-4"
        onSubmit={(e) => {
          e.preventDefault();
          buscar();
        }}
        aria-label="Buscar viajes"
      >
        <label className="flex items-center gap-2.5 rounded-xl bg-tarjeta px-3 py-2 ring-1 ring-borde">
          <MapPin className="size-5 shrink-0 text-marea" />
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-tenue">Origen</div>
            <select value={form.origen} onChange={(e) => setForm({ ...form, origen: e.target.value, destino: '' })} className="w-full bg-transparent text-[15px] font-semibold outline-none">
              {(origenes.length ? origenes : [{ idMuelle: 'BUN-TUR', nombre: 'Muelle Turístico de Buenaventura' }]).map((m) => (
                <option key={m.idMuelle} value={m.idMuelle}>
                  {m.nombre}
                </option>
              ))}
            </select>
          </div>
        </label>
        <label className="flex items-center gap-2.5 rounded-xl bg-tarjeta px-3 py-2 ring-1 ring-borde">
          <Ship className="size-5 shrink-0 text-ambar" />
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-tenue">Destino</div>
            <select value={form.destino} onChange={(e) => setForm({ ...form, destino: e.target.value })} className="w-full bg-transparent text-[15px] font-semibold outline-none">
              <option value="">Todos los destinos</option>
              {['BAHIA', 'RIO', 'PUERTO'].map((t) => {
                const lista = (destinos.data ?? []).filter((d) => d.tipo === t);
                if (!lista.length) return null;
                return (
                  <optgroup key={t} label={t === 'BAHIA' ? 'Bahía y costa' : t === 'RIO' ? 'Ríos y esteros' : 'Puerto'}>
                    {lista.map((d) => (
                      <option key={d.idMuelle} value={d.idMuelle}>
                        {d.comunidad} · {duracion(d.tiempoPromedioMin)}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          </div>
        </label>
        <label className="flex items-center gap-2.5 rounded-xl bg-tarjeta px-3 py-2 ring-1 ring-borde">
          <CalendarDays className="size-5 shrink-0 text-tenue" />
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-tenue">Fecha</div>
            <input type="date" min={fechaISO(0)} value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} className="w-full bg-transparent text-[15px] font-semibold outline-none" required />
          </div>
        </label>
        <label className="flex items-center gap-2.5 rounded-xl bg-tarjeta px-3 py-2 ring-1 ring-borde">
          <Users className="size-5 shrink-0 text-tenue" />
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-tenue">Pasajeros</div>
            <select value={form.pasajeros} onChange={(e) => setForm({ ...form, pasajeros: Number(e.target.value) })} className="w-full bg-transparent text-[15px] font-semibold outline-none">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
        </label>
        <Boton type="submit" grande className="sm:col-span-2 lg:col-span-1">
          <Search className="size-5" /> Buscar rutas
        </Boton>
      </form>

      {/* Resultados */}
      <section id="resultados" className="mt-8 scroll-mt-24">
        {!params.has('origen') ? null : busqueda.isLoading ? (
          <Cargando texto="Consultando itinerarios y calculando el Índice de Seguridad…" />
        ) : busqueda.isError ? (
          <Aviso tono="peligro" titulo="No fue posible buscar">
            {mensajeError(busqueda.error)}
          </Aviso>
        ) : busqueda.data?.puertoCerrado ? (
          <Aviso tono="peligro" titulo="Puerto cerrado por condiciones meteorológicas adversas">
            {busqueda.data.puertoCerrado.motivo}. La Capitanía de Puerto restringió los zarpes en esta ruta; consulta de nuevo más tarde.
          </Aviso>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-2xl font-semibold">{busqueda.data?.resultados.length ?? 0} salidas disponibles</h2>
                <p className="text-sm text-tenue">
                  {fecha(`${dia}T12:00:00-05:00`)} · Los viajes que zarpan en menos de 15 minutos sólo se venden en taquilla (RN-02)
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Selector value={orden} onChange={(e) => setOrden(e.target.value)} aria-label="Ordenar por" className="!min-h-10 !py-1.5 text-sm">
                  <option value="salida">Hora de salida</option>
                  <option value="precio">Menor precio</option>
                  <option value="duracion">Menor duración</option>
                  <option value="seguridad">Mayor seguridad</option>
                  <option value="cupos">Más cupos</option>
                </Selector>
                <Boton variante="suave" onClick={() => setVerFiltros((v) => !v)} aria-expanded={verFiltros}>
                  <Filter className="size-4" /> Filtros
                </Boton>
              </div>
            </div>
            {verFiltros && (
              <Tarjeta className="mb-4 grid gap-3 p-4 sm:grid-cols-5">
                <label className="text-xs font-semibold text-tenue">
                  Precio máximo
                  <input className="campo mt-1" type="number" step={1000} placeholder="Ej. 50000" value={filtros.precioMax} onChange={(e) => setFiltros({ ...filtros, precioMax: e.target.value })} />
                </label>
                <label className="text-xs font-semibold text-tenue">
                  Salida desde
                  <input className="campo mt-1" type="time" value={filtros.horaDesde} onChange={(e) => setFiltros({ ...filtros, horaDesde: e.target.value })} />
                </label>
                <label className="text-xs font-semibold text-tenue">
                  Salida hasta
                  <input className="campo mt-1" type="time" value={filtros.horaHasta} onChange={(e) => setFiltros({ ...filtros, horaHasta: e.target.value })} />
                </label>
                <label className="text-xs font-semibold text-tenue">
                  Empresa
                  <select className="campo mt-1" value={filtros.empresa} onChange={(e) => setFiltros({ ...filtros, empresa: e.target.value })}>
                    <option value="">Todas</option>
                    {empresas.map(([id, nombre]) => (
                      <option key={id} value={id}>
                        {nombre}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold text-tenue">
                  Tipo de embarcación
                  <select className="campo mt-1" value={filtros.tipo} onChange={(e) => setFiltros({ ...filtros, tipo: e.target.value })}>
                    <option value="">Todas</option>
                    <option value="LANCHA">Lancha</option>
                    <option value="MOTONAVE">Motonave</option>
                    <option value="PANGA">Panga</option>
                  </select>
                </label>
              </Tarjeta>
            )}
            {!busqueda.data?.resultados.length ? (
              <Tarjeta>
                <Vacio icono={<CalendarDays className="size-5" />} titulo="No hay despachos programados para esta fecha">
                  {busqueda.data?.mensaje ?? 'Prueba con otra fecha u horario.'}
                  {!!busqueda.data?.sugerencias?.length && (
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      {busqueda.data.sugerencias.map((s: any) => (
                        <Boton key={s.fecha} variante="suave" onClick={() => buscar({ fecha: s.fecha })}>
                          {fecha(`${s.fecha}T12:00:00-05:00`)} · {s.viajes} salidas
                        </Boton>
                      ))}
                    </div>
                  )}
                </Vacio>
              </Tarjeta>
            ) : (
              <ul className="space-y-3">
                {busqueda.data.resultados.map((v: any) => (
                  <li key={v.idViaje}>
                    <Resultado v={v} pasajeros={pasajeros} alElegir={() => nav(`/viaje/${v.idViaje}?pasajeros=${pasajeros}`)} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      {/* Destinos */}
      <section className="mt-14">
        <p className="text-[12px] font-semibold uppercase tracking-[0.22em] text-marea">Rutas desde el Muelle Turístico</p>
        <h2 className="mt-1 text-3xl font-semibold">Destinos de bahía y río</h2>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(form.origen === 'BUN-TUR' ? destinos.data ?? [] : []).map((d) => (
            <button
              key={d.idMuelle}
              onClick={() => buscar({ origen: 'BUN-TUR', destino: d.idMuelle })}
              className="tarjeta p-4 text-left transition hover:-translate-y-0.5 hover:ring-2 hover:ring-marea/30"
            >
              <div className="flex items-center justify-between">
                <span className="text-[15px] font-bold">{d.comunidad}</span>
                <Insignia tono={d.tipo === 'RIO' ? 'ambar' : 'marea'}>{d.tipo === 'RIO' ? 'Río' : 'Bahía'}</Insignia>
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-tenue">
                <span>{d.nombre}</span>
                <span>
                  {duracion(d.tiempoPromedioMin)} · {Number(d.distanciaMillas).toFixed(1)} mn
                </span>
              </div>
            </button>
          ))}
        </div>
        <p className="mt-6 text-sm text-tenue">
          ¿Eres una cooperativa o empresa de transporte fluvial?{' '}
          <Link to="/empresas/registro" className="font-semibold text-marea underline">
            Registra tu empresa en Ruta Segura
          </Link>
          .
        </p>
      </section>
    </div>
  );
}

function Resultado({ v, pasajeros, alElegir }: { v: any; pasajeros: number; alElegir: () => void }) {
  const agotado = v.estadoCupos === 'AGOTADO' || !v.alcanzaParaPasajeros;
  return (
    <article className={cx('tarjeta p-4 transition sm:p-5', !agotado && !v.ventaBloqueada && 'hover:-translate-y-0.5 hover:ring-2 hover:ring-marea/30')}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4 sm:gap-6">
          <div className="text-center">
            <div className="text-2xl leading-none font-bold tabular-nums">{hora(v.fechaHoraSalida)}</div>
            <div className="mt-1 text-[11px] text-tenue">{v.origen.comunidad}</div>
          </div>
          <div className="flex flex-col items-center text-[10px] text-tenue">
            <span>{duracion(v.duracionMin)}</span>
            <span className="flex items-center gap-1">
              <span className="h-px w-8 bg-tinta/25" />
              <ArrowRight className="size-3 text-marea" />
              <span className="h-px w-8 bg-tinta/25" />
            </span>
            <span>{Number(v.distanciaMillas).toFixed(1)} mn</span>
          </div>
          <div className="text-center">
            <div className="text-2xl leading-none font-bold tabular-nums">{hora(v.fechaHoraArriboEstimada)}</div>
            <div className="mt-1 text-[11px] text-tenue">{v.destino.comunidad}</div>
          </div>
          <div className="hidden border-l border-borde pl-5 text-xs text-tenue md:block">
            <div className="flex items-center gap-1.5 font-bold text-tinta">
              <span className="size-2.5 rounded-full" style={{ background: v.empresa.color }} />
              {v.empresa.razonSocial}
            </div>
            <div className="mt-0.5">
              {v.embarcacion.nombre} · {v.embarcacion.tipo.toLowerCase()} · Cap. {v.capitan?.nombre?.split(' ').slice(0, 2).join(' ')}
            </div>
            {v.calificacionEmpresa && (
              <div className="mt-0.5 flex items-center gap-1">
                <Star className="size-3 fill-ambar text-ambar" /> {v.calificacionEmpresa.promedio} ({v.calificacionEmpresa.total} opiniones)
              </div>
            )}
          </div>
        </div>
        <div className="text-right">
          <div className="text-2xl leading-none font-extrabold text-marea">{cop(v.tarifaCop)}</div>
          <div className="mt-1 text-[11px] text-tenue">por pasajero · comunitario {cop(v.tarifaComunitariaCop)}</div>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <ChipIndice score={v.indiceSeguridad.score} clasificacion={v.indiceSeguridad.clasificacion} />
          <Insignia tono={v.estadoCupos === 'AGOTADO' ? 'peligro' : v.estadoCupos === 'POCOS' ? 'ambar' : 'exito'}>
            {v.estadoCupos === 'AGOTADO' ? 'Agotado' : `${v.cuposDisponibles} cupos ${v.estadoCupos === 'POCOS' ? '· pocos' : 'disponibles'}`}
          </Insignia>
          {v.estado === 'RETRASADO' && <Insignia tono="ambar">Retrasado {v.retrasoMin} min</Insignia>}
          {v.marAbierto && <Insignia tono="neutro">{ZONAS[v.zona] ?? 'Mar abierto'}</Insignia>}
          <span className="text-xs text-tenue md:hidden">
            {v.empresa.razonSocial} · {v.embarcacion.nombre}
          </span>
        </div>
        {v.ventaBloqueada ? (
          <span className="flex items-center gap-1.5 text-sm font-semibold text-peligro">
            <AlertTriangle className="size-4" /> Venta suspendida por alerta meteomarina
          </span>
        ) : (
          <Boton onClick={alElegir} disabled={agotado} variante={agotado ? 'suave' : 'primario'}>
            {agotado ? (v.estadoCupos === 'AGOTADO' ? 'Sin cupos' : `No alcanza para ${pasajeros}`) : 'Ver asientos y seguridad'}
            {!agotado && <Clock className="hidden size-4" />}
          </Boton>
        )}
      </div>
    </article>
  );
}
