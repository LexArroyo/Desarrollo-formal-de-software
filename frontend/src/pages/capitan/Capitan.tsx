import { useQuery } from '@tanstack/react-query';
import { Anchor, ChevronRight, LifeBuoy, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChipIndice } from '../../components/Indice';
import { Aviso, Cargando, Encabezado, Insignia, Tarjeta, Vacio } from '../../components/ui';
import { get } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { duracion, ESTADO_VIAJE, fecha, hora } from '../../lib/formato';
import { useEventoSocket } from '../../lib/socket';

/** Terminal móvil del capitán: viajes asignados de hoy y próximos. */
export default function Capitan() {
  const { usuario } = useAuth();
  const viajes = useQuery({ queryKey: ['capitan-viajes'], queryFn: () => get<any[]>('/viajes/capitan/mios'), refetchInterval: 30_000 });
  const [auxilio, setAuxilio] = useState<any>(null);
  useEventoSocket('sos:cercano', (e: any) => setAuxilio(e));

  return (
    <div>
      <Encabezado antetitulo="Terminal del capitán" titulo={`Buen viaje, ${usuario?.nombreCompleto.split(' ')[0]}`}>
        Licencia {usuario?.licenciaDimar} · {usuario?.empresa?.razonSocial}. Abre el viaje para escanear tiquetes, transmitir la posición o activar el SOS.
      </Encabezado>
      {auxilio && (
        <Aviso tono="peligro" className="mb-5" titulo={`Auxilio náutico: ${auxilio.viaje?.nombreLancha ?? 'embarcación'} reporta ${auxilio.tipoAlerta}`}>
          A menos de {auxilio.radioMillas} millas. Posición {auxilio.lat?.toFixed(4)}, {auxilio.lng?.toFixed(4)} ·{' '}
          <a className="underline" href={auxilio.enlaceMapa} target="_blank" rel="noreferrer">
            ver en el mapa
          </a>
        </Aviso>
      )}
      {viajes.isLoading ? (
        <Cargando />
      ) : !viajes.data?.length ? (
        <Tarjeta>
          <Vacio icono={<Anchor className="size-5" />} titulo="No tienes viajes asignados">
            Tu cooperativa te asignará los zarpes desde el portal del operador.
          </Vacio>
        </Tarjeta>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {viajes.data.map((v) => {
            const e = ESTADO_VIAJE[v.estado];
            const activo = ['ABORDANDO', 'EN_NAVEGACION', 'EN_EMERGENCIA'].includes(v.estado);
            return (
              <li key={v.idViaje}>
                <Link to={`/capitan/viaje/${v.idViaje}`} className={`tarjeta block p-5 transition hover:ring-2 hover:ring-marea ${activo ? 'ring-2 ring-ambar' : ''}`}>
                  <div className="flex items-center justify-between gap-2">
                    <Insignia tono={e?.tono}>{e?.texto}</Insignia>
                    <ChipIndice score={v.indiceSeguridad.score} />
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-3">
                    <div>
                      <div className="text-4xl font-extrabold tabular-nums">{hora(v.fechaHoraSalida)}</div>
                      <div className="text-sm text-tenue">{fecha(v.fechaHoraSalida)}</div>
                    </div>
                    <ChevronRight className="size-8 text-marea" />
                  </div>
                  <div className="mt-2 text-xl font-bold">
                    {v.origen.comunidad} → {v.destino.comunidad}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-tenue">
                    <span className="flex items-center gap-1">
                      <LifeBuoy className="size-4" /> {v.embarcacion.nombre}
                    </span>
                    <span className="flex items-center gap-1">
                      <Users className="size-4" /> {v.capacidad - v.cuposDisponibles} reservas · {v.abordados} a bordo
                    </span>
                    <span>{duracion(v.duracionMin)}</span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
