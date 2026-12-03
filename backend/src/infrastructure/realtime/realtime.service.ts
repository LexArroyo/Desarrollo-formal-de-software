import { Injectable } from '@nestjs/common';
import type { Namespace } from 'socket.io';

type Server = Pick<Namespace, 'to' | 'emit'>;

/**
 * WebSocket PubSub (Socket.io): canales por viaje (trip:{id}:live), radar multilancha (fleet),
 * canal broadcast SOS y notificaciones por usuario (user:{id}).
 * El gateway registra aquí el servidor para que cualquier servicio pueda emitir sin dependencias circulares.
 */
@Injectable()
export class RealtimeService {
  private server: Server | null = null;

  registrar(server: Server) {
    this.server = server;
  }

  private emitir(sala: string, evento: string, datos: unknown) {
    this.server?.to(sala).emit(evento, datos);
  }

  aViaje(idViaje: string, evento: string, datos: unknown) {
    this.emitir(`trip:${idViaje}:live`, evento, datos);
  }

  aFlota(evento: string, datos: unknown, empresaId?: string | null) {
    this.emitir('fleet', evento, datos);
    if (empresaId) this.emitir(`fleet:empresa:${empresaId}`, evento, datos);
  }

  aUsuario(idUsuario: string, evento: string, datos: unknown) {
    this.emitir(`user:${idUsuario}`, evento, datos);
  }

  aCapitanes(evento: string, datos: unknown) {
    this.emitir('capitanes', evento, datos);
  }

  aTodos(evento: string, datos: unknown) {
    this.server?.emit(evento, datos);
  }
}
