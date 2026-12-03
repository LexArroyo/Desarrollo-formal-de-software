import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createBroker } from 'aedes';
import type Aedes from 'aedes';
import type { AuthenticateError, Client } from 'aedes';
import { createServer, Server } from 'net';
import { createWebSocketStream, WebSocketServer } from 'ws';
import { CONFIG } from '../../config';
import { UsuarioToken } from '../../common/auth';
import { Rol } from '../../domain/enums';
import { TelemetriaService } from '../tracking/telemetria.service';
import { SosService } from './sos.service';

const TOPICO = /^fleet\/([A-Za-z0-9-]+)\/(telemetry|sos)$/;

/**
 * Broker MQTT / IoT embebido (sustituto local de EMQX). Tópicos:
 *   fleet/{matricula}/telemetry  { idViaje, muestras: MuestraGps[] } | { idViaje, ...MuestraGps }
 *   fleet/{matricula}/sos        { idViaje, tipoAlerta, lat, lng, ... }
 * Autenticación: usuario cualquiera, contraseña = JWT del capitán. QoS 1 soportado.
 * TCP en MQTT_TCP_PORT (1883) y WebSocket en MQTT_WS_PORT (9001) para la app Capacitor/web.
 */
@Injectable()
export class MqttBrokerService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('MQTT');
  private broker: Aedes | null = null;
  private tcp: Server | null = null;
  private wss: WebSocketServer | null = null;
  private usuarios = new WeakMap<Client, UsuarioToken>();

  constructor(
    private readonly jwt: JwtService,
    private readonly telemetria: TelemetriaService,
    private readonly sos: SosService,
  ) {}

  onModuleInit() {
    if (!CONFIG.mqttHabilitado) return;
    const broker = createBroker({
      authenticate: (client, _username, password, done) => {
        try {
          const u = this.jwt.verify<UsuarioToken>(password?.toString() ?? '');
          if (u.rol !== Rol.CAPITAN && u.rol !== Rol.ADMIN) throw new Error('rol');
          this.usuarios.set(client, u);
          done(null, true);
        } catch {
          const err = new Error('Credenciales inválidas') as AuthenticateError;
          err.returnCode = 4;
          done(err, false);
        }
      },
      authorizePublish: (client, packet, cb) => {
        if (!client || !this.usuarios.get(client) || !TOPICO.test(packet.topic)) return cb(new Error('Publicación no autorizada'));
        cb(null);
      },
      authorizeSubscribe: (client, sub, cb) => {
        // los capitanes sólo pueden suscribirse a los comandos de su embarcación
        if (/^fleet\/[A-Za-z0-9-]+\/comandos$/.test(sub.topic)) return cb(null, sub);
        cb(new Error('Suscripción no autorizada'));
      },
    });
    broker.on('publish', (packet, client) => {
      if (!client) return;
      const m = TOPICO.exec(packet.topic);
      const u = this.usuarios.get(client);
      if (!m || !u) return;
      void this.procesar(m[2] as 'telemetry' | 'sos', packet.payload.toString(), u);
    });
    this.broker = broker;

    this.tcp = createServer(broker.handle);
    this.tcp.on('error', (e) => this.log.warn(`Puerto MQTT TCP ${CONFIG.mqttTcpPort} no disponible: ${e.message}`));
    this.tcp.listen(CONFIG.mqttTcpPort, () => this.log.log(`Broker MQTT escuchando en tcp://0.0.0.0:${CONFIG.mqttTcpPort}`));

    this.wss = new WebSocketServer({ port: CONFIG.mqttWsPort });
    this.wss.on('error', (e) => this.log.warn(`Puerto MQTT WebSocket ${CONFIG.mqttWsPort} no disponible: ${e.message}`));
    this.wss.on('listening', () => this.log.log(`Broker MQTT sobre WebSocket en ws://0.0.0.0:${CONFIG.mqttWsPort}`));
    this.wss.on('connection', (ws, req) => broker.handle(createWebSocketStream(ws) as never, req));
  }

  private async procesar(tipo: 'telemetry' | 'sos', texto: string, u: UsuarioToken) {
    try {
      const datos = JSON.parse(texto);
      if (!datos?.idViaje) return;
      if (tipo === 'telemetry') {
        const muestras = Array.isArray(datos.muestras) ? datos.muestras : [datos];
        await this.telemetria.ingerir(datos.idViaje, muestras, 'MQTT', u);
      } else {
        await this.sos.disparar(datos, u);
      }
    } catch (e) {
      this.log.warn(`Mensaje MQTT ${tipo} descartado: ${(e as Error).message}`);
    }
  }

  onModuleDestroy() {
    this.wss?.close();
    this.tcp?.close();
    this.broker?.close();
  }
}
