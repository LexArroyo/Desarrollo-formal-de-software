import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_URL, sesion } from './api';

/** Conexión única al gateway Socket.io /live (canales por viaje, radar, SOS y notificaciones). */
let socket: Socket | null = null;

export function obtenerSocket(): Socket {
  if (!socket) {
    socket = io(`${API_URL}/live`, { auth: (cb) => cb({ token: sesion.token() }), transports: ['websocket', 'polling'], reconnectionDelayMax: 5000 });
  }
  return socket;
}

export function reconectarSocket() {
  if (!socket) return;
  socket.disconnect();
  socket.connect();
}

export function useEventoSocket<T = any>(evento: string, manejador: (datos: T) => void) {
  const ref = useRef(manejador);
  ref.current = manejador;
  useEffect(() => {
    const s = obtenerSocket();
    const fn = (d: T) => ref.current(d);
    s.on(evento, fn);
    return () => {
      s.off(evento, fn);
    };
  }, [evento]);
}

/** Se suscribe al canal trip:{id}:live mientras el componente está montado (CU-03). */
export function useSeguirViaje(idViaje: string | undefined, alConectar?: (seg: any) => void) {
  const ref = useRef(alConectar);
  ref.current = alConectar;
  useEffect(() => {
    if (!idViaje) return;
    const s = obtenerSocket();
    const unirse = () => s.emit('seguir-viaje', { idViaje }, (r: any) => r?.seguimiento && ref.current?.(r.seguimiento));
    unirse();
    s.on('connect', unirse);
    return () => {
      s.off('connect', unirse);
      s.emit('dejar-viaje', { idViaje });
    };
  }, [idViaje]);
}
