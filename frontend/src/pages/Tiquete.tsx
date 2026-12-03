import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Download, MapPinned, Printer, RefreshCw, ShieldCheck, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { descargarTiquetePng, QrTiquete } from '../components/QrTiquete';
import { Aviso, Boton, Cargando, Insignia, Tarjeta } from '../components/ui';
import { get } from '../lib/api';
import { ESTADO_VIAJE, fecha, fechaHora, hora } from '../lib/formato';
import { tiquetesLocales } from '../lib/offline';

export default function Tiquete() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const [local, setLocal] = useState<any>(null);
  const tiquete = useQuery({ queryKey: ['tiquete', id], queryFn: () => get(`/tiquetes/${id}`), retry: 0 });
  const pagado = tiquete.data?.estado === 'PAGADO';
  // FA-3: QR dinámico que se renueva cada 60 s cuando hay conexión
  const dinamico = useQuery({ queryKey: ['qr-dinamico', id], queryFn: () => get(`/tiquetes/${id}/qr-dinamico`), enabled: pagado && navigator.onLine, refetchInterval: 60_000, retry: 0 });

  useEffect(() => {
    if (!tiquete.isError) return;
    tiquetesLocales.todos().then((reservas) => {
      for (const r of reservas) {
        const t = r.tiquetes.find((x: any) => x.idTiquete === id);
        if (t) return setLocal({ ...t, reserva: { codigo: r.codigo }, viaje: r.viaje });
      }
    });
  }, [tiquete.isError, id]);

  const t = tiquete.data ?? local;
  if (tiquete.isLoading) return <Cargando />;
  if (!t) return <Aviso tono="peligro">No se encontró el tiquete.</Aviso>;
  const token = dinamico.data?.token ?? t.qrToken;
  const ev = ESTADO_VIAJE[t.viaje.estado];
  const usable = t.estado === 'PAGADO';

  return (
    <div className="mx-auto max-w-md">
      <button onClick={() => nav(-1)} className="no-imprimir mb-4 inline-flex items-center gap-1 text-sm font-semibold text-tenue hover:text-tinta">
        <ArrowLeft className="size-4" /> Volver
      </button>
      {!tiquete.data && (
        <Aviso tono="ambar" className="mb-4" titulo="Modo sin conexión">
          <WifiOff className="mr-1 inline size-4" /> Tiquete cargado desde el almacenamiento del dispositivo. El QR firmado es válido sin internet.
        </Aviso>
      )}
      <Tarjeta className="overflow-hidden p-0">
        <div className="bg-marea px-5 py-4 text-white dark:text-fondo">
          <div className="text-[11px] font-semibold uppercase tracking-[0.2em] opacity-80">Tiquete de abordaje · {t.reserva?.codigo}</div>
          <div className="mt-1 font-display text-2xl font-semibold">
            {t.viaje.origen?.comunidad} → {t.viaje.destino?.comunidad}
          </div>
          <div className="text-sm opacity-90">
            {fecha(t.viaje.fechaHoraSalida)} · sale {hora(t.viaje.fechaHoraSalida)}
          </div>
        </div>
        <div className="flex flex-col items-center px-5 py-6">
          {usable && token ? (
            <>
              <div className="rounded-2xl bg-white p-3 shadow-inner ring-1 ring-borde">
                <QrTiquete token={token} tam={250} />
              </div>
              <div className="mt-2 flex items-center gap-1.5 text-xs text-tenue">
                {dinamico.data ? (
                  <>
                    <RefreshCw className="size-3.5" /> QR dinámico: se renueva cada 60 s (anti-capturas)
                  </>
                ) : (
                  <>
                    <ShieldCheck className="size-3.5" /> QR firmado HMAC-SHA256 · válido sin conexión
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="py-8 text-center">
              <Insignia tono={t.estado === 'ABORDADO' ? 'exito' : 'neutro'} className="text-sm">
                {t.estado === 'ABORDADO' ? `Abordado ${t.abordadoAt ? hora(t.abordadoAt) : ''}` : `Tiquete ${t.estado.toLowerCase()}`}
              </Insignia>
              <p className="mt-2 text-sm text-tenue">{t.estado === 'RESERVADO' ? 'Completa el pago para obtener tu código QR.' : 'Este código ya no es válido para abordar.'}</p>
            </div>
          )}
          <dl className="mt-5 grid w-full grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-[11px] uppercase tracking-wide text-tenue">Pasajero</dt>
              <dd className="font-semibold">{t.nombrePasajero}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wide text-tenue">Documento</dt>
              <dd className="font-semibold">{t.documento}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wide text-tenue">Asiento</dt>
              <dd className="text-2xl font-extrabold text-marea">{t.asiento}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wide text-tenue">Estado del viaje</dt>
              <dd>
                <Insignia tono={ev?.tono}>{ev?.texto}</Insignia>
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-[11px] uppercase tracking-wide text-tenue">Embarcación</dt>
              <dd className="font-semibold">
                {t.viaje.embarcacion?.nombre} ({t.viaje.embarcacion?.matricula}) · {t.viaje.empresa?.razonSocial}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-[11px] uppercase tracking-wide text-tenue">Llegada estimada</dt>
              <dd className="font-semibold">{fechaHora(t.viaje.fechaHoraArriboEstimada)}</dd>
            </div>
          </dl>
          <p className="mt-4 text-center text-xs text-tenue">Preséntate en el muelle 30 minutos antes. Usa tu chaleco salvavidas durante toda la travesía.</p>
        </div>
        <div className="no-imprimir grid grid-cols-3 gap-2 border-t border-borde p-3">
          <Boton
            variante="suave"
            disabled={!usable || !t.qrToken}
            onClick={() => descargarTiquetePng({ token: t.qrToken, pasajero: t.nombrePasajero, asiento: t.asiento, ruta: `${t.viaje.origen?.comunidad} → ${t.viaje.destino?.comunidad}`, salida: fechaHora(t.viaje.fechaHoraSalida), codigo: t.reserva?.codigo, lancha: t.viaje.embarcacion?.nombre })}
          >
            <Download className="size-4" /> PNG
          </Boton>
          <Boton variante="suave" onClick={() => window.print()}>
            <Printer className="size-4" /> Imprimir
          </Boton>
          <Link to={`/seguimiento/${t.viaje.idViaje}`} className="contents">
            <Boton variante="suave">
              <MapPinned className="size-4" /> Seguir
            </Boton>
          </Link>
        </div>
      </Tarjeta>
    </div>
  );
}
