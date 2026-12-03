import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConnectedSocket, MessageBody, OnGatewayConnection, OnGatewayInit, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { CONFIG } from '../../config';
import { UsuarioToken } from '../../common/auth';
import { Rol } from '../../domain/enums';
import { RealtimeService } from '../../infrastructure/realtime/realtime.service';
import { TelemetriaService } from './telemetria.service';

/**
 * WebSocket PubSub (Socket.io) — canales por viaje (trip:{id}:live), radar multilancha (fleet),
 * broadcast SOS a capitanes cercanos y notificaciones por usuario.
 */
@WebSocketGateway({ namespace: '/live', cors: { origin: CONFIG.corsOrigin, credentials: true } })
export class LiveGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly log = new Logger('WebSocket');

  constructor(
    private readonly realtime: RealtimeService,
    private readonly jwt: JwtService,
    private readonly telemetria: TelemetriaService,
  ) {}

  afterInit(ns: Namespace) {
    this.realtime.registrar(ns);
    this.log.log('Gateway Socket.io /live listo');
  }

  async handleConnection(client: Socket) {
    const token = (client.handshake.auth?.token as string | undefined) ?? (client.handshake.query?.token as string | undefined);
    if (!token) return;
    try {
      const u = await this.jwt.verifyAsync<UsuarioToken>(token);
      client.data.usuario = u;
      await client.join(`user:${u.sub}`);
      if (u.rol === Rol.AUTORIDAD || u.rol === Rol.ADMIN) await client.join('fleet');
      if (u.rol === Rol.OPERADOR && u.empresaId) await client.join(`fleet:empresa:${u.empresaId}`);
      if (u.rol === Rol.CAPITAN) await client.join('capitanes');
    } catch {
      client.emit('error-autenticacion', { mensaje: 'Token inválido' });
    }
  }

  /** CU-03 paso 2: suscripción al canal del viaje. */
  @SubscribeMessage('seguir-viaje')
  async seguir(@ConnectedSocket() client: Socket, @MessageBody() datos: { idViaje: string }) {
    if (!datos?.idViaje) return { ok: false };
    await client.join(`trip:${datos.idViaje}:live`);
    try {
      return { ok: true, seguimiento: await this.telemetria.seguimiento(datos.idViaje) };
    } catch {
      return { ok: false };
    }
  }

  @SubscribeMessage('dejar-viaje')
  async dejar(@ConnectedSocket() client: Socket, @MessageBody() datos: { idViaje: string }) {
    if (datos?.idViaje) await client.leave(`trip:${datos.idViaje}:live`);
    return { ok: true };
  }
}
