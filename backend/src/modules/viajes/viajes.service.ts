import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, In, Repository } from 'typeorm';
import { UsuarioToken } from '../../common/auth';
import { etiquetaAsiento, fechaColombia, horaColombia, rangoDiaColombia } from '../../common/util';
import { EstadoTiquete, EstadoViaje, Rol } from '../../domain/enums';
import { ESTADOS_EN_AGUA, ESTADOS_VENTA_ABIERTA, etiquetaEstado, validarTransicion } from '../../domain/estado-viaje';
import { lineStringACoords } from '../../domain/geo';
import { ResultadoIndice } from '../../analytics/safety-index';
import { AuditoriaService } from '../../infrastructure/audit/auditoria.service';
import { Calificacion, Embarcacion, Empresa, Ruta, Tiquete, Usuario, Viaje } from '../../infrastructure/database/entities';
import { NotificacionesService } from '../../infrastructure/notifications/notificaciones.service';
import { RealtimeService } from '../../infrastructure/realtime/realtime.service';
import { ReservasService, vistaViajeCorta } from '../reservas/reservas.service';
import { SeguridadService } from '../seguridad/seguridad.service';
import { ActualizarViajeDto, BuscarViajesDto, CalificarDto, CambiarEstadoDto, ProgramarViajesDto, TarifaDto } from './viajes.dto';

/** Roles autorizados a llevar un viaje a cada estado (además de la propiedad del viaje). */
const PERMISOS_ESTADO: Partial<Record<EstadoViaje, Rol[]>> = {
  [EstadoViaje.RETRASADO]: [Rol.OPERADOR, Rol.CAPITAN, Rol.ADMIN],
  [EstadoViaje.ABORDANDO]: [Rol.OPERADOR, Rol.CAPITAN, Rol.ADMIN],
  [EstadoViaje.EN_NAVEGACION]: [Rol.AUTORIDAD, Rol.ADMIN],
  [EstadoViaje.ARRIBADO]: [Rol.CAPITAN, Rol.OPERADOR, Rol.AUTORIDAD, Rol.ADMIN],
  [EstadoViaje.FINALIZADO]: [Rol.OPERADOR, Rol.ADMIN],
  [EstadoViaje.CANCELADO]: [Rol.OPERADOR, Rol.AUTORIDAD, Rol.ADMIN],
  [EstadoViaje.EN_EMERGENCIA]: [Rol.CAPITAN, Rol.AUTORIDAD, Rol.ADMIN],
};

const RELACIONES = { ruta: { origen: true, destino: true }, embarcacion: { operador: true }, capitan: true } as const;

@Injectable()
export class ViajesService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Viaje) private readonly viajes: Repository<Viaje>,
    @InjectRepository(Ruta) private readonly rutas: Repository<Ruta>,
    @InjectRepository(Embarcacion) private readonly lanchas: Repository<Embarcacion>,
    @InjectRepository(Usuario) private readonly usuarios: Repository<Usuario>,
    @InjectRepository(Empresa) private readonly empresas: Repository<Empresa>,
    @InjectRepository(Tiquete) private readonly tiquetes: Repository<Tiquete>,
    @InjectRepository(Calificacion) private readonly calificaciones: Repository<Calificacion>,
    private readonly seguridad: SeguridadService,
    private readonly reservas: ReservasService,
    private readonly notificaciones: NotificacionesService,
    private readonly realtime: RealtimeService,
    private readonly auditoria: AuditoriaService,
  ) {}

  async cargar(idViaje: string): Promise<Viaje> {
    const v = await this.viajes.findOne({ where: { idViaje }, relations: RELACIONES });
    if (!v) throw new NotFoundException('Viaje no encontrado');
    return v;
  }

  vista(v: Viaje, indice?: ResultadoIndice, calif?: { promedio: number; total: number }) {
    const duracionMin = Math.round((new Date(v.fechaHoraArriboEstimada).getTime() - new Date(v.fechaHoraSalida).getTime()) / 60_000);
    const ocupacion = 1 - v.cuposDisponibles / v.capacidad;
    return {
      ...vistaViajeCorta(v),
      estadoEtiqueta: etiquetaEstado(v.estado as EstadoViaje),
      tarifaCop: v.tarifaCop,
      tarifaComunitariaCop: v.tarifaComunitariaCop,
      capacidad: v.capacidad,
      cuposDisponibles: v.cuposDisponibles,
      abordados: v.abordados,
      estadoCupos: v.cuposDisponibles === 0 ? 'AGOTADO' : v.cuposDisponibles < 6 || ocupacion > 0.8 ? 'POCOS' : 'DISPONIBLE',
      duracionMin,
      distanciaMillas: v.ruta?.distanciaMillas,
      zona: v.ruta?.zona,
      marAbierto: v.ruta?.marAbierto,
      motivoEstado: v.motivoEstado,
      embarcacion: v.embarcacion
        ? { matricula: v.embarcacion.matriculaDimar, nombre: v.embarcacion.nombreLancha, tipo: v.embarcacion.tipo, capacidad: v.embarcacion.capacidadPasajeros, velocidadCruceroNudos: v.embarcacion.velocidadCruceroNudos, motores: v.embarcacion.numeroMotores, potenciaHp: v.embarcacion.potenciaMotoresHp }
        : undefined,
      capitan: v.capitan ? { idUsuario: v.capitan.idUsuario, nombre: v.capitan.nombreCompleto, licencia: v.capitan.licenciaDimar, aniosExperiencia: v.capitan.aniosExperiencia } : undefined,
      indiceSeguridad: indice ? { score: indice.score, clasificacion: indice.clasificacion, semaforo: indice.semaforo, recomendacion: indice.recomendacion, advertencia: indice.advertencia, restringido: indice.restringido } : { score: v.scoreSeguridad },
      calificacionEmpresa: calif ?? null,
      manifiestoGeneradoAt: v.manifiestoGeneradoAt,
      zarpeAutorizadoAt: v.zarpeAutorizadoAt,
      horaZarpeReal: v.horaZarpeReal,
      horaArriboReal: v.horaArriboReal,
    };
  }

  private async calificacionesPorEmpresa(): Promise<Map<string, { promedio: number; total: number }>> {
    const filas: { operador_id: string; promedio: string; total: string }[] = await this.ds.query(
      `SELECT e.operador_id, AVG(c.puntuacion) AS promedio, COUNT(*) AS total FROM calificaciones c JOIN viajes v ON v.id_viaje = c.viaje_id JOIN embarcaciones e ON e.matricula_dimar = v.matricula_lancha GROUP BY e.operador_id`,
    );
    return new Map(filas.map((f) => [f.operador_id, { promedio: Math.round(Number(f.promedio) * 10) / 10, total: Number(f.total) }]));
  }

  // ======================= CU-01: búsqueda de itinerarios =======================

  async buscar(q: BuscarViajesDto) {
    const hoy = fechaColombia();
    const fecha = q.fecha ?? hoy;
    if (fecha < hoy) throw new BadRequestException('RN-01: no se permiten búsquedas en fechas pasadas');
    const rutas = await this.rutas.find({ where: { origenId: q.origen, ...(q.destino ? { destinoId: q.destino } : {}), activa: true }, relations: { origen: true, destino: true } });
    if (!rutas.length) return { fecha, puertoCerrado: null, resultados: [], sugerencias: [], mensaje: 'No hay rutas registradas entre esos muelles' };

    // Flujo 4b: puerto cerrado por Capitanía
    const ordenes = await this.seguridad.ordenesActivas();
    if (q.destino) {
      const cierre = await this.seguridad.cierreAplicable(rutas[0]);
      if (cierre) return { fecha, puertoCerrado: { motivo: cierre.motivo, desde: cierre.createdAt, mensaje: 'Puerto cerrado por condiciones meteorológicas adversas' }, resultados: [], sugerencias: [] };
    }

    const { desde, hasta } = rangoDiaColombia(fecha);
    const minimo = new Date(Math.max(desde.getTime(), Date.now() + 15 * 60_000)); // RN-02
    const qb = this.viajes
      .createQueryBuilder('v')
      .leftJoinAndSelect('v.ruta', 'ruta')
      .leftJoinAndSelect('ruta.origen', 'origen')
      .leftJoinAndSelect('ruta.destino', 'destino')
      .leftJoinAndSelect('v.embarcacion', 'e')
      .leftJoinAndSelect('e.operador', 'o')
      .leftJoinAndSelect('v.capitan', 'c')
      .where('v.codigo_ruta IN (:...rutas)', { rutas: rutas.map((r) => r.codigoRuta) })
      .andWhere('v.fecha_hora_salida >= :min AND v.fecha_hora_salida < :hasta', { min: minimo, hasta })
      .andWhere('v.estado IN (:...est)', { est: ESTADOS_VENTA_ABIERTA })
      .andWhere(`o.estado = 'APROBADA'`);
    if (q.precioMax) qb.andWhere('v.tarifa_cop <= :p', { p: q.precioMax });
    if (q.empresa) qb.andWhere('o.id_empresa = :emp', { emp: q.empresa });
    if (q.tipoEmbarcacion) qb.andWhere('e.tipo = :tipo', { tipo: q.tipoEmbarcacion });
    let lista = await qb.getMany();

    if (q.horaDesde) lista = lista.filter((v) => horaColombia(new Date(v.fechaHoraSalida)) >= q.horaDesde!);
    if (q.horaHasta) lista = lista.filter((v) => horaColombia(new Date(v.fechaHoraSalida)) <= q.horaHasta!);
    if (q.duracionMax) lista = lista.filter((v) => (new Date(v.fechaHoraArriboEstimada).getTime() - new Date(v.fechaHoraSalida).getTime()) / 60_000 <= q.duracionMax!);

    const clima = await this.seguridad.climaActual();
    const calif = await this.calificacionesPorEmpresa();
    const resultados: (ReturnType<ViajesService['vista']> & { alcanzaParaPasajeros: boolean; ventaBloqueada: boolean })[] = [];
    for (const v of lista) {
      const indice = await this.seguridad.indiceViaje(v, { clima, ordenes });
      const vista = this.vista(v, indice, calif.get(v.embarcacion.operadorId));
      resultados.push({ ...vista, alcanzaParaPasajeros: v.cuposDisponibles >= (q.pasajeros ?? 1), ventaBloqueada: indice.restringido });
    }
    const orden = q.orden ?? 'salida';
    const cmp: Record<string, (a: (typeof resultados)[0], b: (typeof resultados)[0]) => number> = {
      salida: (a, b) => new Date(a.fechaHoraSalida).getTime() - new Date(b.fechaHoraSalida).getTime(),
      precio: (a, b) => a.tarifaCop - b.tarifaCop,
      duracion: (a, b) => a.duracionMin - b.duracionMin,
      seguridad: (a, b) => (b.indiceSeguridad.score ?? 0) - (a.indiceSeguridad.score ?? 0),
      cupos: (a, b) => b.cuposDisponibles - a.cuposDisponibles,
    };
    resultados.sort(cmp[orden] ?? cmp.salida);

    // Flujo 4a: sin viajes → sugerir próximas fechas
    let sugerencias: { fecha: string; viajes: number }[] = [];
    if (!resultados.length) {
      sugerencias = (
        await this.ds.query(
          `SELECT to_char(v.fecha_hora_salida AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD') AS fecha, COUNT(*)::int AS viajes
           FROM viajes v WHERE v.codigo_ruta = ANY($1) AND v.fecha_hora_salida >= $2 AND v.estado = ANY($3)
           GROUP BY 1 ORDER BY 1 LIMIT 3`,
          [rutas.map((r) => r.codigoRuta), hasta, ESTADOS_VENTA_ABIERTA],
        )
      ).map((f: { fecha: string; viajes: number }) => ({ fecha: f.fecha, viajes: f.viajes }));
    }
    return { fecha, puertoCerrado: null, resultados, sugerencias };
  }

  async detallePublico(idViaje: string) {
    const v = await this.cargar(idViaje);
    const indice = await this.seguridad.indiceViaje(v);
    const calif = await this.calificacionesPorEmpresa();
    return { ...this.vista(v, indice, calif.get(v.embarcacion.operadorId)), trazado: lineStringACoords(v.ruta.trazadoCanal as never), tasaMuelleCop: v.ruta.origen.tasaUsoCop };
  }

  /** RF14: mapa de asientos con disponibilidad. */
  async asientos(idViaje: string) {
    const v = await this.viajes.findOne({ where: { idViaje } });
    if (!v) throw new NotFoundException('Viaje no encontrado');
    const ts = await this.tiquetes.find({ where: { viajeId: idViaje, estado: In([EstadoTiquete.RESERVADO, EstadoTiquete.PAGADO, EstadoTiquete.ABORDADO]) } });
    return {
      idViaje,
      capacidad: v.capacidad,
      columnas: 4,
      filas: Math.ceil(v.capacidad / 4),
      asientos: Array.from({ length: v.capacidad }, (_, i) => etiquetaAsiento(i)),
      ocupados: ts.filter((t) => t.estado !== EstadoTiquete.RESERVADO).map((t) => t.asiento),
      bloqueados: ts.filter((t) => t.estado === EstadoTiquete.RESERVADO).map((t) => t.asiento),
      cuposDisponibles: v.cuposDisponibles,
    };
  }

  // ======================= RF40-RF42: programación por la empresa =======================

  private async empresaAprobada(u: UsuarioToken): Promise<Empresa> {
    if (!u.empresaId) throw new ForbiddenException('Usuario sin empresa');
    const e = await this.empresas.findOne({ where: { idEmpresa: u.empresaId } });
    if (!e || e.estado !== 'APROBADA') throw new ForbiddenException('La empresa debe estar aprobada por el administrador para programar viajes');
    return e;
  }

  async programar(dto: ProgramarViajesDto, u: UsuarioToken) {
    const empresa = await this.empresaAprobada(u);
    const ruta = await this.rutas.findOne({ where: { codigoRuta: dto.codigoRuta, activa: true } });
    if (!ruta) throw new NotFoundException('Ruta no encontrada o inactiva');
    const lancha = await this.lanchas.findOne({ where: { matriculaDimar: dto.matriculaLancha } });
    if (!lancha || lancha.operadorId !== empresa.idEmpresa) throw new ForbiddenException('La embarcación no pertenece a su empresa');
    if (lancha.estado !== 'OPERATIVA') throw new ConflictException(`La embarcación está en estado ${lancha.estado}`);
    if (lancha.chalecosCertificados < lancha.capacidadPasajeros) throw new ConflictException('Chalecos certificados insuficientes para la capacidad de la embarcación');
    const capitan = await this.usuarios.findOne({ where: { idUsuario: dto.capitanId, rol: Rol.CAPITAN } });
    if (!capitan || capitan.empresaId !== empresa.idEmpresa || !capitan.activo) throw new ForbiddenException('El capitán no pertenece a su empresa o está inactivo');

    // fechas a programar
    const fechas: string[] = [];
    const fin = dto.hastaFecha ?? dto.fecha;
    if (fin < dto.fecha) throw new BadRequestException('La fecha final debe ser posterior a la inicial');
    for (let d = new Date(`${dto.fecha}T12:00:00-05:00`); fechaColombia(d) <= fin; d = new Date(d.getTime() + 86_400_000)) {
      if (!dto.diasSemana?.length || dto.diasSemana.includes(d.getUTCDay())) fechas.push(fechaColombia(d));
      if (fechas.length > 100) break;
    }
    const duracion = dto.duracionMin ?? ruta.tiempoPromedioMin;
    const salidas = fechas.flatMap((f) => dto.horas.map((h) => new Date(`${f}T${h}:00-05:00`))).filter((s) => s.getTime() > Date.now() + 10 * 60_000);
    if (!salidas.length) throw new BadRequestException('Todas las salidas indicadas están en el pasado');
    if (salidas.length > 200) throw new BadRequestException('Máximo 200 viajes por programación');

    const creados: Viaje[] = [];
    const omitidos: { salida: Date; motivo: string }[] = [];
    for (const salida of salidas) {
      const llegada = new Date(salida.getTime() + duracion * 60_000);
      const fecha = salida.toISOString().slice(0, 10);
      if (lancha.fechaVenceInspeccion < fecha) {
        omitidos.push({ salida, motivo: 'Inspección DIMAR vencida para esa fecha' });
        continue;
      }
      if (capitan.vigenciaCertificado && capitan.vigenciaCertificado < fecha) {
        omitidos.push({ salida, motivo: 'Certificado del capitán vencido para esa fecha' });
        continue;
      }
      const choque = await this.viajes
        .createQueryBuilder('v')
        .where('v.estado NOT IN (:...fin)', { fin: [EstadoViaje.CANCELADO, EstadoViaje.FINALIZADO] })
        .andWhere(new Brackets((w) => w.where('v.matricula_lancha = :m', { m: lancha.matriculaDimar }).orWhere('v.capitan_id = :c', { c: capitan.idUsuario })))
        .andWhere('v.fecha_hora_salida < :llegada AND v.fecha_hora_arribo_estimada > :salida', { llegada, salida })
        .getOne();
      if (choque) {
        omitidos.push({ salida, motivo: 'La embarcación o el capitán ya tienen un viaje en ese horario' });
        continue;
      }
      const v = await this.viajes.save(
        this.viajes.create({
          codigoRuta: ruta.codigoRuta,
          matriculaLancha: lancha.matriculaDimar,
          capitanId: capitan.idUsuario,
          fechaHoraSalida: salida,
          fechaHoraArriboEstimada: llegada,
          tarifaCop: dto.tarifaCop,
          tarifaComunitariaCop: dto.tarifaComunitariaCop ?? Math.round((dto.tarifaCop * 0.7) / 1000) * 1000,
          capacidad: lancha.capacidadPasajeros,
          cuposDisponibles: lancha.capacidadPasajeros,
          abordados: 0,
          estado: EstadoViaje.PROGRAMADO,
          retrasoMin: 0,
          scoreSeguridad: 100,
        }),
      );
      creados.push(v);
    }
    await this.auditoria.registrar({ usuarioId: u.sub, rol: u.rol, accion: 'PROGRAMAR_VIAJES', recurso: ruta.codigoRuta, detalle: { creados: creados.length, omitidos: omitidos.length } });
    await this.seguridad.recalcularProximos(false);
    return { creados: creados.length, omitidos, viajes: creados.map((v) => ({ idViaje: v.idViaje, fechaHoraSalida: v.fechaHoraSalida })) };
  }

  private verificarPropiedad(v: Viaje, u: UsuarioToken) {
    if (u.rol === Rol.ADMIN || u.rol === Rol.AUTORIDAD) return;
    if (u.rol === Rol.OPERADOR && v.embarcacion?.operadorId === u.empresaId) return;
    if (u.rol === Rol.CAPITAN && v.capitanId === u.sub) return;
    throw new ForbiddenException('No tiene permisos sobre este viaje');
  }

  /** RF41: establecer o modificar el precio (no afecta tiquetes ya vendidos). */
  async actualizarTarifa(idViaje: string, dto: TarifaDto, u: UsuarioToken) {
    const v = await this.cargar(idViaje);
    if (u.rol !== Rol.ADMIN && (u.rol !== Rol.OPERADOR || v.embarcacion.operadorId !== u.empresaId)) throw new ForbiddenException('No tiene permisos sobre este viaje');
    if (![EstadoViaje.PROGRAMADO, EstadoViaje.RETRASADO].includes(v.estado as EstadoViaje)) throw new ConflictException('Sólo se puede cambiar la tarifa de viajes programados');
    await this.viajes.update(idViaje, { tarifaCop: dto.tarifaCop, tarifaComunitariaCop: dto.tarifaComunitariaCop ?? Math.round((dto.tarifaCop * 0.7) / 1000) * 1000 });
    return this.detallePublico(idViaje);
  }

  async actualizar(idViaje: string, dto: ActualizarViajeDto, u: UsuarioToken) {
    const v = await this.cargar(idViaje);
    if (u.rol !== Rol.ADMIN && (u.rol !== Rol.OPERADOR || v.embarcacion.operadorId !== u.empresaId)) throw new ForbiddenException('No tiene permisos sobre este viaje');
    if (![EstadoViaje.PROGRAMADO, EstadoViaje.RETRASADO].includes(v.estado as EstadoViaje)) throw new ConflictException('Sólo se pueden modificar viajes programados');
    const cambios: Partial<Viaje> = {};
    if (dto.capitanId) {
      const c = await this.usuarios.findOne({ where: { idUsuario: dto.capitanId, rol: Rol.CAPITAN } });
      if (!c || c.empresaId !== v.embarcacion.operadorId) throw new BadRequestException('Capitán inválido para esta empresa');
      cambios.capitanId = c.idUsuario;
    }
    if (dto.fechaHoraSalida) {
      const salida = new Date(dto.fechaHoraSalida);
      if (salida.getTime() < Date.now()) throw new BadRequestException('La nueva hora de salida está en el pasado');
      const dur = new Date(v.fechaHoraArriboEstimada).getTime() - new Date(v.fechaHoraSalida).getTime();
      cambios.fechaHoraSalida = salida;
      cambios.fechaHoraArriboEstimada = new Date(salida.getTime() + dur);
    }
    await this.viajes.update(idViaje, cambios);
    if (cambios.fechaHoraSalida) {
      await this.notificaciones.notificarPasajerosViaje(idViaje, { titulo: 'Cambio de horario', mensaje: `${v.ruta.nombre}: la nueva hora de salida es ${horaColombia(cambios.fechaHoraSalida)}.`, tipo: 'VIAJE' }, ['APP', 'PUSH', 'SMS']);
    }
    return this.detallePublico(idViaje);
  }

  /** RF42: asientos vendidos y disponibles. */
  async ocupacion(idViaje: string, u: UsuarioToken) {
    const v = await this.cargar(idViaje);
    this.verificarPropiedad(v, u);
    const ts = await this.tiquetes.find({ where: { viajeId: idViaje, estado: In([EstadoTiquete.RESERVADO, EstadoTiquete.PAGADO, EstadoTiquete.ABORDADO]) }, order: { asiento: 'ASC' } });
    const [ventas] = await this.ds.query(
      `SELECT COALESCE(SUM(total_pagar),0)::numeric AS recaudo, COALESCE(SUM(comision_plataforma),0)::numeric AS comision FROM reservas WHERE viaje_id = $1 AND estado_pago = 'APROBADO'`,
      [idViaje],
    );
    return {
      viaje: this.vista(v),
      capacidad: v.capacidad,
      vendidos: ts.filter((t) => t.estado !== EstadoTiquete.RESERVADO).length,
      reservadosSinPagar: ts.filter((t) => t.estado === EstadoTiquete.RESERVADO).length,
      abordados: ts.filter((t) => t.estado === EstadoTiquete.ABORDADO).length,
      disponibles: v.cuposDisponibles,
      recaudoCop: Number(ventas.recaudo),
      comisionCop: Number(ventas.comision),
      asientos: Array.from({ length: v.capacidad }, (_, i) => {
        const a = etiquetaAsiento(i);
        const t = ts.find((x) => x.asiento === a);
        return { asiento: a, estado: t?.estado ?? 'LIBRE', pasajero: t?.nombrePasajero ?? null };
      }),
    };
  }

  /** RF44: lista de pasajeros con reserva. */
  async pasajeros(idViaje: string, u: UsuarioToken) {
    const v = await this.cargar(idViaje);
    this.verificarPropiedad(v, u);
    const ts = await this.tiquetes.find({ where: { viajeId: idViaje, estado: In([EstadoTiquete.PAGADO, EstadoTiquete.ABORDADO, EstadoTiquete.RESERVADO]) }, relations: { reserva: true }, order: { asiento: 'ASC' } });
    return {
      viaje: this.vista(v),
      pasajeros: ts.map((t) => ({
        idTiquete: t.idTiquete,
        asiento: t.asiento,
        nombre: t.nombrePasajero,
        documento: t.documento,
        edad: t.edad,
        tipoTarifa: t.tipoTarifa,
        telefonoEmergencia: t.telefonoEmergencia,
        estado: t.estado,
        abordadoAt: t.abordadoAt,
        codigoReserva: t.reserva.codigo,
        estadoPago: t.reserva.estadoPago,
      })),
    };
  }

  // ======================= RF43 / Figura 8.3: ciclo de vida =======================

  async cambiarEstado(idViaje: string, dto: CambiarEstadoDto, u: UsuarioToken) {
    const v = await this.cargar(idViaje);
    const destino = dto.estado as EstadoViaje;
    if (!PERMISOS_ESTADO[destino]?.includes(u.rol)) throw new ForbiddenException(`Su rol no puede llevar el viaje a ${destino}`);
    this.verificarPropiedad(v, u);
    if (destino === EstadoViaje.EN_NAVEGACION && v.estado === EstadoViaje.ABORDANDO) return this.autorizarZarpe(idViaje, u);
    validarTransicion(v.estado as EstadoViaje, destino);
    if (destino === EstadoViaje.CANCELADO && !dto.motivo) throw new BadRequestException('Indique el motivo de la cancelación');

    const cambios: Partial<Viaje> = { estado: destino, motivoEstado: dto.motivo ?? null };
    if (destino === EstadoViaje.RETRASADO) {
      if (!dto.retrasoMin) throw new BadRequestException('Indique los minutos de retraso');
      cambios.retrasoMin = dto.retrasoMin;
      cambios.fechaHoraArriboEstimada = new Date(new Date(v.fechaHoraArriboEstimada).getTime() + (dto.retrasoMin - v.retrasoMin) * 60_000);
    }
    if (destino === EstadoViaje.ARRIBADO) cambios.horaArriboReal = new Date();
    await this.viajes.update(idViaje, cambios);
    await this.auditoria.registrar({ usuarioId: u.sub, rol: u.rol, accion: `VIAJE_${destino}`, recurso: idViaje, detalle: { desde: v.estado, motivo: dto.motivo } });

    let reembolsadas = 0;
    if (destino === EstadoViaje.CANCELADO) reembolsadas = await this.reservas.reembolsarViajeCancelado(idViaje, dto.motivo!);
    await this.difundirEstado(idViaje, v, destino, dto);
    return { ...(await this.detallePublico(idViaje)), reservasReembolsadas: reembolsadas };
  }

  private async difundirEstado(idViaje: string, v: Viaje, destino: EstadoViaje, dto: { motivo?: string; retrasoMin?: number }) {
    const hora = horaColombia(new Date(v.fechaHoraSalida));
    const mensajes: Partial<Record<EstadoViaje, string>> = {
      RETRASADO: `Tu viaje ${v.ruta.nombre} de las ${hora} presenta un retraso de ${dto.retrasoMin} minutos. ${dto.motivo ?? ''}`,
      ABORDANDO: `Inició el abordaje de ${v.embarcacion.nombreLancha} en ${v.ruta.origen.nombre}. Ten listo tu código QR.`,
      ARRIBADO: `${v.embarcacion.nombreLancha} arribó a ${v.ruta.destino.nombre}. ¡Gracias por viajar seguro! Califica el servicio.`,
      CANCELADO: `Tu viaje ${v.ruta.nombre} de las ${hora} fue cancelado: ${dto.motivo}. El reembolso es automático.`,
    };
    if (mensajes[destino]) {
      await this.notificaciones.notificarPasajerosViaje(idViaje, { titulo: `Viaje ${etiquetaEstado(destino).toLowerCase()}`, mensaje: mensajes[destino]!.trim(), tipo: 'VIAJE' }, destino === EstadoViaje.ABORDANDO ? ['APP', 'PUSH'] : ['APP', 'PUSH', 'SMS']);
    }
    const evento = { idViaje, estado: destino, estadoEtiqueta: etiquetaEstado(destino), motivo: dto.motivo ?? null, retrasoMin: dto.retrasoMin ?? null };
    this.realtime.aViaje(idViaje, 'viaje:estado', evento);
    this.realtime.aFlota('viaje:estado', evento, v.embarcacion.operadorId);
  }

  // ======================= CU-07: manifiesto y zarpe =======================

  async generarManifiesto(idViaje: string, chalecos: number, u: UsuarioToken) {
    const v = await this.cargar(idViaje);
    if (![Rol.OPERADOR, Rol.CAPITAN, Rol.ADMIN].includes(u.rol)) throw new ForbiddenException('Sólo el despachador o el capitán generan el manifiesto');
    this.verificarPropiedad(v, u);
    if (v.estado !== EstadoViaje.ABORDANDO) throw new ConflictException('El manifiesto se genera durante el abordaje');
    if (v.abordados < 1) throw new ConflictException('No hay pasajeros abordados');
    if (v.abordados > v.capacidad) throw new ConflictException('Sobrecupo detectado: no se puede emitir el manifiesto');
    if (chalecos < v.abordados) throw new ConflictException(`Chalecos colocados (${chalecos}) no coinciden con personas a bordo (${v.abordados})`);
    if (v.embarcacion.chalecosCertificados < v.abordados) throw new ConflictException('La embarcación no tiene chalecos certificados suficientes');
    await this.viajes.update(idViaje, { manifiestoGeneradoAt: new Date(), chalecosVerificados: chalecos });
    const manifiesto = await this.manifiesto(idViaje, u);
    this.realtime.aFlota('zarpe:solicitado', { idViaje, ruta: v.ruta.nombre, embarcacion: v.embarcacion.nombreLancha, abordados: v.abordados }, v.embarcacion.operadorId);
    return manifiesto;
  }

  async manifiesto(idViaje: string, u: UsuarioToken) {
    const v = await this.cargar(idViaje);
    this.verificarPropiedad(v, u);
    const abordo = await this.tiquetes.find({ where: { viajeId: idViaje, estado: EstadoTiquete.ABORDADO }, order: { asiento: 'ASC' } });
    const autorizo = v.zarpeAutorizadoPor ? await this.usuarios.findOne({ where: { idUsuario: v.zarpeAutorizadoPor } }) : null;
    return {
      viaje: this.vista(v),
      empresa: { razonSocial: v.embarcacion.operador.razonSocial, nit: v.embarcacion.operador.nit, habilitacion: v.embarcacion.operador.habilitacionMintransporte },
      embarcacion: { matricula: v.embarcacion.matriculaDimar, nombre: v.embarcacion.nombreLancha, capacidad: v.capacidad, chalecosCertificados: v.embarcacion.chalecosCertificados, inspeccionVence: v.embarcacion.fechaVenceInspeccion },
      capitan: { nombre: v.capitan.nombreCompleto, licencia: v.capitan.licenciaDimar, documento: v.capitan.numDocumento },
      pasajeros: abordo.map((t, i) => ({ n: i + 1, nombre: t.nombrePasajero, documento: t.documento, edad: t.edad, asiento: t.asiento, tipoTarifa: t.tipoTarifa, seguroFluvial: true, telefonoEmergencia: t.telefonoEmergencia })),
      totalABordo: abordo.length,
      chalecosVerificados: v.chalecosVerificados,
      generadoAt: v.manifiestoGeneradoAt,
      zarpe: v.zarpeAutorizadoAt ? { autorizadoAt: v.zarpeAutorizadoAt, autorizadoPor: autorizo?.nombreCompleto } : null,
    };
  }

  /** CU-07 pasos 7-8: el inspector DIMAR autoriza el zarpe → EN_NAVEGACION. */
  async autorizarZarpe(idViaje: string, u: UsuarioToken) {
    const v = await this.cargar(idViaje);
    if (![Rol.AUTORIDAD, Rol.ADMIN].includes(u.rol)) throw new ForbiddenException('Sólo la Autoridad Marítima autoriza zarpes');
    validarTransicion(v.estado as EstadoViaje, EstadoViaje.EN_NAVEGACION);
    if (v.estado === EstadoViaje.ABORDANDO) {
      if (!v.manifiestoGeneradoAt) throw new ConflictException('El despachador aún no ha generado el manifiesto de zarpe');
      if (v.abordados > v.capacidad) throw new ConflictException('Sobrecupo: zarpe no autorizado');
      const indice = await this.seguridad.indiceViaje(v);
      if (indice.restringido) throw new ConflictException(`Zarpe no autorizado: ${indice.advertencia}`);
    }
    const ahora = new Date();
    await this.viajes.update(idViaje, {
      estado: EstadoViaje.EN_NAVEGACION,
      zarpeAutorizadoPor: v.zarpeAutorizadoPor ?? u.sub,
      zarpeAutorizadoAt: v.zarpeAutorizadoAt ?? ahora,
      horaZarpeReal: v.horaZarpeReal ?? ahora,
      fechaHoraArriboEstimada: v.estado === EstadoViaje.ABORDANDO ? new Date(ahora.getTime() + v.ruta.tiempoPromedioMin * 60_000) : v.fechaHoraArriboEstimada,
      motivoEstado: null,
    });
    await this.auditoria.registrar({ usuarioId: u.sub, rol: u.rol, accion: 'ZARPE_AUTORIZADO', recurso: idViaje, detalle: { abordados: v.abordados } });
    if (v.estado === EstadoViaje.ABORDANDO) {
      await this.notificaciones.notificarPasajerosViaje(idViaje, { titulo: '¡Zarpamos!', mensaje: `${v.embarcacion.nombreLancha} zarpó hacia ${v.ruta.destino.comunidad}. Sigue la embarcación en tiempo real desde tu tiquete.`, tipo: 'VIAJE' });
    }
    const evento = { idViaje, estado: EstadoViaje.EN_NAVEGACION, estadoEtiqueta: etiquetaEstado(EstadoViaje.EN_NAVEGACION) };
    this.realtime.aViaje(idViaje, 'viaje:estado', evento);
    this.realtime.aFlota('viaje:estado', evento, v.embarcacion.operadorId);
    return this.detallePublico(idViaje);
  }

  // ======================= Consultas por rol =======================

  async viajesCapitan(u: UsuarioToken) {
    const { desde } = rangoDiaColombia(fechaColombia());
    const lista = await this.viajes
      .createQueryBuilder('v')
      .leftJoinAndSelect('v.ruta', 'ruta')
      .leftJoinAndSelect('ruta.origen', 'origen')
      .leftJoinAndSelect('ruta.destino', 'destino')
      .leftJoinAndSelect('v.embarcacion', 'e')
      .leftJoinAndSelect('e.operador', 'o')
      .leftJoinAndSelect('v.capitan', 'c')
      .where('v.capitan_id = :u', { u: u.sub })
      .andWhere(new Brackets((w) => w.where('v.fecha_hora_salida >= :desde', { desde }).orWhere('v.estado IN (:...activos)', { activos: [EstadoViaje.ABORDANDO, ...ESTADOS_EN_AGUA] })))
      .andWhere('v.estado NOT IN (:...fin)', { fin: [EstadoViaje.CANCELADO, EstadoViaje.FINALIZADO] })
      .orderBy('v.fecha_hora_salida', 'ASC')
      .limit(30)
      .getMany();
    return lista.map((v) => ({ ...this.vista(v), trazado: lineStringACoords(v.ruta.trazadoCanal as never) }));
  }

  async viajesEmpresa(u: UsuarioToken, desde?: string, hasta?: string, estado?: string) {
    const ini = rangoDiaColombia(desde ?? fechaColombia()).desde;
    const fin = rangoDiaColombia(hasta ?? fechaColombia(new Date(Date.now() + 6 * 86_400_000))).hasta;
    const qb = this.viajes
      .createQueryBuilder('v')
      .leftJoinAndSelect('v.ruta', 'ruta')
      .leftJoinAndSelect('ruta.origen', 'origen')
      .leftJoinAndSelect('ruta.destino', 'destino')
      .leftJoinAndSelect('v.embarcacion', 'e')
      .leftJoinAndSelect('e.operador', 'o')
      .leftJoinAndSelect('v.capitan', 'c')
      .where('v.fecha_hora_salida >= :ini AND v.fecha_hora_salida < :fin', { ini, fin })
      .orderBy('v.fecha_hora_salida', 'ASC')
      .limit(500);
    if (u.rol === Rol.OPERADOR) qb.andWhere('e.operador_id = :emp', { emp: u.empresaId });
    if (estado) qb.andWhere('v.estado = :estado', { estado });
    return (await qb.getMany()).map((v) => this.vista(v));
  }

  // ======================= RF35: calificaciones =======================

  async calificar(idViaje: string, dto: CalificarDto, u: UsuarioToken) {
    const v = await this.cargar(idViaje);
    if (![EstadoViaje.ARRIBADO, EstadoViaje.FINALIZADO].includes(v.estado as EstadoViaje)) throw new ConflictException('Sólo puede calificar viajes finalizados');
    const [tiene] = await this.ds.query(
      `SELECT 1 FROM tiquetes t JOIN reservas r ON r.id_reserva = t.reserva_id WHERE t.viaje_id = $1 AND r.usuario_id = $2 AND t.estado IN ('ABORDADO','PAGADO') LIMIT 1`,
      [idViaje, u.sub],
    );
    if (!tiene) throw new ForbiddenException('Sólo los pasajeros del viaje pueden calificarlo');
    if (await this.calificaciones.findOne({ where: { viajeId: idViaje, usuarioId: u.sub } })) throw new ConflictException('Ya calificó este viaje');
    return this.calificaciones.save(this.calificaciones.create({ viajeId: idViaje, usuarioId: u.sub, puntuacion: dto.puntuacion, comentario: dto.comentario ?? null }));
  }

  async calificacionesDeViaje(idViaje: string) {
    const v = await this.cargar(idViaje);
    const lista: { puntuacion: number; comentario: string | null; created_at: Date; nombre: string; codigo_ruta: string }[] = await this.ds.query(
      `SELECT c.puntuacion, c.comentario, c.created_at, split_part(u.nombre_completo, ' ', 1) AS nombre, v.codigo_ruta
       FROM calificaciones c JOIN usuarios u ON u.id_usuario = c.usuario_id JOIN viajes v ON v.id_viaje = c.viaje_id JOIN embarcaciones e ON e.matricula_dimar = v.matricula_lancha
       WHERE e.operador_id = $1 ORDER BY c.created_at DESC LIMIT 20`,
      [v.embarcacion.operadorId],
    );
    const calif = (await this.calificacionesPorEmpresa()).get(v.embarcacion.operadorId) ?? null;
    return { empresa: v.embarcacion.operador.razonSocial, resumen: calif, opiniones: lista };
  }
}
