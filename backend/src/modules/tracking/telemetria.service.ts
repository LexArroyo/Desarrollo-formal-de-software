import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, In, Repository } from 'typeorm';
import { CONFIG } from '../../config';
import { UsuarioToken } from '../../common/auth';
import { round } from '../../common/util';
import { calcularEta } from '../../analytics/eta-predictor';
import { estadoMarea } from '../../analytics/tide-model';
import { EstadoViaje, Rol, VELOCIDAD_MAXIMA_NUDOS, ZonaNavegacion } from '../../domain/enums';
import { ESTADOS_EN_AGUA, etiquetaEstado } from '../../domain/estado-viaje';
import { Coordenada, dentroDePoligono, GEOCERCA_BAHIA_INTERNA, lineStringACoords, longitudPolilinea, proyectarSobreRuta, puntoDestino, rutaRestante } from '../../domain/geo';
import { CacheService } from '../../infrastructure/cache/cache.service';
import { Alerta, Viaje } from '../../infrastructure/database/entities';
import { NotificacionesService } from '../../infrastructure/notifications/notificaciones.service';
import { RealtimeService } from '../../infrastructure/realtime/realtime.service';

export interface MuestraGps {
  muestraId?: string;
  lat: number;
  lng: number;
  velocidadNudos: number;
  rumboGrados?: number;
  altitudMts?: number;
  precisionMts?: number;
  nivelBateria?: number;
  timestamp: string;
}

export interface PosicionViva {
  idViaje: string;
  matricula: string;
  lat: number;
  lng: number;
  velocidadNudos: number;
  rumboGrados: number | null;
  nivelBateria: number | null;
  timestamp: string;
  origen: string;
}

interface MetaViaje {
  idViaje: string;
  estado: string;
  matricula: string;
  nombreLancha: string;
  capitanId: string;
  capitanNombre: string;
  empresaId: string;
  empresa: string;
  color: string;
  ruta: Coordenada[];
  rutaNombre: string;
  codigoRuta: string;
  zonaRuta: string;
  destino: string;
  velocidadCrucero: number;
  abordados: number;
  capacidad: number;
  salida: string;
  llegadaEstimada: string;
  horaZarpeReal: string | null;
  simulado: boolean;
}

const ESTADOS_INGESTA_TARDIA = [...ESTADOS_EN_AGUA, EstadoViaje.ARRIBADO, EstadoViaje.FINALIZADO];

/** Servicio Tracking & ETA (sección 8.1): ingesta, caché de última posición, analítica y alertas. */
@Injectable()
export class TelemetriaService {
  private readonly log = new Logger('Telemetria');
  private meta = new Map<string, { expira: number; datos: MetaViaje }>();

  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Viaje) private readonly viajes: Repository<Viaje>,
    @InjectRepository(Alerta) private readonly alertas: Repository<Alerta>,
    private readonly cache: CacheService,
    private readonly realtime: RealtimeService,
    private readonly notificaciones: NotificacionesService,
  ) {}

  invalidar(idViaje: string) {
    this.meta.delete(idViaje);
  }

  async metaViaje(idViaje: string): Promise<MetaViaje> {
    const c = this.meta.get(idViaje);
    if (c && c.expira > Date.now()) return c.datos;
    const v = await this.viajes.findOne({ where: { idViaje }, relations: { ruta: { destino: true }, embarcacion: { operador: true }, capitan: true } });
    if (!v) throw new NotFoundException('Viaje no encontrado');
    const datos: MetaViaje = {
      idViaje,
      estado: v.estado,
      matricula: v.matriculaLancha,
      nombreLancha: v.embarcacion.nombreLancha,
      capitanId: v.capitanId,
      capitanNombre: v.capitan.nombreCompleto,
      empresaId: v.embarcacion.operadorId,
      empresa: v.embarcacion.operador.razonSocial,
      color: v.embarcacion.operador.color,
      ruta: lineStringACoords(v.ruta.trazadoCanal as never),
      rutaNombre: v.ruta.nombre,
      codigoRuta: v.codigoRuta,
      zonaRuta: v.ruta.zona,
      destino: v.ruta.destino.nombre,
      velocidadCrucero: v.embarcacion.velocidadCruceroNudos,
      abordados: v.abordados,
      capacidad: v.capacidad,
      salida: new Date(v.fechaHoraSalida).toISOString(),
      llegadaEstimada: new Date(v.fechaHoraArriboEstimada).toISOString(),
      horaZarpeReal: v.horaZarpeReal ? new Date(v.horaZarpeReal).toISOString() : null,
      simulado: v.motivoEstado === 'SIMULACION',
    };
    this.meta.set(idViaje, { expira: Date.now() + 15_000, datos });
    return datos;
  }

  private validarMuestra(m: MuestraGps) {
    const t = Date.parse(m.timestamp);
    if (!Number.isFinite(m.lat) || Math.abs(m.lat) > 90 || !Number.isFinite(m.lng) || Math.abs(m.lng) > 180) return 'coordenadas inválidas';
    if (!Number.isFinite(m.velocidadNudos) || m.velocidadNudos < 0 || m.velocidadNudos > 80) return 'velocidad inválida';
    if (!Number.isFinite(t)) return 'timestamp inválido';
    if (m.muestraId !== undefined && (typeof m.muestraId !== 'string' || m.muestraId.length > 64)) return 'muestraId inválido';
    if (t > Date.now() + 5 * 60_000) return 'timestamp en el futuro';
    if (t < Date.now() - 72 * 3_600_000) return 'muestra demasiado antigua';
    return null;
  }

  /**
   * CU-05: ingesta de muestras GPS (MQTT en línea, HTTP o lote Store-and-Forward).
   * Las muestras repetidas (mismo muestraId) se ignoran: el reenvío tras recuperar señal es idempotente.
   */
  async ingerir(idViaje: string, muestras: MuestraGps[], origen: 'MQTT' | 'HTTP' | 'LOTE' | 'SIMULADO', u?: UsuarioToken | null) {
    if (!muestras.length) throw new BadRequestException('No se enviaron muestras');
    let meta = await this.metaViaje(idViaje);
    if (u && u.rol !== Rol.ADMIN && !(u.rol === Rol.CAPITAN && meta.capitanId === u.sub)) throw new ForbiddenException('Sólo el capitán asignado transmite la telemetría de este viaje');
    const permitidos: string[] = origen === 'LOTE' ? ESTADOS_INGESTA_TARDIA : ESTADOS_EN_AGUA;
    if (!permitidos.includes(meta.estado)) {
      // la caché puede tener el estado anterior al zarpe recién autorizado: se recarga antes de rechazar
      this.invalidar(idViaje);
      meta = await this.metaViaje(idViaje);
      if (!permitidos.includes(meta.estado)) throw new ConflictException(`El viaje no está navegando (estado: ${meta.estado})`);
    }

    const validas: (MuestraGps & { muestraId: string })[] = [];
    const rechazadas: { muestraId?: string; motivo: string }[] = [];
    for (const m of muestras) {
      const err = this.validarMuestra(m);
      if (err) rechazadas.push({ muestraId: m.muestraId, motivo: err });
      else validas.push({ ...m, muestraId: m.muestraId ?? randomUUID() });
    }

    let insertadas = 0;
    for (let i = 0; i < validas.length; i += 400) {
      const lote = validas.slice(i, i + 400);
      const params: unknown[] = [];
      const filas = lote.map((m, k) => {
        const b = k * 11;
        params.push(idViaje, meta.matricula, m.muestraId, m.lng, m.lat, round(m.velocidadNudos, 1), m.rumboGrados ?? null, m.altitudMts ?? null, m.nivelBateria ?? null, m.precisionMts ?? null, new Date(m.timestamp));
        return `($${b + 1}, $${b + 2}, $${b + 3}, ST_SetSRID(ST_MakePoint($${b + 4}, $${b + 5}), 4326), $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9}, $${b + 10}, '${origen}', $${b + 11})`;
      });
      const res = await this.ds.query(
        `INSERT INTO telemetria_log (id_viaje, matricula, muestra_id, posicion, velocidad_nudos, rumbo_grados, altitud_mts, nivel_bateria, precision_mts, origen, created_at)
         VALUES ${filas.join(',')} ON CONFLICT (muestra_id, created_at) DO NOTHING RETURNING id_telemetria`,
        params,
      );
      insertadas += Array.isArray(res) ? res.length : 0;
    }

    // La muestra más reciente actualiza la caché de última posición y se difunde en vivo
    const ultima = validas.reduce<(typeof validas)[0] | null>((a, b) => (!a || Date.parse(b.timestamp) > Date.parse(a.timestamp) ? b : a), null);
    let posicion: PosicionViva | null = null;
    if (ultima) {
      const previa = await this.cache.getJson<PosicionViva>(`pos:${idViaje}`);
      if (!previa || Date.parse(ultima.timestamp) >= Date.parse(previa.timestamp)) {
        posicion = { idViaje, matricula: meta.matricula, lat: ultima.lat, lng: ultima.lng, velocidadNudos: ultima.velocidadNudos, rumboGrados: ultima.rumboGrados ?? null, nivelBateria: ultima.nivelBateria ?? null, timestamp: ultima.timestamp, origen };
        await this.cache.setJson(`pos:${idViaje}`, posicion, 12 * 3_600_000);
        if (ESTADOS_EN_AGUA.includes(meta.estado as EstadoViaje)) {
          const analitica = this.analizar(meta, posicion);
          const evento = { ...posicion, ...analitica, nombreLancha: meta.nombreLancha, empresa: meta.empresa, color: meta.color, estado: meta.estado };
          this.realtime.aViaje(idViaje, 'telemetria', evento);
          this.realtime.aFlota('telemetria', evento, meta.empresaId);
          if (Date.now() - Date.parse(ultima.timestamp) < 2 * 60_000) await this.revisarExcepciones(meta, posicion, analitica);
        }
      }
    }
    return { recibidas: muestras.length, insertadas, duplicadas: validas.length - insertadas, rechazadas, ack: validas.map((m) => m.muestraId), ultimaPosicion: posicion };
  }

  /** Progreso, desvío, zona, velocidad reglamentaria y ETA (Algoritmo 10.2). */
  analizar(meta: MetaViaje, pos: { lat: number; lng: number; velocidadNudos: number; rumboGrados: number | null }) {
    const p = { lat: pos.lat, lng: pos.lng };
    const proyeccion = proyectarSobreRuta(p, meta.ruta);
    const total = longitudPolilinea(meta.ruta) || 1;
    const restantes = rutaRestante(p, meta.ruta);
    const marea = estadoMarea(new Date());
    const corriente = { velocidadNudos: marea.corrienteNudos, direccionGrados: marea.direccionCorrienteGrados };
    // velocidad del motor estimada: SOG observada menos la componente de la corriente sobre el rumbo actual
    const sog = pos.velocidadNudos;
    const theta = ((corriente.direccionGrados - (pos.rumboGrados ?? 0)) * Math.PI) / 180;
    const vMotor = sog > 3 ? sog - corriente.velocidadNudos * Math.cos(theta) : meta.velocidadCrucero;
    const eta = calcularEta({ puntos: restantes, velocidadMotorNudos: Math.max(4, vMotor), corriente });
    const zona = dentroDePoligono(p, GEOCERCA_BAHIA_INTERNA) ? ZonaNavegacion.BAHIA_INTERNA : (meta.zonaRuta as ZonaNavegacion);
    const maxima = VELOCIDAD_MAXIMA_NUDOS[zona] ?? 25;
    return {
      progreso: Math.min(100, Math.round((proyeccion.recorridoMillas / total) * 100)),
      distanciaRestanteMillas: round(eta.distanciaMillas, 2),
      desvioMillas: round(proyeccion.desvioMillas, 2),
      eta: eta.eta.toISOString(),
      minutosRestantes: Math.round(eta.minutosTotales),
      zona,
      velocidadMaxima: maxima,
      excesoVelocidad: sog > maxima + 1,
      marea: { fase: marea.fase, tendencia: marea.tendencia, alturaMts: marea.alturaMts, corrienteNudos: marea.corrienteNudos, descripcion: marea.descripcion },
    };
  }

  /** Alertas automáticas por excepción para la consola DIMAR (desvío, exceso de velocidad, llegada). */
  private async revisarExcepciones(meta: MetaViaje, pos: PosicionViva, a: ReturnType<TelemetriaService['analizar']>) {
    if (meta.simulado && a.excesoVelocidad) return; // el simulador no genera alertas de velocidad
    if (a.excesoVelocidad && (await this.cache.primeraVez(`alerta:vel:${meta.idViaje}`, 10 * 60_000))) {
      await this.crearAlerta('EXCESO_VELOCIDAD', 'MEDIA', meta, `${meta.nombreLancha} navega a ${pos.velocidadNudos} nudos en ${a.zona === 'BAHIA_INTERNA' ? 'bahía interna' : 'zona'} (máx. ${a.velocidadMaxima})`, { velocidad: pos.velocidadNudos, maxima: a.velocidadMaxima });
    }
    if (a.desvioMillas > 0.5 && (await this.cache.primeraVez(`alerta:desvio:${meta.idViaje}`, 10 * 60_000))) {
      await this.crearAlerta('DESVIO_RUTA', 'ALTA', meta, `${meta.nombreLancha} se desvió ${a.desvioMillas} mn del canal autorizado`, { desvio: a.desvioMillas, lat: pos.lat, lng: pos.lng });
    }
    if (a.distanciaRestanteMillas < 0.6 && (await this.cache.primeraVez(`aviso:llegada:${meta.idViaje}`, 6 * 3_600_000))) {
      await this.notificaciones.notificarPasajerosViaje(meta.idViaje, { titulo: 'Tu lancha está llegando', mensaje: `${meta.nombreLancha} está a punto de arribar a ${meta.destino}.`, tipo: 'VIAJE' }, ['APP', 'PUSH']);
    }
  }

  async crearAlerta(tipo: string, severidad: string, meta: { idViaje: string; matricula: string; empresaId?: string }, mensaje: string, datos: Record<string, unknown> = {}) {
    const alerta = await this.alertas.save(this.alertas.create({ tipo, severidad, idViaje: meta.idViaje, matricula: meta.matricula, mensaje, datos, atendida: false }));
    this.realtime.aFlota('alerta', alerta, meta.empresaId);
    return alerta;
  }

  /** Última posición: caché Redis y, si no existe, la base de datos. */
  async ultimaPosicion(idViaje: string): Promise<PosicionViva | null> {
    const c = await this.cache.getJson<PosicionViva>(`pos:${idViaje}`);
    if (c) return c;
    const [f] = await this.ds.query(
      `SELECT matricula, ST_Y(posicion) AS lat, ST_X(posicion) AS lng, velocidad_nudos, rumbo_grados, nivel_bateria, created_at, origen FROM telemetria_log WHERE id_viaje = $1 ORDER BY created_at DESC LIMIT 1`,
      [idViaje],
    );
    if (!f) return null;
    const p: PosicionViva = { idViaje, matricula: f.matricula, lat: Number(f.lat), lng: Number(f.lng), velocidadNudos: Number(f.velocidad_nudos), rumboGrados: f.rumbo_grados === null ? null : Number(f.rumbo_grados), nivelBateria: f.nivel_bateria, timestamp: new Date(f.created_at).toISOString(), origen: f.origen };
    await this.cache.setJson(`pos:${idViaje}`, p, 12 * 3_600_000);
    return p;
  }

  /** CU-03 flujo 3a: si no hay reportes en 60 s se proyecta la posición por estima (Dead Reckoning). */
  estimarPosicion(meta: MetaViaje, p: PosicionViva) {
    const sinReporteSeg = Math.max(0, Math.round((Date.now() - Date.parse(p.timestamp)) / 1000));
    if (sinReporteSeg <= 60 || !ESTADOS_EN_AGUA.includes(meta.estado as EstadoViaje) || p.rumboGrados === null) return { sinReporteSeg, estimada: null };
    const horas = Math.min(sinReporteSeg, 30 * 60) / 3600;
    const destino = puntoDestino({ lat: p.lat, lng: p.lng }, p.rumboGrados, p.velocidadNudos * horas);
    // se acota a la ruta autorizada para no proyectar sobre tierra
    const sobreRuta = proyectarSobreRuta(destino, meta.ruta).punto;
    return { sinReporteSeg, estimada: { lat: sobreRuta.lat, lng: sobreRuta.lng } };
  }

  /** CU-03: seguimiento público de una embarcación. */
  async seguimiento(idViaje: string) {
    const meta = await this.metaViaje(idViaje);
    const pos = await this.ultimaPosicion(idViaje);
    const track: { lat: number; lng: number; velocidad: number; t: string }[] = (
      await this.ds.query(
        `SELECT ST_Y(posicion) AS lat, ST_X(posicion) AS lng, velocidad_nudos AS velocidad, created_at AS t FROM (
           SELECT posicion, velocidad_nudos, created_at FROM telemetria_log WHERE id_viaje = $1 ORDER BY created_at DESC LIMIT 400) s ORDER BY t ASC`,
        [idViaje],
      )
    ).map((f: { lat: string; lng: string; velocidad: string; t: Date }) => ({ lat: Number(f.lat), lng: Number(f.lng), velocidad: Number(f.velocidad), t: new Date(f.t).toISOString() }));
    const analitica = pos && ESTADOS_EN_AGUA.includes(meta.estado as EstadoViaje) ? this.analizar(meta, pos) : null;
    return {
      viaje: {
        idViaje,
        estado: meta.estado,
        estadoEtiqueta: etiquetaEstado(meta.estado as EstadoViaje),
        ruta: meta.rutaNombre,
        codigoRuta: meta.codigoRuta,
        destino: meta.destino,
        nombreLancha: meta.nombreLancha,
        matricula: meta.matricula,
        empresa: meta.empresa,
        color: meta.color,
        capitan: meta.capitanNombre,
        salida: meta.salida,
        llegadaEstimada: meta.llegadaEstimada,
        horaZarpeReal: meta.horaZarpeReal,
      },
      trazado: meta.ruta,
      posicion: pos,
      ...(pos ? this.estimarPosicion(meta, pos) : { sinReporteSeg: null, estimada: null }),
      analitica,
      track,
      marea: estadoMarea(new Date()),
    };
  }

  /** CU-08: radar multilancha (flota en el agua y en abordaje). */
  async radar(u: UsuarioToken) {
    const qb = this.viajes
      .createQueryBuilder('v')
      .leftJoinAndSelect('v.embarcacion', 'e')
      .leftJoinAndSelect('e.operador', 'o')
      .where('v.estado IN (:...est)', { est: [...ESTADOS_EN_AGUA, EstadoViaje.ABORDANDO] });
    if (u.rol === Rol.OPERADOR) qb.andWhere('e.operador_id = :emp', { emp: u.empresaId });
    const activos = await qb.getMany();
    const flota = [];
    for (const v of activos) {
      const meta = await this.metaViaje(v.idViaje);
      const pos = await this.ultimaPosicion(v.idViaje);
      const enAgua = ESTADOS_EN_AGUA.includes(v.estado as EstadoViaje);
      flota.push({
        idViaje: v.idViaje,
        estado: v.estado,
        estadoEtiqueta: etiquetaEstado(v.estado as EstadoViaje),
        nombreLancha: meta.nombreLancha,
        matricula: meta.matricula,
        empresa: meta.empresa,
        empresaId: meta.empresaId,
        color: meta.color,
        capitan: meta.capitanNombre,
        ruta: meta.rutaNombre,
        codigoRuta: meta.codigoRuta,
        zonaRuta: meta.zonaRuta,
        destino: meta.destino,
        abordados: v.abordados,
        capacidad: v.capacidad,
        salida: meta.salida,
        trazado: meta.ruta,
        posicion: pos,
        ...(pos ? this.estimarPosicion(meta, pos) : { sinReporteSeg: null, estimada: null }),
        analitica: pos && enAgua ? this.analizar(meta, pos) : null,
        simulado: meta.simulado,
      });
    }
    return flota;
  }

  /** Alerta de inactividad prolongada de una embarcación en navegación. */
  @Interval(60_000)
  async revisarInactividad() {
    if (!CONFIG.tareasProgramadas) return;
    const enAgua = await this.viajes.find({ where: { estado: In(ESTADOS_EN_AGUA) }, relations: { embarcacion: true } });
    for (const v of enAgua) {
      const pos = await this.ultimaPosicion(v.idViaje);
      const ref = pos ? Date.parse(pos.timestamp) : v.horaZarpeReal ? new Date(v.horaZarpeReal).getTime() : Date.now();
      const minutos = (Date.now() - ref) / 60_000;
      if (minutos > 10 && (await this.cache.primeraVez(`alerta:inactiva:${v.idViaje}`, 15 * 60_000))) {
        await this.crearAlerta('INACTIVIDAD', 'ALTA', { idViaje: v.idViaje, matricula: v.matriculaLancha, empresaId: v.embarcacion.operadorId }, `${v.embarcacion.nombreLancha} sin reportar posición hace ${Math.round(minutos)} min (posible zona sin cobertura)`, {
          minutos: Math.round(minutos),
        });
      }
    }
  }

  /** Lanchas activas a menos de `millas` de un punto (PostGIS ST_DWithin sobre geography). */
  async lanchasCercanas(lat: number, lng: number, millas: number, excluirViaje?: string) {
    const filas: { id_viaje: string; matricula: string; capitan_id: string; nombre_lancha: string; millas: string }[] = await this.ds.query(
      `SELECT * FROM (
         SELECT DISTINCT ON (t.id_viaje) t.id_viaje, t.matricula, v.capitan_id, e.nombre_lancha,
                ST_Distance(t.posicion::geography, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography) / 1852 AS millas
         FROM telemetria_log t
         JOIN viajes v ON v.id_viaje = t.id_viaje
         JOIN embarcaciones e ON e.matricula_dimar = v.matricula_lancha
         WHERE v.estado IN ('EN_NAVEGACION','EN_EMERGENCIA') AND t.created_at > NOW() - INTERVAL '30 minutes' AND ($4::uuid IS NULL OR t.id_viaje <> $4::uuid)
         ORDER BY t.id_viaje, t.created_at DESC) ultimas
       WHERE millas <= $3 ORDER BY millas`,
      [lat, lng, millas, excluirViaje ?? null],
    );
    return filas.map((f) => ({ idViaje: f.id_viaje, matricula: f.matricula, capitanId: f.capitan_id, nombreLancha: f.nombre_lancha, millas: round(Number(f.millas), 2) }));
  }
}
