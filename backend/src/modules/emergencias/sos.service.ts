import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { CONFIG } from '../../config';
import { UsuarioToken } from '../../common/auth';
import { EstadoSOS, EstadoViaje, Rol, TipoEmergencia } from '../../domain/enums';
import { coordAPunto, puntoACoord } from '../../domain/geo';
import { AuditoriaService } from '../../infrastructure/audit/auditoria.service';
import { IncidenteSos, Viaje } from '../../infrastructure/database/entities';
import { NotificacionesService } from '../../infrastructure/notifications/notificaciones.service';
import { RealtimeService } from '../../infrastructure/realtime/realtime.service';
import { SeguridadService } from '../seguridad/seguridad.service';
import { TelemetriaService } from '../tracking/telemetria.service';

export interface DisparoSos {
  idViaje: string;
  tipoAlerta: TipoEmergencia | string;
  lat?: number;
  lng?: number;
  velocidadNudos?: number;
  rumboGrados?: number;
  silencioso?: boolean;
  satelital?: boolean;
  descripcion?: string;
}

const RADIO_AUXILIO_MILLAS = 5;

/** Centro de Emergencias SOS (CU-06, FA-1). */
@Injectable()
export class SosService {
  constructor(
    @InjectRepository(IncidenteSos) private readonly incidentes: Repository<IncidenteSos>,
    @InjectRepository(Viaje) private readonly viajes: Repository<Viaje>,
    private readonly telemetria: TelemetriaService,
    private readonly notificaciones: NotificacionesService,
    private readonly realtime: RealtimeService,
    private readonly auditoria: AuditoriaService,
    private readonly seguridad: SeguridadService,
  ) {}

  vista(i: IncidenteSos, v?: Viaje | null) {
    const c = puntoACoord(i.posicionSos as never);
    return {
      idIncidente: i.idIncidente,
      idViaje: i.idViaje,
      matricula: i.matricula,
      tipoAlerta: i.tipoAlerta,
      lat: c?.lat,
      lng: c?.lng,
      velocidadNudos: i.velocidadNudos,
      rumboGrados: i.rumboGrados,
      personasABordo: i.personasABordo,
      silencioso: i.silencioso,
      descripcion: i.descripcion,
      canales: i.canales?.split(',') ?? [],
      lanchasNotificadas: i.lanchasNotificadas,
      estadoAtencion: i.estadoAtencion,
      atendidoAt: i.atendidoAt,
      resueltoAt: i.resueltoAt,
      createdAt: i.createdAt,
      viaje: v
        ? { ruta: v.ruta?.nombre, nombreLancha: v.embarcacion?.nombreLancha, empresa: v.embarcacion?.operador?.razonSocial, capitan: v.capitan?.nombreCompleto, telefonoCapitan: v.capitan?.telefono, estado: v.estado }
        : undefined,
      enlaceMapa: c ? `https://www.google.com/maps?q=${c.lat.toFixed(5)},${c.lng.toFixed(5)}` : null,
    };
  }

  async disparar(d: DisparoSos, u: UsuarioToken) {
    const inicio = Date.now();
    const v = await this.viajes.findOne({ where: { idViaje: d.idViaje }, relations: { ruta: true, embarcacion: { operador: true }, capitan: true } });
    if (!v) throw new NotFoundException('Viaje no encontrado');
    if (u.rol === Rol.CAPITAN && v.capitanId !== u.sub) throw new ForbiddenException('Sólo el capitán asignado puede activar el SOS de este viaje');
    if ([EstadoViaje.FINALIZADO, EstadoViaje.CANCELADO].includes(v.estado as EstadoViaje)) throw new ConflictException('El viaje no está activo');
    const abierto = await this.incidentes.findOne({ where: { idViaje: v.idViaje, estadoAtencion: In([EstadoSOS.DISPARADA, EstadoSOS.EN_ATENCION_SAR]) } });
    if (abierto) return { incidente: this.vista(abierto, v), duplicado: true, mensaje: 'Ya existe una emergencia activa para este viaje; la Guardacostas está informada.' };

    // Paso 3: ubicación precisa (o última conocida), rumbo, velocidad, matrícula, capitán y censo
    let lat = d.lat;
    let lng = d.lng;
    if (lat === undefined || lng === undefined) {
      const pos = await this.telemetria.ultimaPosicion(v.idViaje);
      if (!pos) throw new BadRequestException('No hay posición GPS disponible: envíe latitud y longitud');
      lat = pos.lat;
      lng = pos.lng;
      d.velocidadNudos ??= pos.velocidadNudos;
      d.rumboGrados ??= pos.rumboGrados ?? undefined;
    }
    const canales = ['DATOS_IP', 'SMS_GUARDACOSTAS', ...(d.satelital ? ['SATELITAL'] : [])];
    const incidente = await this.incidentes.save(
      this.incidentes.create({
        idViaje: v.idViaje,
        matricula: v.matriculaLancha,
        capitanId: v.capitanId,
        tipoAlerta: d.tipoAlerta,
        posicionSos: coordAPunto({ lat, lng }) as never,
        velocidadNudos: d.velocidadNudos ?? null,
        rumboGrados: d.rumboGrados ?? null,
        personasABordo: v.abordados + 1, // pasajeros + capitán
        silencioso: !!d.silencioso,
        descripcion: d.descripcion ?? null,
        canales: canales.join(','),
        lanchasNotificadas: 0,
        estadoAtencion: EstadoSOS.DISPARADA,
      }),
    );
    if ([EstadoViaje.EN_NAVEGACION].includes(v.estado as EstadoViaje)) {
      await this.viajes.update(v.idViaje, { estado: EstadoViaje.EN_EMERGENCIA });
      this.telemetria.invalidar(v.idViaje);
    }

    const vista = this.vista(incidente, v);
    // Paso 5: alarma sonora y parpadeo en la consola DIMAR / Guardacostas
    this.realtime.aFlota('sos:nuevo', vista, v.embarcacion.operadorId);
    await this.telemetria.crearAlerta('SOS', 'CRITICA', { idViaje: v.idViaje, matricula: v.matriculaLancha, empresaId: v.embarcacion.operadorId }, `SOS ${d.tipoAlerta} — ${v.embarcacion.nombreLancha} (${v.abordados + 1} personas a bordo)`, {
      idIncidente: incidente.idIncidente,
      lat,
      lng,
    });

    // Paso 4: SMS prioritario codificado a Guardacostas con enlace georreferenciado
    await this.notificaciones.notificarDestino('SMS', CONFIG.guardacostasTelefono, {
      titulo: 'SOS RUTA SEGURA',
      mensaje: `SOS ${d.tipoAlerta} ${v.matriculaLancha} ${v.embarcacion.nombreLancha}. POB ${v.abordados + 1}. Pos ${lat.toFixed(5)},${lng.toFixed(5)} ${vista.enlaceMapa} Rumbo ${d.rumboGrados ?? '-'} Vel ${d.velocidadNudos ?? '-'} kn. Cap ${v.capitan.nombreCompleto} ${v.capitan.telefono}`,
      tipo: 'SOS',
    });

    // Paso 6: auxilio humanitario náutico a lanchas en un radio de 5 millas (PostGIS)
    const cercanas = await this.telemetria.lanchasCercanas(lat, lng, RADIO_AUXILIO_MILLAS, v.idViaje);
    for (const c of cercanas) {
      await this.notificaciones.notificarUsuario(c.capitanId, { titulo: 'Auxilio náutico cercano', mensaje: `${v.embarcacion.nombreLancha} reporta emergencia (${d.tipoAlerta}) a ${c.millas} millas de su posición.`, tipo: 'SOS', datos: { idIncidente: incidente.idIncidente, lat, lng } }, ['APP', 'PUSH']);
    }
    this.realtime.aCapitanes('sos:cercano', { ...vista, radioMillas: RADIO_AUXILIO_MILLAS, lanchas: cercanas.map((c) => c.matricula) });
    await this.incidentes.update(incidente.idIncidente, { lanchasNotificadas: cercanas.length });

    // Secuencia paso 7: los pasajeros (y familiares que siguen el viaje) reciben el estado
    this.realtime.aViaje(v.idViaje, 'sos:estado', { estado: 'DISPARADA', mensaje: 'Asistencia en curso: la Guardacostas fue notificada. Mantenga la calma y use su chaleco.' });
    if (!d.silencioso) {
      await this.notificaciones.notificarPasajerosViaje(v.idViaje, { titulo: 'Emergencia a bordo', mensaje: 'La Guardacostas fue notificada y la asistencia está en curso. Mantenga la calma y siga las instrucciones del capitán.', tipo: 'SOS' }, ['APP', 'PUSH']);
    }
    await this.auditoria.registrar({ usuarioId: u.sub, rol: u.rol, accion: 'SOS_DISPARADO', recurso: v.idViaje, detalle: { tipo: d.tipoAlerta, lat, lng, silencioso: !!d.silencioso } });
    this.seguridad.invalidarIncidentes();
    return { incidente: { ...vista, lanchasNotificadas: cercanas.length }, lanchasNotificadas: cercanas.length, tiempoProcesoMs: Date.now() - inicio };
  }

  async listar(soloActivos: boolean) {
    const lista = await this.incidentes.find({
      where: soloActivos ? { estadoAtencion: In([EstadoSOS.DISPARADA, EstadoSOS.EN_ATENCION_SAR]) } : {},
      relations: { viaje: { ruta: true, embarcacion: { operador: true }, capitan: true } },
      order: { createdAt: 'DESC' },
      take: 100,
    });
    return lista.map((i) => this.vista(i, i.viaje));
  }

  /** CU-06 paso 7: el oficial de guardia confirma recepción e inicia la operación SAR. */
  async actualizar(idIncidente: string, estado: EstadoSOS, u: UsuarioToken) {
    const i = await this.incidentes.findOne({ where: { idIncidente }, relations: { viaje: { ruta: true, embarcacion: { operador: true }, capitan: true } } });
    if (!i) throw new NotFoundException('Incidente no encontrado');
    const cambios: Partial<IncidenteSos> = { estadoAtencion: estado };
    if (estado === EstadoSOS.EN_ATENCION_SAR) Object.assign(cambios, { atendidoPor: u.sub, atendidoAt: new Date() });
    if (estado === EstadoSOS.RESCATADOS || estado === EstadoSOS.FALSA_ALARMA) cambios.resueltoAt = new Date();
    await this.incidentes.update(idIncidente, cambios);
    if (i.idViaje && i.viaje?.estado === EstadoViaje.EN_EMERGENCIA && (estado === EstadoSOS.FALSA_ALARMA || estado === EstadoSOS.RESCATADOS)) {
      await this.viajes.update(i.idViaje, { estado: estado === EstadoSOS.FALSA_ALARMA ? EstadoViaje.EN_NAVEGACION : EstadoViaje.ARRIBADO, ...(estado === EstadoSOS.RESCATADOS ? { horaArriboReal: new Date(), motivoEstado: 'Rescate SAR' } : {}) });
      this.telemetria.invalidar(i.idViaje);
    }
    const mensajes: Record<string, string> = {
      EN_ATENCION_SAR: 'La Guardacostas confirmó la recepción y desplegó la Unidad de Reacción Rápida.',
      RESCATADOS: 'Operación SAR finalizada: personas rescatadas.',
      FALSA_ALARMA: 'La emergencia fue cerrada como falsa alarma.',
    };
    const actualizado = await this.incidentes.findOne({ where: { idIncidente }, relations: { viaje: { ruta: true, embarcacion: { operador: true }, capitan: true } } });
    const vista = this.vista(actualizado!, actualizado!.viaje);
    this.realtime.aFlota('sos:actualizado', vista, i.viaje?.embarcacion?.operadorId);
    if (i.idViaje) {
      this.realtime.aViaje(i.idViaje, 'sos:estado', { estado, mensaje: mensajes[estado] ?? estado });
      if (i.capitanId) await this.notificaciones.notificarUsuario(i.capitanId, { titulo: 'Actualización de su emergencia', mensaje: mensajes[estado] ?? estado, tipo: 'SOS' }, ['APP', 'PUSH']);
    }
    await this.auditoria.registrar({ usuarioId: u.sub, rol: u.rol, accion: `SOS_${estado}`, recurso: idIncidente });
    return vista;
  }
}
