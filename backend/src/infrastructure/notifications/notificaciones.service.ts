import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Notificacion, Reserva, Usuario } from '../database/entities';
import { RealtimeService } from '../realtime/realtime.service';

export type Canal = 'APP' | 'EMAIL' | 'SMS' | 'PUSH';

export interface MensajeNotificacion {
  titulo: string;
  mensaje: string;
  tipo?: string;
  datos?: Record<string, unknown>;
}

/**
 * Pasarelas de mensajería (FCM / Twilio SMS / correo). En este entorno los envíos externos se
 * registran en la bandeja de salida (tabla notificaciones + log de consola); los adaptadores reales
 * se conectan sustituyendo `despacharExterno`.
 */
@Injectable()
export class NotificacionesService {
  private readonly log = new Logger('Notificaciones');
  constructor(
    @InjectRepository(Notificacion) private readonly repo: Repository<Notificacion>,
    @InjectRepository(Usuario) private readonly usuarios: Repository<Usuario>,
    @InjectRepository(Reserva) private readonly reservas: Repository<Reserva>,
    private readonly realtime: RealtimeService,
  ) {}

  async notificarUsuario(usuarioId: string, m: MensajeNotificacion, canales: Canal[] = ['APP', 'PUSH']) {
    const usuario = await this.usuarios.findOne({ where: { idUsuario: usuarioId } });
    if (!usuario) return;
    for (const canal of canales) {
      const destino = canal === 'EMAIL' ? usuario.correo : canal === 'SMS' ? usuario.telefono : null;
      const n = await this.repo.save(
        this.repo.create({ usuarioId, destino, canal, tipo: m.tipo ?? 'INFO', titulo: m.titulo, mensaje: m.mensaje, datos: m.datos ?? null, leida: canal !== 'APP' }),
      );
      if (canal === 'APP') this.realtime.aUsuario(usuarioId, 'notificacion', n);
      else this.despacharExterno(canal, destino ?? usuarioId, m);
    }
  }

  /** Envío a un destino sin cuenta (correo/teléfono de contacto de una compra en taquilla). */
  async notificarDestino(canal: Exclude<Canal, 'APP'>, destino: string, m: MensajeNotificacion) {
    await this.repo.insert({ usuarioId: null, destino, canal, tipo: m.tipo ?? 'INFO', titulo: m.titulo, mensaje: m.mensaje, datos: (m.datos ?? null) as never, leida: true });
    this.despacharExterno(canal, destino, m);
  }

  /** Notifica a todos los pasajeros con tiquete activo en un viaje (RF33). */
  async notificarPasajerosViaje(idViaje: string, m: MensajeNotificacion, canales: Canal[] = ['APP', 'PUSH']) {
    const reservas = await this.reservas.find({ where: { viajeId: idViaje, estadoPago: In(['APROBADO', 'PENDIENTE']) } });
    const usuarios = [...new Set(reservas.map((r) => r.usuarioId).filter((u): u is string => !!u))];
    for (const u of usuarios) await this.notificarUsuario(u, { ...m, datos: { ...(m.datos ?? {}), idViaje } }, canales);
    for (const r of reservas.filter((x) => !x.usuarioId && x.telefonoContacto)) {
      await this.notificarDestino('SMS', r.telefonoContacto!, m);
    }
    return usuarios.length;
  }

  private despacharExterno(canal: Canal, destino: string, m: MensajeNotificacion) {
    this.log.log(`[${canal} → ${destino}] ${m.titulo}: ${m.mensaje}`);
  }
}
