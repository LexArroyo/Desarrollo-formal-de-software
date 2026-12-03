import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, CreditCard, ShieldAlert, Ship, Siren, User } from 'lucide-react';
import { Boton, Cargando, Encabezado, Tarjeta, Vacio, cx } from '../components/ui';
import { get, patch, post } from '../lib/api';
import { fechaHora } from '../lib/formato';
import { useEventoSocket } from '../lib/socket';

const ICONOS: Record<string, React.ReactNode> = {
  VIAJE: <Ship className="size-4" />,
  COMPRA: <CreditCard className="size-4" />,
  PAGO: <CreditCard className="size-4" />,
  REEMBOLSO: <CreditCard className="size-4" />,
  SEGURIDAD: <ShieldAlert className="size-4" />,
  SOS: <Siren className="size-4" />,
  CUENTA: <User className="size-4" />,
};

/** RF33: centro de notificaciones (retrasos, cancelaciones, llegada, compras, seguridad). */
export default function Notificaciones() {
  const qc = useQueryClient();
  const lista = useQuery({ queryKey: ['notificaciones'], queryFn: () => get<any[]>('/notificaciones?limite=100') });
  useEventoSocket('notificacion', () => qc.invalidateQueries({ queryKey: ['notificaciones'] }));

  return (
    <div className="mx-auto max-w-3xl">
      <Encabezado
        antetitulo="Centro de mensajes"
        titulo="Notificaciones"
        acciones={
          <Boton variante="suave" onClick={async () => { await post('/notificaciones/leer-todas'); qc.invalidateQueries({ queryKey: ['notificaciones'] }); }}>
            <CheckCheck className="size-4" /> Marcar todas como leídas
          </Boton>
        }
      />
      {lista.isLoading ? (
        <Cargando />
      ) : !lista.data?.length ? (
        <Tarjeta>
          <Vacio icono={<Bell className="size-5" />} titulo="Sin notificaciones">Aquí verás los cambios de estado de tus viajes, confirmaciones de compra y alertas de seguridad.</Vacio>
        </Tarjeta>
      ) : (
        <ul className="space-y-2">
          {lista.data.map((n) => (
            <li key={n.id}>
              <button
                className={cx('tarjeta flex w-full items-start gap-3 p-4 text-left', !n.leida && 'ring-2 ring-marea/40')}
                onClick={async () => {
                  if (!n.leida) {
                    await patch(`/notificaciones/${n.id}/leida`);
                    qc.invalidateQueries({ queryKey: ['notificaciones'] });
                  }
                }}
              >
                <span className={cx('grid size-9 shrink-0 place-items-center rounded-lg', n.tipo === 'SOS' || n.tipo === 'SEGURIDAD' ? 'bg-peligro-suave text-peligro' : 'bg-marea-suave text-marea')}>{ICONOS[n.tipo] ?? <Bell className="size-4" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-bold">{n.titulo}</span>
                    <span className="shrink-0 text-xs text-tenue">{fechaHora(n.createdAt)}</span>
                  </span>
                  <span className="mt-0.5 block text-sm text-tenue">{n.mensaje}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
