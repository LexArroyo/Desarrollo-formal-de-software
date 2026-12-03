import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, Building2, CheckCircle2, Clock, CreditCard, Smartphone, Store, XCircle } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Aviso, Boton, Campo, Cargando, Entrada, Insignia, Selector, Tarjeta, cx } from '../components/ui';
import { get, mensajeError, post } from '../lib/api';
import { cop, ESTADO_PAGO, fecha, hora } from '../lib/formato';
import { uuid } from '../lib/uuid';

type Metodo = 'NEQUI' | 'DAVIPLATA' | 'PSE' | 'TARJETA' | 'EFECTY' | 'TAQUILLA';
const METODOS: { id: Metodo; nombre: string; detalle: string; icono: ReactNode }[] = [
  { id: 'NEQUI', nombre: 'Nequi', detalle: 'Aprueba la notificación en tu celular', icono: <Smartphone className="size-5" /> },
  { id: 'DAVIPLATA', nombre: 'Daviplata', detalle: 'Pago desde tu billetera Daviplata', icono: <Smartphone className="size-5" /> },
  { id: 'PSE', nombre: 'PSE', detalle: 'Débito desde tu cuenta bancaria', icono: <Building2 className="size-5" /> },
  { id: 'TARJETA', nombre: 'Tarjeta débito o crédito', detalle: 'Procesada por la pasarela; no guardamos tus datos', icono: <CreditCard className="size-5" /> },
  { id: 'EFECTY', nombre: 'Efecty', detalle: 'Te damos una referencia y pagas en efectivo', icono: <Banknote className="size-5" /> },
  { id: 'TAQUILLA', nombre: 'Pagar en taquilla del muelle', detalle: 'Reserva ahora y paga en efectivo antes de abordar', icono: <Store className="size-5" /> },
];
const BANCOS = ['Bancolombia', 'Banco de Bogotá', 'Davivienda', 'BBVA', 'Banco de Occidente', 'Banco Popular', 'Banco Agrario', 'Nu Colombia'];

function useCuentaRegresiva(hasta?: string | null) {
  const [ahora, setAhora] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!hasta) return null;
  return Math.max(0, Math.floor((new Date(hasta).getTime() - ahora) / 1000));
}

export default function Pago() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const reserva = useQuery({ queryKey: ['reserva', id], queryFn: () => get(`/reservas/${id}`) });
  const [metodo, setMetodo] = useState<Metodo>('NEQUI');
  const [telefono, setTelefono] = useState('');
  const [banco, setBanco] = useState(BANCOS[0]);
  const [tarjeta, setTarjeta] = useState({ numero: '', vence: '', cvv: '', titular: '' });
  const [simularRechazo, setSimularRechazo] = useState(false);
  const [procesando, setProcesando] = useState(false);
  const [resultado, setResultado] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const clave = useMemo(() => uuid(), [metodo]); // una clave de idempotencia por intento
  const r = reserva.data;
  const segundos = useCuentaRegresiva(r?.estadoPago === 'PENDIENTE' && !r?.metodoPago ? r?.expiraAt : null);

  useEffect(() => {
    if (r?.telefonoContacto && !telefono) setTelefono(r.telefonoContacto);
  }, [r, telefono]);

  async function pagar() {
    setError(null);
    let tokenPago: string | undefined;
    if (metodo === 'TARJETA') {
      // Simulación del formulario alojado de la pasarela: el número de tarjeta NUNCA se envía al backend (RNF07)
      if (!/^\d{13,19}$/.test(tarjeta.numero.replace(/\s/g, '')) || !/^\d{2}\/\d{2}$/.test(tarjeta.vence) || !/^\d{3,4}$/.test(tarjeta.cvv)) return setError('Datos de tarjeta incompletos');
      tokenPago = `tok_sandbox_${uuid().slice(0, 12)}`;
    }
    if ((metodo === 'NEQUI' || metodo === 'DAVIPLATA') && !/^3\d{9}$/.test(telefono)) return setError('Ingrese un celular de 10 dígitos que empiece por 3');
    setProcesando(true);
    try {
      const res = await post(
        `/reservas/${id}/pagar`,
        { metodo, ...(metodo === 'NEQUI' || metodo === 'DAVIPLATA' ? { telefono } : {}), ...(metodo === 'PSE' ? { banco } : {}), ...(tokenPago ? { tokenPago } : {}), ...(simularRechazo ? { simularResultado: 'RECHAZADO' } : {}) },
        { 'Idempotency-Key': clave },
      );
      setResultado(res);
      qc.invalidateQueries({ queryKey: ['reserva', id] });
      qc.invalidateQueries({ queryKey: ['mis-reservas'] });
    } catch (e) {
      setError(mensajeError(e));
      qc.invalidateQueries({ queryKey: ['reserva', id] });
    } finally {
      setProcesando(false);
    }
  }

  if (reserva.isLoading) return <Cargando />;
  if (reserva.isError) return <Aviso tono="peligro">{mensajeError(reserva.error)}</Aviso>;

  const estado = resultado?.reserva?.estadoPago ?? r.estadoPago;
  const vencida = segundos === 0 || estado === 'EXPIRADO';

  if (resultado?.resultado === 'APROBADO' || (estado === 'APROBADO' && !resultado)) {
    const datos = resultado?.reserva ?? r;
    return (
      <div className="mx-auto max-w-xl py-6 text-center">
        <CheckCircle2 className="mx-auto size-16 text-exito" />
        <h1 className="mt-4 text-3xl font-semibold">¡Compra confirmada!</h1>
        <p className="mt-2 text-tenue">
          Reserva <b className="text-tinta">{datos.codigo}</b> · {datos.viaje.origen?.comunidad} → {datos.viaje.destino?.comunidad} · {fecha(datos.viaje.fechaHoraSalida)} {hora(datos.viaje.fechaHoraSalida)}
        </p>
        <p className="mt-1 text-sm text-tenue">Enviamos el comprobante a tu correo y por SMS. Tus tiquetes QR quedan guardados en este dispositivo para usarlos sin conexión.</p>
        <div className="mt-6 grid gap-3">
          {datos.tiquetes.map((t: any) => (
            <Link key={t.idTiquete} to={`/tiquete/${t.idTiquete}`} className="tarjeta flex items-center justify-between p-4 text-left hover:ring-2 hover:ring-marea/40">
              <span>
                <span className="block font-bold">{t.nombrePasajero}</span>
                <span className="text-sm text-tenue">
                  Asiento {t.asiento} · {t.tipoTarifa.toLowerCase()}
                </span>
              </span>
              <span className="font-bold text-marea">Ver QR →</span>
            </Link>
          ))}
        </div>
        <Boton className="mt-6" onClick={() => nav('/mis-viajes')}>
          Ir a mis viajes
        </Boton>
      </div>
    );
  }

  if (resultado?.resultado === 'PENDIENTE' || (estado === 'PENDIENTE' && r.metodoPago)) {
    const datos = resultado?.reserva ?? r;
    return (
      <div className="mx-auto max-w-xl py-6">
        <Tarjeta className="text-center">
          <Clock className="mx-auto size-14 text-ambar" />
          <h1 className="mt-3 text-2xl font-semibold">Reserva pendiente de pago</h1>
          <p className="mt-2 text-tenue">{datos.metodoPago === 'EFECTY' ? 'Acércate a cualquier punto Efecty con esta referencia y paga en efectivo.' : 'Paga en la caja del muelle de salida al menos 45 minutos antes de zarpar.'}</p>
          <div className="mt-5 rounded-xl bg-marea-suave p-5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-marea-oscura">{datos.metodoPago === 'EFECTY' ? 'Referencia Efecty' : 'Código para la taquilla'}</div>
            <div className="mt-1 font-mono text-3xl font-extrabold tracking-[0.15em] text-marea-oscura">{datos.metodoPago === 'EFECTY' ? datos.referenciaPago : datos.codigo}</div>
            <div className="mt-2 text-sm">
              Total <b>{cop(datos.totalPagar)}</b> · vence {fecha(datos.expiraAt)} {hora(datos.expiraAt)}
            </div>
          </div>
          <p className="mt-4 text-xs text-tenue">Tus asientos quedan reservados hasta el vencimiento. Al confirmarse el pago recibirás tus tiquetes QR.</p>
          <Boton className="mt-5" variante="suave" onClick={() => nav('/mis-viajes')}>
            Ir a mis viajes
          </Boton>
        </Tarjeta>
      </div>
    );
  }

  if (resultado?.resultado === 'RECHAZADO' || estado === 'RECHAZADO' || vencida || ['CANCELADO', 'EXPIRADO'].includes(estado)) {
    return (
      <div className="mx-auto max-w-xl py-6 text-center">
        <XCircle className="mx-auto size-16 text-peligro" />
        <h1 className="mt-4 text-3xl font-semibold">{vencida ? 'El tiempo para pagar venció' : estado === 'RECHAZADO' ? 'Pago rechazado' : ESTADO_PAGO[estado]?.texto}</h1>
        <p className="mt-2 text-tenue">{resultado?.mensaje ?? 'Los cupos bloqueados fueron liberados.'} Puedes intentarlo de nuevo.</p>
        <Boton className="mt-6" onClick={() => nav(`/viaje/${r.viaje.idViaje}?pasajeros=${r.cantPasajeros}`)}>
          Reintentar con este viaje
        </Boton>
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div>
        <h1 className="text-3xl font-semibold">¿Cómo quieres pagar?</h1>
        {segundos !== null && (
          <div className={cx('mt-3 inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold', segundos < 120 ? 'bg-peligro-suave text-peligro' : 'bg-ambar-suave text-[oklch(0.45_0.1_60)]')}>
            <Clock className="size-4" /> Tus asientos están bloqueados por {Math.floor(segundos / 60)}:{String(segundos % 60).padStart(2, '0')}
          </div>
        )}
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {METODOS.map((m) => (
            <button key={m.id} onClick={() => setMetodo(m.id)} aria-pressed={metodo === m.id} className={cx('tarjeta flex items-start gap-3 p-4 text-left transition', metodo === m.id ? 'ring-2 ring-marea' : 'hover:ring-1 hover:ring-marea/40')}>
              <span className={cx('grid size-10 shrink-0 place-items-center rounded-xl', metodo === m.id ? 'bg-marea text-white' : 'bg-marea-suave text-marea')}>{m.icono}</span>
              <span>
                <span className="block font-bold">{m.nombre}</span>
                <span className="block text-xs text-tenue">{m.detalle}</span>
              </span>
            </button>
          ))}
        </div>

        <Tarjeta className="mt-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Pasarela de pagos</h2>
            <Insignia tono="ambar">Entorno de pruebas (sandbox)</Insignia>
          </div>
          {(metodo === 'NEQUI' || metodo === 'DAVIPLATA') && (
            <Campo etiqueta={`Celular ${metodo === 'NEQUI' ? 'Nequi' : 'Daviplata'}`}>
              <Entrada inputMode="numeric" value={telefono} onChange={(e) => setTelefono(e.target.value.replace(/\D/g, ''))} maxLength={10} placeholder="3151234567" />
            </Campo>
          )}
          {metodo === 'PSE' && (
            <Campo etiqueta="Banco">
              <Selector value={banco} onChange={(e) => setBanco(e.target.value)}>
                {BANCOS.map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </Selector>
            </Campo>
          )}
          {metodo === 'TARJETA' && (
            <div className="grid grid-cols-2 gap-3">
              <Campo etiqueta="Número de tarjeta" className="col-span-2">
                <Entrada inputMode="numeric" autoComplete="cc-number" value={tarjeta.numero} onChange={(e) => setTarjeta({ ...tarjeta, numero: e.target.value })} placeholder="4242 4242 4242 4242" />
              </Campo>
              <Campo etiqueta="Vence (MM/AA)">
                <Entrada autoComplete="cc-exp" value={tarjeta.vence} onChange={(e) => setTarjeta({ ...tarjeta, vence: e.target.value })} placeholder="12/28" />
              </Campo>
              <Campo etiqueta="CVV">
                <Entrada inputMode="numeric" autoComplete="cc-csc" value={tarjeta.cvv} onChange={(e) => setTarjeta({ ...tarjeta, cvv: e.target.value })} placeholder="123" />
              </Campo>
              <p className="col-span-2 text-xs text-tenue">Los datos de la tarjeta se tokenizan en la pasarela; Ruta Segura sólo recibe un token (RNF07).</p>
            </div>
          )}
          {(metodo === 'EFECTY' || metodo === 'TAQUILLA') && <p className="text-sm text-tenue">{metodo === 'EFECTY' ? 'Disponible hasta 3 horas antes de la salida. La reserva vence 2 horas antes del zarpe si no se paga.' : 'Disponible hasta 1 hora antes de la salida. Paga al menos 45 minutos antes del zarpe.'}</p>}
          {!['EFECTY', 'TAQUILLA'].includes(metodo) && (
            <label className="mt-4 flex items-center gap-2 text-xs text-tenue">
              <input type="checkbox" checked={simularRechazo} onChange={(e) => setSimularRechazo(e.target.checked)} /> Simular rechazo de la entidad financiera (prueba del flujo 5a)
            </label>
          )}
          {error && <Aviso tono="peligro" className="mt-3">{error}</Aviso>}
          <Boton variante="acento" grande className="mt-4 w-full" onClick={pagar} cargando={procesando}>
            {['EFECTY', 'TAQUILLA'].includes(metodo) ? 'Generar referencia de pago' : `Pagar ${cop(r.totalPagar)}`}
          </Boton>
        </Tarjeta>
      </div>

      <aside>
        <Tarjeta>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-tenue">Resumen de la reserva · {r.codigo}</div>
          <h2 className="mt-1 text-xl font-semibold">
            {r.viaje.origen?.comunidad} → {r.viaje.destino?.comunidad}
          </h2>
          <p className="text-sm text-tenue">
            {fecha(r.viaje.fechaHoraSalida)} · {hora(r.viaje.fechaHoraSalida)} · {r.viaje.empresa?.razonSocial} · {r.viaje.embarcacion?.nombre}
          </p>
          <ul className="mt-4 divide-y divide-borde text-sm">
            {r.tiquetes.map((t: any) => (
              <li key={t.idTiquete} className="flex justify-between py-2">
                <span>
                  <b>{t.asiento}</b> · {t.nombrePasajero}
                  <span className="block text-xs text-tenue">
                    {t.documento} · {t.edad} años · {t.tipoTarifa.toLowerCase()}
                  </span>
                </span>
                <span className="font-semibold">{cop(t.valor)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-2 space-y-1 border-t border-borde pt-3 text-sm">
            <div className="flex justify-between text-tenue">
              <span>Subtotal</span>
              <span>{cop(r.subtotal)}</span>
            </div>
            {r.tasaMuelle > 0 && (
              <div className="flex justify-between text-tenue">
                <span>Tasa de uso de muelle</span>
                <span>{cop(r.tasaMuelle)}</span>
              </div>
            )}
            {r.descuento > 0 && (
              <div className="flex justify-between text-exito">
                <span>Descuento {r.codigoPromo}</span>
                <span>−{cop(r.descuento)}</span>
              </div>
            )}
            <div className="flex items-end justify-between pt-2">
              <span className="font-semibold">Total</span>
              <span className="text-2xl font-extrabold text-marea">{cop(r.totalPagar)}</span>
            </div>
          </div>
        </Tarjeta>
      </aside>
    </div>
  );
}
