import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Lock, Ship, Star, Tag } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { DesgloseIndice, Medidor } from '../components/Indice';
import { MapaAsientos } from '../components/MapaAsientos';
import { MapaNautico } from '../components/MapaNautico';
import { Aviso, Boton, Cargando, Entrada, Insignia, Selector, Tarjeta } from '../components/ui';
import { ApiError, get, mensajeError, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { cop, duracion, ESTADO_VIAJE, fecha, hora } from '../lib/formato';
import { useEventoSocket, useSeguirViaje } from '../lib/socket';

interface Pasajero {
  nombre: string;
  documento: string;
  edad: string;
  telefonoEmergencia: string;
  tipoTarifa: 'TURISTA' | 'COMUNITARIO';
}

const vacio = (): Pasajero => ({ nombre: '', documento: '', edad: '', telefonoEmergencia: '', tipoTarifa: 'TURISTA' });

export default function Viaje() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { usuario } = useAuth();
  const n = Math.max(1, Math.min(10, Number(params.get('pasajeros') ?? 1)));
  const [cantidad, setCantidad] = useState(n);
  const [seleccion, setSeleccion] = useState<string[]>([]);
  const [pasajeros, setPasajeros] = useState<Pasajero[]>(() => Array.from({ length: n }, vacio));
  const [promo, setPromo] = useState('');
  const [promoAplicada, setPromoAplicada] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [alternativas, setAlternativas] = useState<any[]>([]);
  const [enviando, setEnviando] = useState(false);

  const viaje = useQuery({ queryKey: ['viaje', id], queryFn: () => get(`/viajes/${id}`) });
  const asientos = useQuery({ queryKey: ['asientos', id], queryFn: () => get(`/viajes/${id}/asientos`), refetchInterval: 30_000 });
  const indice = useQuery({ queryKey: ['indice', id], queryFn: () => get(`/seguridad/viajes/${id}/indice`) });
  const opiniones = useQuery({ queryKey: ['opiniones', id], queryFn: () => get(`/viajes/${id}/calificaciones`) });
  const comunitarioVerificado = usuario?.tipoUsuario === 'COMUNITARIO' && usuario.estadoVerificacion === 'VERIFICADO';

  useSeguirViaje(id);
  useEventoSocket('asientos:actualizados', (d: any) => d?.idViaje === id && qc.invalidateQueries({ queryKey: ['asientos', id] }));

  // datos del titular en el primer pasajero
  useEffect(() => {
    if (!usuario) return;
    setPasajeros((ps) => ps.map((p, i) => (i === 0 && !p.nombre ? { ...p, nombre: usuario.nombreCompleto, documento: usuario.numDocumento ?? '', telefonoEmergencia: usuario.telefono, tipoTarifa: comunitarioVerificado ? 'COMUNITARIO' : 'TURISTA' } : p)));
  }, [usuario, comunitarioVerificado]);

  useEffect(() => {
    setPasajeros((ps) => (ps.length === cantidad ? ps : ps.length < cantidad ? [...ps, ...Array.from({ length: cantidad - ps.length }, vacio)] : ps.slice(0, cantidad)));
    setSeleccion((s) => s.slice(0, cantidad));
  }, [cantidad]);

  // los asientos que otro usuario tomó dejan de estar seleccionados
  useEffect(() => {
    const no = new Set([...(asientos.data?.ocupados ?? []), ...(asientos.data?.bloqueados ?? [])]);
    setSeleccion((s) => s.filter((a) => !no.has(a)));
  }, [asientos.data]);

  const cotizacionCuerpo = useMemo(
    () => ({ viajeId: id, pasajeros: pasajeros.map((p) => ({ edad: Number(p.edad || 30), tipoTarifa: p.tipoTarifa })), ...(promoAplicada ? { codigoPromo: promoAplicada } : {}) }),
    [id, pasajeros, promoAplicada],
  );
  const cotizacion = useQuery({ queryKey: ['cotizar', cotizacionCuerpo], queryFn: () => post('/reservas/cotizar', cotizacionCuerpo), enabled: !!viaje.data, retry: false });

  function alternar(a: string) {
    setSeleccion((s) => (s.includes(a) ? s.filter((x) => x !== a) : s.length >= cantidad ? [...s.slice(1), a] : [...s, a]));
  }

  async function reservar() {
    if (!usuario) return nav(`/ingresar?volver=${encodeURIComponent(`/viaje/${id}?pasajeros=${cantidad}`)}`);
    setError(null);
    setAlternativas([]);
    if (seleccion.length !== cantidad) return setError(`Seleccione ${cantidad} asiento(s) en el mapa`);
    for (const [i, p] of pasajeros.entries()) {
      if (p.nombre.trim().length < 3 || !/^[A-Za-z0-9-]{4,30}$/.test(p.documento) || p.edad === '' || !/^\+?\d{7,15}$/.test(p.telefonoEmergencia)) {
        return setError(`Complete correctamente los datos del pasajero ${i + 1} (nombre, documento, edad y teléfono de emergencia)`);
      }
    }
    setEnviando(true);
    try {
      const r = await post('/reservas', {
        viajeId: id,
        pasajeros: pasajeros.map((p, i) => ({ nombre: p.nombre, documento: p.documento, edad: Number(p.edad), telefonoEmergencia: p.telefonoEmergencia, asiento: seleccion[i], tipoTarifa: p.tipoTarifa })),
        ...(promoAplicada ? { codigoPromo: promoAplicada } : {}),
      });
      nav(`/pago/${r.idReserva}`);
    } catch (e) {
      setError(mensajeError(e));
      if (e instanceof ApiError && e.cuerpo?.alternativas) setAlternativas(e.cuerpo.alternativas);
      qc.invalidateQueries({ queryKey: ['asientos', id] });
    } finally {
      setEnviando(false);
    }
  }

  if (viaje.isLoading) return <Cargando />;
  if (viaje.isError) return <Aviso tono="peligro">{mensajeError(viaje.error)}</Aviso>;
  const v = viaje.data;
  const ind = indice.data?.indice;
  const estado = ESTADO_VIAJE[v.estado];
  const ventaAbierta = ['PROGRAMADO', 'RETRASADO', 'ABORDANDO'].includes(v.estado) && new Date(v.fechaHoraSalida).getTime() - Date.now() > 15 * 60_000 && !v.indiceSeguridad?.restringido;

  return (
    <div>
      <button onClick={() => nav(-1)} className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-tenue hover:text-tinta">
        <ArrowLeft className="size-4" /> Volver a resultados
      </button>
      <div className="grid gap-6 lg:grid-cols-[1fr_400px]">
        <div className="space-y-6">
          <Tarjeta>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Insignia tono={estado?.tono}>{estado?.texto}</Insignia>
                  {v.retrasoMin > 0 && <Insignia tono="ambar">Retraso {v.retrasoMin} min</Insignia>}
                </div>
                <h1 className="mt-2 text-3xl font-semibold">
                  {v.origen.comunidad} → {v.destino.comunidad}
                </h1>
                <p className="mt-1 text-tenue">
                  {fecha(v.fechaHoraSalida)} · sale {hora(v.fechaHoraSalida)} · llega aprox. {hora(v.fechaHoraArriboEstimada)} · {duracion(v.duracionMin)} · {Number(v.distanciaMillas).toFixed(1)} millas náuticas
                </p>
              </div>
              <div className="text-right">
                <div className="text-3xl font-extrabold text-marea">{cop(v.tarifaCop)}</div>
                <div className="text-xs text-tenue">Tarifa comunitaria {cop(v.tarifaComunitariaCop)}</div>
              </div>
            </div>
            <dl className="mt-5 grid gap-4 border-t border-borde pt-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-tenue">Empresa</dt>
                <dd className="mt-0.5 flex items-center gap-1.5 font-semibold">
                  <span className="size-2.5 rounded-full" style={{ background: v.empresa.color }} />
                  {v.empresa.razonSocial}
                </dd>
                {v.calificacionEmpresa && (
                  <dd className="mt-0.5 flex items-center gap-1 text-xs text-tenue">
                    <Star className="size-3 fill-ambar text-ambar" /> {v.calificacionEmpresa.promedio} · {v.calificacionEmpresa.total} opiniones
                  </dd>
                )}
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-tenue">Embarcación</dt>
                <dd className="mt-0.5 font-semibold">{v.embarcacion.nombre}</dd>
                <dd className="text-xs text-tenue">
                  {v.embarcacion.matricula} · {v.embarcacion.tipo.toLowerCase()} · {v.embarcacion.motores}×{Math.round(v.embarcacion.potenciaHp / v.embarcacion.motores)} HP · {v.capacidad} puestos
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-tenue">Capitán / patrón</dt>
                <dd className="mt-0.5 font-semibold">{v.capitan?.nombre}</dd>
                <dd className="text-xs text-tenue">
                  Licencia {v.capitan?.licencia} · {v.capitan?.aniosExperiencia} años de experiencia
                </dd>
              </div>
            </dl>
          </Tarjeta>

          <Tarjeta>
            <h2 className="text-xl font-semibold">Índice de seguridad del viaje</h2>
            {!ind ? (
              <Cargando />
            ) : (
              <div className="mt-4 grid items-center gap-6 sm:grid-cols-[auto_1fr]">
                <div className="mx-auto text-center">
                  <Medidor score={ind.score} semaforo={ind.semaforo} etiqueta={ind.clasificacion.replace('_', ' ')} />
                  <div className="mt-1 max-w-[180px] text-sm font-bold">{ind.recomendacion}</div>
                </div>
                <DesgloseIndice indice={ind} />
              </div>
            )}
            {ind?.advertencia && (
              <Aviso tono={ind.semaforo === 'ROJO' ? 'peligro' : 'ambar'} className="mt-4" titulo={ind.advertencia}>
                {ind.cambioFechaSinPenalidad && 'Puedes cambiar la fecha de tu viaje sin penalidad (reembolso del 100 %).'}
              </Aviso>
            )}
            {indice.data && (
              <p className="mt-3 text-xs text-tenue">
                Ponderación: clima 35 % · marea 25 % · historial 20 % · embarcación 20 %. Datos meteorológicos: {indice.data.clima.fuente}; marea {indice.data.marea.descripcion}.
              </p>
            )}
          </Tarjeta>

          <Tarjeta className="p-3">
            <MapaNautico className="h-[320px]" rutas={[{ id: v.codigoRuta, puntos: v.trazado }]} ajustarA={v.trazado} muelles={[{ idMuelle: 'o', nombre: v.origen.nombre, ...v.trazado[0] }, { idMuelle: 'd', nombre: v.destino.nombre, ...v.trazado[v.trazado.length - 1] }]} />
            <p className="px-2 pt-2 text-xs text-tenue">Corredor náutico autorizado de la ruta ({v.marAbierto ? 'cruza bocana abierta' : 'aguas protegidas'}).</p>
          </Tarjeta>

          {!!opiniones.data?.opiniones?.length && (
            <Tarjeta>
              <h2 className="text-xl font-semibold">Opiniones de pasajeros</h2>
              <ul className="mt-3 divide-y divide-borde">
                {opiniones.data.opiniones.slice(0, 5).map((o: any, i: number) => (
                  <li key={i} className="py-2.5 text-sm">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{o.nombre}</span>
                      <span className="text-ambar">{'★'.repeat(o.puntuacion)}</span>
                      <span className="text-xs text-tenue">{fecha(o.created_at)}</span>
                    </div>
                    {o.comentario && <p className="mt-0.5 text-tenue">{o.comentario}</p>}
                  </li>
                ))}
              </ul>
            </Tarjeta>
          )}
        </div>

        {/* Reserva */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <Tarjeta>
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold">Elige tus asientos</h2>
              <Selector value={cantidad} onChange={(e) => setCantidad(Number(e.target.value))} className="!w-auto !min-h-9 !py-1 text-sm" aria-label="Número de pasajeros">
                {Array.from({ length: 10 }, (_, i) => i + 1).map((k) => (
                  <option key={k} value={k}>
                    {k} pasajero{k > 1 ? 's' : ''}
                  </option>
                ))}
              </Selector>
            </div>
            {!ventaAbierta ? (
              <Aviso tono="ambar" className="mt-4" titulo="Venta en línea no disponible">
                {v.indiceSeguridad?.restringido ? 'La venta está suspendida por restricción de seguridad.' : 'Este viaje zarpa en menos de 15 minutos o ya no admite ventas: acércate a la taquilla del muelle.'}
              </Aviso>
            ) : asientos.data ? (
              <div className="mt-4">
                <MapaAsientos asientos={asientos.data.asientos} ocupados={asientos.data.ocupados} bloqueados={asientos.data.bloqueados} seleccion={seleccion} alternar={alternar} maximo={cantidad} />
                <p className="mt-2 text-center text-xs text-tenue">
                  {seleccion.length}/{cantidad} seleccionados {seleccion.length > 0 && `· ${seleccion.join(', ')}`} · {asientos.data.cuposDisponibles} cupos libres
                </p>
              </div>
            ) : (
              <Cargando />
            )}

            {ventaAbierta && (
              <div className="mt-5 space-y-4">
                {pasajeros.map((p, i) => (
                  <fieldset key={i} className="rounded-xl bg-tinta/[0.03] p-3 ring-1 ring-borde">
                    <legend className="px-1 text-xs font-bold uppercase tracking-wide text-tenue">
                      Pasajero {i + 1} {seleccion[i] && <span className="text-marea">· asiento {seleccion[i]}</span>}
                    </legend>
                    <div className="grid grid-cols-2 gap-2">
                      <Entrada className="col-span-2" placeholder="Nombre completo" value={p.nombre} onChange={(e) => setPasajeros((ps) => ps.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))} aria-label={`Nombre del pasajero ${i + 1}`} />
                      <Entrada placeholder="Cédula / TI / RC" value={p.documento} onChange={(e) => setPasajeros((ps) => ps.map((x, j) => (j === i ? { ...x, documento: e.target.value } : x)))} aria-label="Documento" />
                      <Entrada type="number" min={0} max={119} placeholder="Edad" value={p.edad} onChange={(e) => setPasajeros((ps) => ps.map((x, j) => (j === i ? { ...x, edad: e.target.value } : x)))} aria-label="Edad" />
                      <Entrada className="col-span-2" type="tel" placeholder="Teléfono de contacto de emergencia" value={p.telefonoEmergencia} onChange={(e) => setPasajeros((ps) => ps.map((x, j) => (j === i ? { ...x, telefonoEmergencia: e.target.value } : x)))} aria-label="Teléfono de emergencia" />
                      {comunitarioVerificado && (
                        <Selector className="col-span-2" value={p.tipoTarifa} onChange={(e) => setPasajeros((ps) => ps.map((x, j) => (j === i ? { ...x, tipoTarifa: e.target.value as Pasajero['tipoTarifa'] } : x)))} aria-label="Tarifa">
                          <option value="COMUNITARIO">Tarifa comunitaria</option>
                          <option value="TURISTA">Tarifa general</option>
                        </Selector>
                      )}
                    </div>
                    {p.edad !== '' && Number(p.edad) < 2 && <p className="mt-1.5 text-xs text-tenue">RN-04: menor de 2 años — se registra con la tarifa del seguro fluvial.</p>}
                  </fieldset>
                ))}

                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Tag className="absolute top-3.5 left-3 size-4 text-tenue" />
                    <Entrada className="!pl-9 uppercase" placeholder="Código promocional" value={promo} onChange={(e) => setPromo(e.target.value.toUpperCase())} aria-label="Código promocional" />
                  </div>
                  <Boton variante="suave" onClick={() => setPromoAplicada(promo.trim())} disabled={!promo.trim()}>
                    Aplicar
                  </Boton>
                </div>

                {/* RF19: resumen antes del pago */}
                <div className="rounded-xl bg-crema p-4 text-sm ring-1 ring-borde">
                  {cotizacion.isError ? (
                    <p className="text-peligro">{mensajeError(cotizacion.error)}</p>
                  ) : cotizacion.data ? (
                    <>
                      {cotizacion.data.lineas.map((l: any, i: number) => (
                        <div key={i} className="flex justify-between py-0.5 text-tenue">
                          <span>
                            Pasajero {i + 1} · {l.tipoTarifa === 'INFANTE' ? 'seguro fluvial (menor de 2 años)' : l.tipoTarifa.toLowerCase()}
                          </span>
                          <span className="font-semibold text-tinta">{cop(l.valor)}</span>
                        </div>
                      ))}
                      {cotizacion.data.tasaMuelle > 0 && (
                        <div className="flex justify-between py-0.5 text-tenue">
                          <span>Tasa de uso de muelle</span>
                          <span className="font-semibold text-tinta">{cop(cotizacion.data.tasaMuelle)}</span>
                        </div>
                      )}
                      {cotizacion.data.descuento > 0 && (
                        <div className="flex justify-between py-0.5 text-exito">
                          <span>Descuento {cotizacion.data.promo?.codigo}</span>
                          <span className="font-semibold">−{cop(cotizacion.data.descuento)}</span>
                        </div>
                      )}
                      <div className="mt-2 flex items-end justify-between border-t border-borde pt-2">
                        <span className="text-xs font-semibold uppercase tracking-wide text-tenue">Total a pagar</span>
                        <span className="text-2xl font-extrabold text-marea">{cop(cotizacion.data.total)}</span>
                      </div>
                    </>
                  ) : (
                    <div className="h-16 animate-pulse rounded bg-tinta/5" />
                  )}
                </div>

                {error && (
                  <Aviso tono="peligro" titulo={error}>
                    {alternativas.length > 0 && (
                      <div className="mt-2 space-y-1">
                        <div className="font-semibold">Siguientes lanchas disponibles:</div>
                        {alternativas.map((a) => (
                          <Link key={a.idViaje} to={`/viaje/${a.idViaje}?pasajeros=${cantidad}`} className="block underline">
                            {fecha(a.fechaHoraSalida)} {hora(a.fechaHoraSalida)} · {a.empresa} · {a.cuposDisponibles} cupos
                          </Link>
                        ))}
                      </div>
                    )}
                  </Aviso>
                )}
                {indice.data?.indice?.score < 55 && (
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-peligro">
                    <AlertTriangle className="size-4" /> Viaje no recomendado por condiciones de seguridad.
                  </p>
                )}
                <Boton variante="acento" grande className="w-full" onClick={reservar} cargando={enviando} disabled={seleccion.length !== cantidad}>
                  {usuario ? (
                    <>
                      <Lock className="size-4" /> Reservar y continuar al pago
                    </>
                  ) : (
                    'Ingresa para reservar'
                  )}
                </Boton>
                <p className="flex items-center justify-center gap-1.5 text-center text-xs text-tenue">
                  <Ship className="size-3.5" /> Bloqueamos tus asientos 10 minutos mientras pagas. Cancelación gratuita hasta 24 h antes.
                </p>
              </div>
            )}
          </Tarjeta>
        </aside>
      </div>
    </div>
  );
}
