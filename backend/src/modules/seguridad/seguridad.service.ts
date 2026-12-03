import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, MoreThan, Repository } from 'typeorm';
import { CONFIG } from '../../config';
import { calcularIndiceSeguridad, ResultadoIndice } from '../../analytics/safety-index';
import { curvaMarea, estadoMarea } from '../../analytics/tide-model';
import { EstadoViaje } from '../../domain/enums';
import { AuditoriaService } from '../../infrastructure/audit/auditoria.service';
import { Alerta, OrdenPuerto, ReporteClima, Ruta, Viaje } from '../../infrastructure/database/entities';
import { NotificacionesService } from '../../infrastructure/notifications/notificaciones.service';
import { RealtimeService } from '../../infrastructure/realtime/realtime.service';

export interface Clima {
  vientoNudos: number;
  rafagasNudos: number | null;
  alturaOlaMts: number;
  lluviaMm: number | null;
  fuente: string;
  descripcion: string | null;
  actualizado: Date;
}

const CLIMA_POR_DEFECTO: Clima = { vientoNudos: 8, rafagasNudos: 12, alturaOlaMts: 1.1, lluviaMm: 0, fuente: 'SIMULADO', descripcion: 'Condiciones típicas', actualizado: new Date() };

/**
 * Motor Índice de Seguridad + integración meteorológica y mareográfica (CU-04, FA-2, R02).
 */
@Injectable()
export class SeguridadService implements OnApplicationBootstrap {
  private readonly log = new Logger('Seguridad');
  private cacheIncidentes = new Map<number, { expira: number; datos: Map<string, number> }>();

  constructor(
    private readonly ds: DataSource,
    @InjectRepository(ReporteClima) private readonly clima: Repository<ReporteClima>,
    @InjectRepository(OrdenPuerto) private readonly ordenes: Repository<OrdenPuerto>,
    @InjectRepository(Viaje) private readonly viajes: Repository<Viaje>,
    @InjectRepository(Alerta) private readonly alertas: Repository<Alerta>,
    private readonly notificaciones: NotificacionesService,
    private readonly realtime: RealtimeService,
    private readonly auditoria: AuditoriaService,
  ) {}

  async onApplicationBootstrap() {
    if (!CONFIG.tareasProgramadas) return;
    // Primera lectura de clima y recálculo de índices sin bloquear el arranque
    setTimeout(() => {
      this.actualizarClimaExterno()
        .then(() => this.recalcularProximos())
        .catch((e) => this.log.warn(`Inicialización de clima: ${e.message}`));
    }, 1500);
  }

  // ---------------- Clima ----------------

  async climaActual(): Promise<Clima> {
    // Un reporte manual / CIOH vigente tiene prioridad sobre el pronóstico automático
    const manual = await this.clima.findOne({ where: { fuente: In(['MANUAL', 'CIOH_SINTETICO']), vigenteHasta: MoreThan(new Date()) }, order: { createdAt: 'DESC' } });
    const ultimo = manual ?? (await this.clima.findOne({ where: {}, order: { createdAt: 'DESC' } }));
    if (!ultimo) return CLIMA_POR_DEFECTO;
    return {
      vientoNudos: ultimo.vientoNudos,
      rafagasNudos: ultimo.rafagasNudos,
      alturaOlaMts: ultimo.alturaOlaMts,
      lluviaMm: ultimo.lluviaMm,
      fuente: ultimo.fuente,
      descripcion: ultimo.descripcion,
      actualizado: ultimo.createdAt,
    };
  }

  /** Actualización horaria desde Open-Meteo (viento y oleaje en la bahía). */
  @Cron(CronExpression.EVERY_HOUR)
  async actualizarClimaExterno() {
    if (!CONFIG.tareasProgramadas || CONFIG.weatherProvider !== 'open-meteo') return;
    try {
      const [meteo, marino] = await Promise.all([
        fetch('https://api.open-meteo.com/v1/forecast?latitude=3.88&longitude=-77.08&current=wind_speed_10m,wind_gusts_10m,precipitation&wind_speed_unit=kn&timezone=America%2FBogota', {
          signal: AbortSignal.timeout(6000),
        }).then((r) => r.json()),
        fetch('https://marine-api.open-meteo.com/v1/marine?latitude=3.85&longitude=-77.25&current=wave_height', { signal: AbortSignal.timeout(6000) }).then((r) => r.json()),
      ]);
      const viento = Number(meteo?.current?.wind_speed_10m);
      const ola = Number(marino?.current?.wave_height);
      if (!Number.isFinite(viento) || !Number.isFinite(ola)) throw new Error('respuesta incompleta');
      await this.clima.insert({
        fuente: 'OPEN_METEO',
        zona: 'BAHIA_BUENAVENTURA',
        vientoNudos: Math.round(viento * 10) / 10,
        rafagasNudos: Number.isFinite(Number(meteo.current.wind_gusts_10m)) ? Math.round(Number(meteo.current.wind_gusts_10m) * 10) / 10 : null,
        alturaOlaMts: Math.round(ola * 10) / 10,
        lluviaMm: Number(meteo.current.precipitation) || 0,
        descripcion: 'Pronóstico Open-Meteo (modelo global) para la Bahía de Buenaventura',
      });
      this.log.log(`Clima actualizado: viento ${viento} kn, ola ${ola} m`);
      await this.recalcularProximos();
    } catch (e) {
      this.log.warn(`No se pudo consultar Open-Meteo (${(e as Error).message}); se mantiene el último reporte disponible.`);
    }
  }

  /** CP-05: inyección de reporte meteorológico (CIOH / boya) por la autoridad marítima. */
  async inyectarReporte(d: { vientoNudos: number; alturaOlaMts: number; rafagasNudos?: number; lluviaMm?: number; descripcion?: string; vigenciaHoras?: number }, usuarioId: string) {
    const r = await this.clima.save(
      this.clima.create({
        fuente: 'CIOH_SINTETICO',
        zona: 'BAHIA_BUENAVENTURA',
        vientoNudos: d.vientoNudos,
        alturaOlaMts: d.alturaOlaMts,
        rafagasNudos: d.rafagasNudos ?? null,
        lluviaMm: d.lluviaMm ?? 0,
        descripcion: d.descripcion ?? 'Reporte de boya oceanográfica',
        reportadoPor: usuarioId,
        vigenteHasta: new Date(Date.now() + (d.vigenciaHoras ?? 6) * 3_600_000),
      }),
    );
    const afectados = await this.recalcularProximos(true);
    this.realtime.aTodos('clima:actualizado', await this.condiciones());
    return { reporte: r, viajesAfectados: afectados };
  }

  // ---------------- Órdenes de puerto ----------------

  async ordenesActivas() {
    return this.ordenes.find({ where: { activa: true }, order: { createdAt: 'DESC' } });
  }

  async cierreAplicable(ruta: Pick<Ruta, 'marAbierto'>): Promise<OrdenPuerto | null> {
    const activas = await this.ordenesActivas();
    return activas.find((o) => o.alcance === 'TODAS' || (o.alcance === 'MAR_ABIERTO' && ruta.marAbierto)) ?? null;
  }

  async emitirCierre(motivo: string, alcance: 'TODAS' | 'MAR_ABIERTO', usuarioId: string) {
    const orden = await this.ordenes.save(this.ordenes.create({ tipo: 'CIERRE_PUERTO', motivo, alcance, activa: true, emitidaPor: usuarioId }));
    await this.alertas.insert({ tipo: 'CIERRE_PUERTO', severidad: 'ALTA', mensaje: `Orden de puerto cerrado: ${motivo}`, datos: { alcance }, atendida: false });
    this.realtime.aTodos('puerto:orden', orden);
    await this.recalcularProximos(true);
    return orden;
  }

  async levantarCierre(id: number) {
    await this.ordenes.update({ id, levantadaAt: IsNull() }, { activa: false, levantadaAt: new Date() });
    const orden = await this.ordenes.findOne({ where: { id } });
    this.realtime.aTodos('puerto:orden', orden);
    await this.recalcularProximos();
    return orden;
  }

  // ---------------- Índice de Seguridad ----------------

  private async incidentesPorRuta(mes: number): Promise<Map<string, number>> {
    const c = this.cacheIncidentes.get(mes);
    if (c && c.expira > Date.now()) return c.datos;
    const filas: { codigo_ruta: string; n: number }[] = await this.ds.query(
      `SELECT r.codigo_ruta,
        (SELECT COUNT(*) FROM incidentes_historicos h WHERE h.codigo_ruta = r.codigo_ruta AND EXTRACT(MONTH FROM h.fecha) = $1 AND h.fecha >= NOW() - INTERVAL '3 years')
        + (SELECT COUNT(*) FROM incidentes_sos s JOIN viajes v ON v.id_viaje = s.id_viaje WHERE v.codigo_ruta = r.codigo_ruta AND s.estado_atencion <> 'FALSA_ALARMA'
           AND EXTRACT(MONTH FROM s.created_at AT TIME ZONE 'America/Bogota') = $1 AND s.created_at >= NOW() - INTERVAL '3 years') AS n
       FROM rutas r`,
      [mes],
    );
    const datos = new Map(filas.map((f) => [f.codigo_ruta, Number(f.n)]));
    this.cacheIncidentes.set(mes, { expira: Date.now() + 5 * 60_000, datos });
    return datos;
  }

  invalidarIncidentes() {
    this.cacheIncidentes.clear();
  }

  static lanchaAlDia(v: Viaje): boolean {
    const e = v.embarcacion;
    if (!e) return true;
    const fecha = new Date(v.fechaHoraSalida).toISOString().slice(0, 10);
    return e.estado === 'OPERATIVA' && e.fechaVenceInspeccion >= fecha && (!e.polizaVigenteHasta || e.polizaVigenteHasta >= fecha) && e.chalecosCertificados >= v.capacidad;
  }

  /** Calcula el índice para un viaje (requiere relaciones ruta y embarcacion). */
  async indiceViaje(v: Viaje, contexto?: { clima?: Clima; ordenes?: OrdenPuerto[] }): Promise<ResultadoIndice> {
    const clima = contexto?.clima ?? (await this.climaActual());
    const ordenes = contexto?.ordenes ?? (await this.ordenesActivas());
    const salida = new Date(v.fechaHoraSalida);
    const mes = Number(new Intl.DateTimeFormat('en-US', { month: 'numeric', timeZone: 'America/Bogota' }).format(salida));
    const incidentes = (await this.incidentesPorRuta(mes)).get(v.codigoRuta) ?? 0;
    const marea = estadoMarea(salida);
    const cierre = ordenes.find((o) => o.alcance === 'TODAS' || (o.alcance === 'MAR_ABIERTO' && v.ruta?.marAbierto));
    return calcularIndiceSeguridad({
      vientoNudos: clima.vientoNudos,
      alturaOlaMts: clima.alturaOlaMts,
      faseMarea: marea.fase,
      tendenciaMarea: marea.tendencia,
      alturaMareaMts: marea.alturaMts,
      caladoRequeridoMts: v.ruta?.caladoRequeridoMts,
      numIncidentes: incidentes,
      lanchaAlDia: SeguridadService.lanchaAlDia(v),
      marAbierto: v.ruta?.marAbierto,
      puertoCerrado: !!cierre,
      motivoCierre: cierre ? `Puerto cerrado por Capitanía: ${cierre.motivo}` : undefined,
      horaSalida: salida,
    });
  }

  async indicePorId(idViaje: string, usuario?: { sub: string; rol: string }) {
    const v = await this.viajes.findOne({ where: { idViaje }, relations: { ruta: { origen: true, destino: true }, embarcacion: true } });
    if (!v) return null;
    const indice = await this.indiceViaje(v);
    const clima = await this.climaActual();
    await this.auditoria.registrar({ usuarioId: usuario?.sub ?? null, rol: usuario?.rol ?? null, accion: 'CONSULTA_INDICE_SEGURIDAD', recurso: idViaje, detalle: { score: indice.score, clasificacion: indice.clasificacion } });
    return { idViaje, ruta: v.ruta?.nombre, indice, clima, marea: estadoMarea(new Date(v.fechaHoraSalida)) };
  }

  /**
   * Recalcula el índice de los viajes de las próximas 72 h. Si un viaje cae por debajo de 55 %
   * (o queda restringido) se notifica a sus pasajeros con un push de advertencia (CP-05).
   */
  async recalcularProximos(notificar = true): Promise<number> {
    const proximos = await this.viajes.find({
      where: { estado: In([EstadoViaje.PROGRAMADO, EstadoViaje.RETRASADO, EstadoViaje.ABORDANDO]), fechaHoraSalida: MoreThan(new Date(Date.now() - 30 * 60_000)) },
      relations: { ruta: { origen: true, destino: true }, embarcacion: true },
    });
    const limite = Date.now() + 72 * 3_600_000;
    const clima = await this.climaActual();
    const ordenes = await this.ordenesActivas();
    let afectados = 0;
    for (const v of proximos) {
      const indice = await this.indiceViaje(v, { clima, ordenes });
      if (indice.score === v.scoreSeguridad && !indice.restringido) continue;
      const antes = v.scoreSeguridad;
      await this.viajes.update(v.idViaje, { scoreSeguridad: indice.score });
      const cayo = (antes >= 55 && indice.score < 55) || indice.restringido;
      if (notificar && cayo && new Date(v.fechaHoraSalida).getTime() < limite) {
        const clave = `${v.idViaje}:${indice.clasificacion}`;
        if (!this.avisados.has(clave)) {
          this.avisados.add(clave);
          afectados++;
          await this.notificaciones.notificarPasajerosViaje(v.idViaje, {
            titulo: 'Advertencia de seguridad para tu viaje',
            mensaje: `${v.ruta.nombre}: Índice de Seguridad ${indice.score}% — ${indice.recomendacion}. ${indice.advertencia ?? ''} Puedes cambiar la fecha sin penalidad.`.trim(),
            tipo: 'SEGURIDAD',
            datos: { score: indice.score, clasificacion: indice.clasificacion },
          });
        }
      }
    }
    return afectados;
  }
  private avisados = new Set<string>();

  async condiciones() {
    const ahora = new Date();
    const desde = new Date(ahora.getTime() - 3 * 3_600_000);
    return {
      clima: await this.climaActual(),
      marea: estadoMarea(ahora),
      curvaMarea: curvaMarea(desde, 27, 30),
      ordenesActivas: await this.ordenesActivas(),
    };
  }
}
