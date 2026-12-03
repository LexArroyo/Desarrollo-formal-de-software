import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPinned, QrCode, Star, Ticket, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { avisar } from '../components/Layout';
import { Aviso, Boton, Cargando, Encabezado, Insignia, Modal, Pestanas, Tarjeta, Texto, Vacio } from '../components/ui';
import { get, mensajeError, post } from '../lib/api';
import { cop, ESTADO_PAGO, ESTADO_VIAJE, fecha, hora, METODOS_PAGO } from '../lib/formato';
import { tiquetesLocales } from '../lib/offline';
import { useEventoSocket } from '../lib/socket';

export default function MisViajes() {
  const qc = useQueryClient();
  const [filtro, setFiltro] = useState<'activas' | 'historial'>('activas');
  const [cancelar, setCancelar] = useState<any>(null);
  const [calificar, setCalificar] = useState<any>(null);
  const [locales, setLocales] = useState<any[] | null>(null);
  const lista = useQuery({ queryKey: ['mis-reservas', filtro], queryFn: () => get<any[]>(`/reservas/mias?filtro=${filtro}`) });

  // copia local para mostrar los tiquetes sin conexión (Offline-First)
  useEffect(() => {
    if (filtro === 'activas' && lista.data) tiquetesLocales.guardar(lista.data).catch(() => undefined);
    if (lista.isError) tiquetesLocales.todos().then(setLocales).catch(() => setLocales([]));
  }, [lista.data, lista.isError, filtro]);
  useEventoSocket('notificacion', () => qc.invalidateQueries({ queryKey: ['mis-reservas'] }));

  const datos = lista.data ?? (lista.isError ? locales : null);

  return (
    <div>
      <Encabezado antetitulo="Mis viajes" titulo="Tiquetes e historial">
        Consulta tus reservas, muestra el código QR al abordar, sigue la lancha y califica el servicio.
      </Encabezado>
      <Pestanas
        valor={filtro}
        cambiar={setFiltro}
        opciones={[
          { id: 'activas', texto: 'Próximos viajes', icono: <Ticket className="size-4" /> },
          { id: 'historial', texto: 'Historial', icono: <Star className="size-4" /> },
        ]}
        className="mb-5 w-fit"
      />
      {lista.isError && <Aviso tono="ambar" className="mb-4" titulo="Sin conexión">Mostrando la copia de tus tiquetes guardada en este dispositivo.</Aviso>}
      {lista.isLoading ? (
        <Cargando />
      ) : !datos?.length ? (
        <Tarjeta>
          <Vacio icono={<Ticket className="size-5" />} titulo={filtro === 'activas' ? 'No tienes viajes próximos' : 'Aún no tienes historial'}>
            <Link to="/" className="font-semibold text-marea underline">
              Busca tu próxima lancha
            </Link>
          </Vacio>
        </Tarjeta>
      ) : (
        <ul className="space-y-4">
          {datos.map((r: any) => {
            const ev = ESTADO_VIAJE[r.viaje.estado];
            const ep = ESTADO_PAGO[r.estadoPago];
            const enAgua = ['ABORDANDO', 'EN_NAVEGACION', 'EN_EMERGENCIA'].includes(r.viaje.estado);
            const cancelable = ['APROBADO', 'PENDIENTE'].includes(r.estadoPago) && ['PROGRAMADO', 'RETRASADO'].includes(r.viaje.estado);
            const calificable = ['ARRIBADO', 'FINALIZADO'].includes(r.viaje.estado) && r.estadoPago === 'APROBADO' && !r.calificado;
            return (
              <li key={r.idReserva}>
                <Tarjeta>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap gap-2">
                        <Insignia tono={ev?.tono}>{ev?.texto}</Insignia>
                        <Insignia tono={ep?.tono}>{ep?.texto}</Insignia>
                        {r.viaje.retrasoMin > 0 && <Insignia tono="ambar">+{r.viaje.retrasoMin} min</Insignia>}
                      </div>
                      <h2 className="mt-2 text-xl font-semibold">
                        {r.viaje.origen?.comunidad} → {r.viaje.destino?.comunidad}
                      </h2>
                      <p className="text-sm text-tenue">
                        {fecha(r.viaje.fechaHoraSalida)} · {hora(r.viaje.fechaHoraSalida)} · {r.viaje.empresa?.razonSocial} · {r.viaje.embarcacion?.nombre} · Reserva {r.codigo}
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="text-xl font-extrabold">{cop(r.totalPagar)}</div>
                      <div className="text-xs text-tenue">{METODOS_PAGO[r.metodoPago] ?? 'Sin método'}</div>
                      {r.montoReembolsado > 0 && <div className="text-xs font-semibold text-marea">Reembolsado {cop(r.montoReembolsado)}</div>}
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {r.tiquetes
                      .filter((t: any) => ['PAGADO', 'ABORDADO', 'RESERVADO'].includes(t.estado) || filtro === 'historial')
                      .map((t: any) => (
                        <Link key={t.idTiquete} to={`/tiquete/${t.idTiquete}`} className="flex items-center gap-2 rounded-xl bg-tinta/5 px-3 py-2 text-sm hover:bg-marea-suave">
                          <QrCode className="size-4 text-marea" />
                          <span>
                            <b>{t.asiento}</b> · {t.nombrePasajero.split(' ')[0]}
                          </span>
                          <span className="text-[10px] font-bold uppercase text-tenue">{t.estado.toLowerCase()}</span>
                        </Link>
                      ))}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-borde pt-4">
                    {r.estadoPago === 'PENDIENTE' && (
                      <Link to={`/pago/${r.idReserva}`}>
                        <Boton variante="acento">{r.metodoPago ? 'Ver referencia de pago' : 'Completar pago'}</Boton>
                      </Link>
                    )}
                    {enAgua && (
                      <Link to={`/seguimiento/${r.viaje.idViaje}`}>
                        <Boton>
                          <MapPinned className="size-4" /> Sigue tu embarcación
                        </Boton>
                      </Link>
                    )}
                    {cancelable && (
                      <Boton variante="suave" onClick={() => setCancelar(r)}>
                        <XCircle className="size-4" /> Cancelar reserva
                      </Boton>
                    )}
                    {calificable && (
                      <Boton variante="acento" onClick={() => setCalificar(r)}>
                        <Star className="size-4" /> Calificar el servicio
                      </Boton>
                    )}
                    {r.calificado && <span className="self-center text-xs text-tenue">✓ Ya calificaste este viaje</span>}
                  </div>
                </Tarjeta>
              </li>
            );
          })}
        </ul>
      )}
      {cancelar && <ModalCancelar reserva={cancelar} cerrar={() => setCancelar(null)} alTerminar={() => qc.invalidateQueries({ queryKey: ['mis-reservas'] })} />}
      {calificar && <ModalCalificar reserva={calificar} cerrar={() => setCalificar(null)} alTerminar={() => qc.invalidateQueries({ queryKey: ['mis-reservas'] })} />}
    </div>
  );
}

function ModalCancelar({ reserva, cerrar, alTerminar }: { reserva: any; cerrar: () => void; alTerminar: () => void }) {
  const politica = useQuery({ queryKey: ['politica', reserva.idReserva], queryFn: () => get(`/reservas/${reserva.idReserva}/politica-cancelacion`) });
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function confirmar() {
    setCargando(true);
    try {
      const r = await post(`/reservas/${reserva.idReserva}/cancelar`, {});
      avisar(r.politica.montoReembolso > 0 ? `Reserva cancelada. Reembolso de ${cop(r.politica.montoReembolso)} en proceso.` : 'Reserva cancelada.', 'exito');
      alTerminar();
      cerrar();
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(false);
    }
  }
  const p = politica.data;
  return (
    <Modal abierto cerrar={cerrar} titulo={`Cancelar reserva ${reserva.codigo}`}>
      {!p ? (
        <Cargando />
      ) : (
        <div className="space-y-4">
          <Aviso tono={p.permitido ? (p.porcentaje === 100 ? 'exito' : 'ambar') : 'peligro'} titulo={p.permitido ? `Reembolso: ${cop(p.montoReembolso)} (${p.porcentaje} %)` : 'No es posible cancelar'}>
            {p.motivo}
          </Aviso>
          <p className="text-sm text-tenue">Política: 100 % hasta 24 h antes · 50 % entre 24 y 3 h · sin reembolso a menos de 3 h. Si el Índice de Seguridad indica viaje no recomendado o hay restricción, el reembolso es total.</p>
          {error && <Aviso tono="peligro">{error}</Aviso>}
          <div className="flex justify-end gap-2">
            <Boton variante="suave" onClick={cerrar}>
              Volver
            </Boton>
            <Boton variante="peligro" onClick={confirmar} cargando={cargando} disabled={!p.permitido}>
              Confirmar cancelación
            </Boton>
          </div>
        </div>
      )}
    </Modal>
  );
}

function ModalCalificar({ reserva, cerrar, alTerminar }: { reserva: any; cerrar: () => void; alTerminar: () => void }) {
  const [puntuacion, setPuntuacion] = useState(5);
  const [comentario, setComentario] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function enviar() {
    setCargando(true);
    try {
      await post(`/viajes/${reserva.viaje.idViaje}/calificaciones`, { puntuacion, comentario: comentario || undefined });
      avisar('¡Gracias por tu opinión!', 'exito');
      alTerminar();
      cerrar();
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(false);
    }
  }
  return (
    <Modal abierto cerrar={cerrar} titulo="¿Cómo estuvo tu viaje?">
      <p className="text-sm text-tenue">
        {reserva.viaje.origen?.comunidad} → {reserva.viaje.destino?.comunidad} con {reserva.viaje.empresa?.razonSocial}
      </p>
      <div className="my-4 flex justify-center gap-1" role="radiogroup" aria-label="Puntuación">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} role="radio" aria-checked={puntuacion === n} onClick={() => setPuntuacion(n)} aria-label={`${n} estrellas`}>
            <Star className={`size-9 ${n <= puntuacion ? 'fill-ambar text-ambar' : 'text-tinta/20'}`} />
          </button>
        ))}
      </div>
      <Texto rows={3} placeholder="Cuéntanos sobre la puntualidad, la seguridad y la atención (opcional)" value={comentario} onChange={(e) => setComentario(e.target.value)} maxLength={500} />
      {error && <Aviso tono="peligro" className="mt-3">{error}</Aviso>}
      <Boton className="mt-4 w-full" onClick={enviar} cargando={cargando}>
        Enviar calificación
      </Boton>
    </Modal>
  );
}
