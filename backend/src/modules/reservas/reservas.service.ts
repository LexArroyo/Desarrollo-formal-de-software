import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { CONFIG } from '../../config';
import { UsuarioToken } from '../../common/auth';
import { codigoAleatorio, formatoCop, horaColombia, indiceAsiento } from '../../common/util';
import { EstadoPago, EstadoTiquete, EstadoViaje, MetodoPago, Rol } from '../../domain/enums';
import { ESTADOS_VENTA_ABIERTA } from '../../domain/estado-viaje';
import { AuditoriaService } from '../../infrastructure/audit/auditoria.service';
import { CacheService } from '../../infrastructure/cache/cache.service';
import { Alerta, Promocion, Reserva, Tiquete, Transaccion, Usuario, Viaje } from '../../infrastructure/database/entities';
import { NotificacionesService } from '../../infrastructure/notifications/notificaciones.service';
import { PasarelaPagosService } from '../../infrastructure/payments/pasarela-pagos.service';
import { RealtimeService } from '../../infrastructure/realtime/realtime.service';
import { QrService } from '../../infrastructure/security/qr.service';
import { SeguridadService } from '../seguridad/seguridad.service';
import { CotizarDto, CrearReservaDto, PagarDto, VentaTaquillaDto } from './reservas.dto';

/** RN-04: menores de 2 años se registran con la tarifa del seguro fluvial. */
export const SEGURO_INFANTE_COP = 5000;

/** TypeORM devuelve [filas, n] para UPDATE/DELETE ... RETURNING en PostgreSQL. */
export function filasDe<T = Record<string, unknown>>(res: unknown): T[] {
  if (Array.isArray(res) && res.length === 2 && Array.isArray(res[0]) && typeof res[1] === 'number') return res[0] as T[];
  return (res ?? []) as T[];
}

const fechaLarga = (d: Date) => new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', weekday: 'short', day: 'numeric', month: 'short' }).format(d);

export function vistaViajeCorta(v: Viaje) {
  return {
    idViaje: v.idViaje,
    codigoRuta: v.codigoRuta,
    ruta: v.ruta?.nombre,
    origen: v.ruta?.origen ? { idMuelle: v.ruta.origen.idMuelle, nombre: v.ruta.origen.nombre, comunidad: v.ruta.origen.comunidad } : undefined,
    destino: v.ruta?.destino ? { idMuelle: v.ruta.destino.idMuelle, nombre: v.ruta.destino.nombre, comunidad: v.ruta.destino.comunidad } : undefined,
    fechaHoraSalida: v.fechaHoraSalida,
    fechaHoraArriboEstimada: v.fechaHoraArriboEstimada,
    estado: v.estado,
    retrasoMin: v.retrasoMin,
    embarcacion: v.embarcacion ? { matricula: v.embarcacion.matriculaDimar, nombre: v.embarcacion.nombreLancha, tipo: v.embarcacion.tipo } : undefined,
    empresa: v.embarcacion?.operador ? { idEmpresa: v.embarcacion.operador.idEmpresa, razonSocial: v.embarcacion.operador.razonSocial, color: v.embarcacion.operador.color } : undefined,
    capitan: v.capitan ? { nombre: v.capitan.nombreCompleto } : undefined,
    scoreSeguridad: v.scoreSeguridad,
  };
}

@Injectable()
export class ReservasService {
  private readonly log = new Logger('Reservas');

  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Reserva) private readonly reservas: Repository<Reserva>,
    @InjectRepository(Tiquete) private readonly tiquetes: Repository<Tiquete>,
    @InjectRepository(Viaje) private readonly viajes: Repository<Viaje>,
    @InjectRepository(Promocion) private readonly promos: Repository<Promocion>,
    @InjectRepository(Transaccion) private readonly transacciones: Repository<Transaccion>,
    @InjectRepository(Usuario) private readonly usuarios: Repository<Usuario>,
    @InjectRepository(Alerta) private readonly alertas: Repository<Alerta>,
    private readonly seguridad: SeguridadService,
    private readonly cache: CacheService,
    private readonly qr: QrService,
    private readonly pasarela: PasarelaPagosService,
    private readonly notificaciones: NotificacionesService,
    private readonly realtime: RealtimeService,
    private readonly auditoria: AuditoriaService,
  ) {}

  // ======================= Utilidades =======================

  async cargarViaje(idViaje: string): Promise<Viaje> {
    const v = await this.viajes.findOne({ where: { idViaje }, relations: { ruta: { origen: true, destino: true }, embarcacion: { operador: true }, capitan: true } });
    if (!v) throw new NotFoundException('Viaje no encontrado');
    return v;
  }

  async detalle(idReserva: string) {
    const r = await this.reservas.findOne({
      where: { idReserva },
      relations: { tiquetes: true, viaje: { ruta: { origen: true, destino: true }, embarcacion: { operador: true }, capitan: true } },
      order: { tiquetes: { asiento: 'ASC' } },
    });
    if (!r) throw new NotFoundException('Reserva no encontrada');
    const { viaje, tiquetes, ...resto } = r;
    return { ...resto, viaje: vistaViajeCorta(viaje), tiquetes };
  }

  private puedeVerReserva(r: { usuarioId: string | null; viaje?: Viaje }, u: UsuarioToken | null): boolean {
    if (!u) return false;
    if (u.rol === Rol.ADMIN) return true;
    if (r.usuarioId === u.sub) return true;
    if (u.rol === Rol.OPERADOR && r.viaje?.embarcacion?.operadorId === u.empresaId) return true;
    return false;
  }

  /** Viajes alternativos de la misma ruta (CU-02 flujo 6a: ofrecer la siguiente lancha). */
  async alternativas(v: Viaje, cantidad: number) {
    const lista = await this.viajes
      .createQueryBuilder('v')
      .leftJoinAndSelect('v.embarcacion', 'e')
      .leftJoinAndSelect('e.operador', 'o')
      .where('v.codigo_ruta = :r', { r: v.codigoRuta })
      .andWhere('v.id_viaje <> :id', { id: v.idViaje })
      .andWhere('v.estado IN (:...est)', { est: ESTADOS_VENTA_ABIERTA })
      .andWhere('v.fecha_hora_salida > :d', { d: new Date(Date.now() + 15 * 60_000) })
      .andWhere('v.cupos_disponibles >= :n', { n: cantidad })
      .orderBy('v.fecha_hora_salida', 'ASC')
      .limit(3)
      .getMany();
    return lista.map((x) => ({ idViaje: x.idViaje, fechaHoraSalida: x.fechaHoraSalida, cuposDisponibles: x.cuposDisponibles, empresa: x.embarcacion?.operador?.razonSocial }));
  }

  // ======================= Cotización (RF17, RF18) =======================

  private async validarPromo(codigo?: string) {
    if (!codigo) return null;
    const p = await this.promos.findOne({ where: { codigo: codigo.trim().toUpperCase() } });
    const ahora = new Date();
    if (!p || !p.activa || p.validoDesde > ahora || p.validoHasta < ahora || (p.usosMaximos !== null && p.usos >= p.usosMaximos)) {
      throw new BadRequestException('El código promocional no es válido o está vencido');
    }
    return p;
  }

  async calcular(v: Viaje, pasajeros: { edad: number; tipoTarifa?: string }[], codigoPromo: string | undefined, comprador: Usuario | null, canal: 'APP' | 'TAQUILLA') {
    const lineas = pasajeros.map((p) => {
      const tipoTarifa = p.edad < 2 ? 'INFANTE' : p.tipoTarifa === 'COMUNITARIO' ? 'COMUNITARIO' : 'TURISTA';
      const valor = tipoTarifa === 'INFANTE' ? SEGURO_INFANTE_COP : tipoTarifa === 'COMUNITARIO' ? v.tarifaComunitariaCop : v.tarifaCop;
      return { tipoTarifa, valor };
    });
    if (canal === 'APP' && lineas.some((l) => l.tipoTarifa === 'COMUNITARIO')) {
      if (!comprador || comprador.tipoUsuario !== 'COMUNITARIO' || comprador.estadoVerificacion !== 'VERIFICADO') {
        throw new BadRequestException('La tarifa comunitaria requiere una cuenta comunitaria con documento verificado, o la compra asistida en taquilla.');
      }
    }
    const subtotal = lineas.reduce((s, l) => s + l.valor, 0);
    const tasaMuelle = (v.ruta?.origen?.tasaUsoCop ?? 0) * lineas.filter((l) => l.tipoTarifa !== 'INFANTE').length;
    const promo = await this.validarPromo(codigoPromo);
    let descuento = 0;
    if (promo) descuento = promo.porcentaje ? Math.round((subtotal * promo.porcentaje) / 100) : Math.min(promo.montoFijoCop ?? 0, subtotal);
    const total = subtotal + tasaMuelle - descuento;
    const comision = Math.round(((subtotal - descuento) * CONFIG.comisionPct) / 100);
    return { lineas, subtotal, tasaMuelle, descuento, total, comision, promo: promo ? { codigo: promo.codigo, descripcion: promo.descripcion } : null };
  }

  async cotizar(dto: CotizarDto, u: UsuarioToken | null) {
    const v = await this.cargarViaje(dto.viajeId);
    const comprador = u ? await this.usuarios.findOne({ where: { idUsuario: u.sub } }) : null;
    const precio = await this.calcular(v, dto.pasajeros, dto.codigoPromo, comprador, 'APP');
    return { viaje: vistaViajeCorta(v), ...precio };
  }

  // ======================= Reserva / bloqueo de cupos (CU-02 pasos 1-3) =======================

  private async validarVenta(v: Viaje, canal: 'APP' | 'TAQUILLA') {
    if (!ESTADOS_VENTA_ABIERTA.includes(v.estado as EstadoViaje)) throw new ConflictException(`El viaje no admite ventas (estado: ${v.estado})`);
    if (v.embarcacion?.operador?.estado !== 'APROBADA') throw new ConflictException('La empresa transportadora no está habilitada para vender');
    const minutos = (new Date(v.fechaHoraSalida).getTime() - Date.now()) / 60_000;
    if (canal === 'APP' && minutos < 15) throw new ConflictException('RN-02: los viajes que zarpan en menos de 15 minutos sólo pueden adquirirse en la taquilla del muelle');
    if (minutos < -10) throw new ConflictException('El viaje ya zarpó');
    const indice = await this.seguridad.indiceViaje(v);
    if (indice.restringido) throw new ConflictException(`Venta bloqueada: ${indice.advertencia}`);
  }

  async crearReserva(dto: CrearReservaDto | VentaTaquillaDto, u: UsuarioToken | null, canal: 'APP' | 'TAQUILLA' = 'APP') {
    const v = await this.cargarViaje(dto.viajeId);
    if (canal === 'TAQUILLA' && u?.rol === Rol.OPERADOR && v.embarcacion.operadorId !== u.empresaId) throw new ForbiddenException('El viaje pertenece a otra empresa');
    await this.validarVenta(v, canal);

    const asientos = dto.pasajeros.map((p) => p.asiento);
    if (new Set(asientos).size !== asientos.length) throw new BadRequestException('Hay asientos repetidos en la reserva');
    for (const a of asientos) {
      const i = indiceAsiento(a);
      if (i < 0 || i >= v.capacidad) throw new BadRequestException(`El asiento ${a} no existe en esta embarcación`);
    }
    const comprador = canal === 'APP' && u ? await this.usuarios.findOne({ where: { idUsuario: u.sub } }) : null;
    const precio = await this.calcular(v, dto.pasajeros, dto.codigoPromo, comprador, canal);

    const idReserva = randomUUID();
    const ttl = CONFIG.minutosBloqueo * 60_000;
    const candados: string[] = [];
    const liberarCandados = () => Promise.all(candados.map((c) => this.cache.liberarCandado(c, idReserva)));

    // 1) Candado distribuido por asiento (Redis SET NX PX) — evita que dos compradores paguen el mismo puesto
    for (const a of asientos) {
      const clave = `asiento:${v.idViaje}:${a}`;
      if (!(await this.cache.adquirirCandado(clave, idReserva, ttl))) {
        await liberarCandados();
        throw new ConflictException(`El asiento ${a} está siendo comprado por otro usuario. Elija otro asiento.`);
      }
      candados.push(clave);
    }

    // 2) Transacción atómica: descuenta cupos sólo si alcanzan (RN-03) e inserta tiquetes (índice único por asiento, RNF12)
    let codigo = codigoAleatorio('RS-');
    try {
      await this.ds.transaction(async (m) => {
        const res = filasDe(
          await m.query(
            `UPDATE viajes SET cupos_disponibles = cupos_disponibles - $2 WHERE id_viaje = $1 AND cupos_disponibles >= $2 AND estado = ANY($3) RETURNING cupos_disponibles`,
            [v.idViaje, dto.pasajeros.length, ESTADOS_VENTA_ABIERTA],
          ),
        );
        if (!res.length) throw new ConflictException({ statusCode: 409, message: 'Cupos agotados', alternativas: await this.alternativas(v, dto.pasajeros.length) });
        while (await m.getRepository(Reserva).exists({ where: { codigo } })) codigo = codigoAleatorio('RS-');
        const taquilla = dto as VentaTaquillaDto;
        await m.getRepository(Reserva).insert({
          idReserva,
          codigo,
          usuarioId: canal === 'APP' ? (u?.sub ?? null) : null,
          viajeId: v.idViaje,
          cantPasajeros: dto.pasajeros.length,
          subtotal: precio.subtotal,
          tasaMuelle: precio.tasaMuelle,
          descuento: precio.descuento,
          totalPagar: precio.total,
          comisionPlataforma: precio.comision,
          codigoPromo: precio.promo?.codigo ?? null,
          estadoPago: EstadoPago.PENDIENTE,
          canal,
          correoContacto: canal === 'TAQUILLA' ? (taquilla.correoContacto ?? null) : (comprador?.correo ?? null),
          telefonoContacto: canal === 'TAQUILLA' ? taquilla.telefonoContacto : (comprador?.telefono ?? null),
          expiraAt: new Date(Date.now() + ttl),
          montoReembolsado: 0,
        });
        await m.getRepository(Tiquete).insert(
          dto.pasajeros.map((p, i) => ({
            reservaId: idReserva,
            viajeId: v.idViaje,
            asiento: p.asiento,
            nombrePasajero: p.nombre.trim(),
            documento: p.documento.trim(),
            edad: p.edad,
            telefonoEmergencia: p.telefonoEmergencia,
            tipoTarifa: precio.lineas[i].tipoTarifa,
            valor: precio.lineas[i].valor,
            estado: EstadoTiquete.RESERVADO,
          })),
        );
      });
    } catch (e) {
      await liberarCandados();
      if ((e as { driverError?: { code?: string } }).driverError?.code === '23505') {
        throw new ConflictException({ statusCode: 409, message: 'Uno de los asientos seleccionados acaba de ser vendido. Elija otro asiento.', alternativas: await this.alternativas(v, dto.pasajeros.length) });
      }
      throw e;
    }
    this.realtime.aViaje(v.idViaje, 'asientos:actualizados', { idViaje: v.idViaje });
    return this.detalle(idReserva);
  }

  // ======================= Pago (CU-02 pasos 4-8, RNF11) =======================

  async pagar(idReserva: string, dto: PagarDto | { metodo: string }, idempotencyKey: string | null, u: UsuarioToken | null, interno = false) {
    if (idempotencyKey) {
      const previa = await this.transacciones.findOne({ where: { idempotencyKey } });
      if (previa) return { resultado: previa.estado, mensaje: 'Solicitud ya procesada (idempotente)', idempotente: true, reserva: await this.detalle(previa.reservaId) };
    }
    const qrRunner = this.ds.createQueryRunner();
    await qrRunner.connect();
    await qrRunner.startTransaction();
    let resultado: { estado: 'APROBADO' | 'RECHAZADO' | 'PENDIENTE'; referenciaExterna: string; mensaje: string };
    let fila: { id_reserva: string; viaje_id: string; usuario_id: string | null; estado_pago: string; expira_at: Date | null; total_pagar: string; codigo: string; codigo_promo: string | null; cant_pasajeros: number };
    let v: Viaje;
    try {
      [fila] = await qrRunner.query('SELECT * FROM reservas WHERE id_reserva = $1 FOR UPDATE', [idReserva]);
      if (!fila) throw new NotFoundException('Reserva no encontrada');
      v = await this.cargarViaje(fila.viaje_id);
      if (!interno && fila.usuario_id !== u?.sub) throw new ForbiddenException('La reserva pertenece a otro usuario');
      if (fila.estado_pago === EstadoPago.APROBADO) {
        await qrRunner.rollbackTransaction();
        return { resultado: 'APROBADO', mensaje: 'La reserva ya estaba pagada; no se realizó un nuevo cobro.', idempotente: true, reserva: await this.detalle(idReserva) };
      }
      if (fila.estado_pago !== EstadoPago.PENDIENTE) throw new ConflictException(`La reserva no está pendiente de pago (estado: ${fila.estado_pago})`);
      if (fila.expira_at && new Date(fila.expira_at) < new Date()) {
        await this.liberar(qrRunner.manager, idReserva, EstadoPago.EXPIRADO, EstadoTiquete.EXPIRADO);
        await qrRunner.commitTransaction();
        throw new ConflictException('El tiempo para pagar venció y los cupos fueron liberados. Intente de nuevo.');
      }
      const minutos = (new Date(v.fechaHoraSalida).getTime() - Date.now()) / 60_000;
      if (dto.metodo === MetodoPago.EFECTY && minutos < 180) throw new BadRequestException('El pago por Efecty requiere al menos 3 horas antes de la salida');
      if (dto.metodo === MetodoPago.TAQUILLA && minutos < 60) throw new BadRequestException('Reservar para pagar en taquilla requiere al menos 1 hora antes de la salida');

      const monto = Number(fila.total_pagar);
      resultado = await this.pasarela.cobrar({ ...(dto as PagarDto), metodo: dto.metodo as MetodoPago, monto, referencia: fila.codigo });
      await qrRunner.manager.getRepository(Transaccion).insert({
        reservaId: idReserva,
        tipo: 'PAGO',
        metodo: dto.metodo,
        monto,
        estado: resultado.estado,
        referenciaExterna: resultado.referenciaExterna,
        idempotencyKey,
        detalle: resultado.mensaje,
      });

      if (resultado.estado === 'APROBADO') {
        await qrRunner.query(`UPDATE reservas SET estado_pago = 'APROBADO', metodo_pago = $2, referencia_pago = $3, pagado_at = NOW(), expira_at = NULL WHERE id_reserva = $1`, [idReserva, dto.metodo, resultado.referenciaExterna]);
        const tiqs: { id_tiquete: string; viaje_id: string; asiento: string }[] = await qrRunner.query(`SELECT id_tiquete, viaje_id, asiento FROM tiquetes WHERE reserva_id = $1 AND estado = 'RESERVADO'`, [idReserva]);
        for (const t of tiqs) {
          const token = this.qr.firmarTiquete({ idTiquete: t.id_tiquete, viajeId: t.viaje_id, asiento: t.asiento }, v.matriculaLancha);
          await qrRunner.query(`UPDATE tiquetes SET estado = 'PAGADO', qr_token = $2 WHERE id_tiquete = $1`, [t.id_tiquete, token]);
        }
        if (fila.codigo_promo) await qrRunner.query(`UPDATE promociones SET usos = usos + 1 WHERE codigo = $1`, [fila.codigo_promo]);
      } else if (resultado.estado === 'PENDIENTE') {
        const salida = new Date(v.fechaHoraSalida).getTime();
        const expira = dto.metodo === MetodoPago.EFECTY ? Math.min(Date.now() + 24 * 3_600_000, salida - 2 * 3_600_000) : salida - 45 * 60_000;
        await qrRunner.query(`UPDATE reservas SET metodo_pago = $2, referencia_pago = $3, expira_at = $4 WHERE id_reserva = $1`, [idReserva, dto.metodo, resultado.referenciaExterna, new Date(expira)]);
      } else {
        // CU-02 flujo 5a: pago rechazado → se liberan los cupos bloqueados
        await this.liberar(qrRunner.manager, idReserva, EstadoPago.RECHAZADO, EstadoTiquete.CANCELADO);
      }
      await qrRunner.commitTransaction();
    } catch (e) {
      if (qrRunner.isTransactionActive) await qrRunner.rollbackTransaction();
      throw e;
    } finally {
      await qrRunner.release();
    }

    // Efectos posteriores a la confirmación
    const detalle = await this.detalle(idReserva);
    if (resultado.estado !== 'PENDIENTE') await this.liberarCandadosReserva(idReserva, v.idViaje, detalle.tiquetes.map((t) => t.asiento));
    this.realtime.aViaje(v.idViaje, 'asientos:actualizados', { idViaje: v.idViaje });
    await this.notificarResultadoPago(detalle, resultado.estado, resultado.mensaje, resultado.referenciaExterna);
    await this.auditoria.registrar({ usuarioId: u?.sub ?? null, rol: u?.rol ?? null, accion: `PAGO_${resultado.estado}`, recurso: detalle.codigo, detalle: { metodo: dto.metodo, total: detalle.totalPagar } });
    return { resultado: resultado.estado, mensaje: resultado.mensaje, referencia: resultado.referenciaExterna, reserva: detalle };
  }

  private async liberarCandadosReserva(idReserva: string, idViaje: string, asientos: string[]) {
    await Promise.all(asientos.map((a) => this.cache.liberarCandado(`asiento:${idViaje}:${a}`, idReserva)));
  }

  private async notificarResultadoPago(r: Awaited<ReturnType<ReservasService['detalle']>>, estado: string, mensaje: string, referencia: string) {
    const salida = new Date(r.viaje.fechaHoraSalida);
    const resumen = `${r.viaje.origen?.comunidad} → ${r.viaje.destino?.comunidad}, ${fechaLarga(salida)} ${horaColombia(salida)}, asientos ${r.tiquetes.map((t) => t.asiento).join(', ')}`;
    let titulo: string;
    let texto: string;
    if (estado === 'APROBADO') {
      titulo = `Compra confirmada ${r.codigo}`;
      texto = `${resumen}. Total ${formatoCop(r.totalPagar)}. Presenta tu código QR en el muelle 30 minutos antes de la salida.`;
    } else if (estado === 'PENDIENTE') {
      titulo = `Reserva ${r.codigo} pendiente de pago`;
      texto = `${resumen}. Referencia ${referencia}: ${mensaje} Total ${formatoCop(r.totalPagar)}.`;
    } else {
      titulo = `Pago rechazado — ${r.codigo}`;
      texto = `${mensaje} Los cupos fueron liberados; puedes intentarlo de nuevo.`;
    }
    const tipo = estado === 'APROBADO' ? 'COMPRA' : 'PAGO';
    if (r.usuarioId) {
      await this.notificaciones.notificarUsuario(r.usuarioId, { titulo, mensaje: texto, tipo, datos: { idReserva: r.idReserva } }, estado === 'RECHAZADO' ? ['APP'] : ['APP', 'EMAIL', 'SMS']);
    } else {
      if (r.telefonoContacto) await this.notificaciones.notificarDestino('SMS', r.telefonoContacto, { titulo, mensaje: texto, tipo });
      if (r.correoContacto) await this.notificaciones.notificarDestino('EMAIL', r.correoContacto, { titulo, mensaje: texto, tipo });
    }
  }

  /** Libera tiquetes y devuelve los cupos al viaje (dentro de una transacción). */
  private async liberar(m: EntityManager, idReserva: string, estadoReserva: EstadoPago, estadoTiquete: EstadoTiquete) {
    const liberados = filasDe<{ viaje_id: string }>(
      await m.query(`UPDATE tiquetes SET estado = $2 WHERE reserva_id = $1 AND estado IN ('RESERVADO','PAGADO') RETURNING viaje_id`, [idReserva, estadoTiquete]),
    );
    if (liberados.length) {
      await m.query(`UPDATE viajes SET cupos_disponibles = LEAST(capacidad, cupos_disponibles + $2) WHERE id_viaje = $1`, [liberados[0].viaje_id, liberados.length]);
    }
    await m.query(`UPDATE reservas SET estado_pago = $2, cancelado_at = NOW(), expira_at = NULL WHERE id_reserva = $1`, [idReserva, estadoReserva]);
    return liberados.length;
  }

  /** Libera reservas cuyo tiempo de pago venció (10 min en línea; Efecty / taquilla según plazo). */
  @Interval(30_000)
  async expirarVencidas() {
    if (!CONFIG.tareasProgramadas) return;
    const vencidas: { id_reserva: string; viaje_id: string; usuario_id: string | null; codigo: string }[] = await this.ds.query(
      `SELECT id_reserva, viaje_id, usuario_id, codigo FROM reservas WHERE estado_pago = 'PENDIENTE' AND expira_at < NOW() LIMIT 200`,
    );
    for (const r of vencidas) {
      await this.ds.transaction(async (m) => {
        const [bloq] = await m.query(`SELECT estado_pago FROM reservas WHERE id_reserva = $1 FOR UPDATE`, [r.id_reserva]);
        if (bloq?.estado_pago !== 'PENDIENTE') return;
        await this.liberar(m, r.id_reserva, EstadoPago.EXPIRADO, EstadoTiquete.EXPIRADO);
      });
      this.realtime.aViaje(r.viaje_id, 'asientos:actualizados', { idViaje: r.viaje_id });
      if (r.usuario_id) await this.notificaciones.notificarUsuario(r.usuario_id, { titulo: `Reserva ${r.codigo} vencida`, mensaje: 'El plazo de pago terminó y los cupos fueron liberados.', tipo: 'PAGO' }, ['APP']);
    }
    if (vencidas.length) this.log.log(`Reservas vencidas liberadas: ${vencidas.length}`);
  }

  // ======================= Cancelación y reembolso (RF29, RF30) =======================

  async politicaCancelacion(idReserva: string, u: UsuarioToken) {
    const r = await this.reservas.findOne({ where: { idReserva }, relations: { viaje: { ruta: true, embarcacion: true }, tiquetes: true } });
    if (!r) throw new NotFoundException('Reserva no encontrada');
    if (!this.puedeVerReserva(r, u)) throw new ForbiddenException('No puede gestionar esta reserva');
    return this.evaluarPolitica(r);
  }

  private async evaluarPolitica(r: Reserva) {
    if (r.estadoPago === EstadoPago.PENDIENTE) return { permitido: true, porcentaje: 0, montoReembolso: 0, motivo: 'Reserva sin pagar: se liberan los cupos' };
    if (r.estadoPago !== EstadoPago.APROBADO) return { permitido: false, porcentaje: 0, montoReembolso: 0, motivo: `La reserva está ${r.estadoPago.toLowerCase()}` };
    if (![EstadoViaje.PROGRAMADO, EstadoViaje.RETRASADO].includes(r.viaje.estado as EstadoViaje) || r.tiquetes.some((t) => t.estado === EstadoTiquete.ABORDADO)) {
      return { permitido: false, porcentaje: 0, montoReembolso: 0, motivo: 'El abordaje ya inició; no es posible cancelar' };
    }
    const horas = (new Date(r.viaje.fechaHoraSalida).getTime() - Date.now()) / 3_600_000;
    const indice = await this.seguridad.indiceViaje(r.viaje);
    let porcentaje: number;
    let motivo: string;
    if (indice.cambioFechaSinPenalidad) {
      porcentaje = 100;
      motivo = `Sin penalidad: Índice de Seguridad ${indice.score}% (${indice.recomendacion.toLowerCase()})`;
    } else if (horas >= 24) {
      porcentaje = 100;
      motivo = 'Cancelación gratuita (24 horas o más antes de la salida)';
    } else if (horas >= 3) {
      porcentaje = 50;
      motivo = 'Penalidad del 50 % (entre 3 y 24 horas antes de la salida)';
    } else if (horas > 0) {
      porcentaje = 0;
      motivo = 'Sin reembolso (menos de 3 horas antes de la salida)';
    } else {
      return { permitido: false, porcentaje: 0, montoReembolso: 0, motivo: 'El viaje ya zarpó' };
    }
    return { permitido: true, porcentaje, montoReembolso: Math.round((r.totalPagar * porcentaje) / 100), motivo };
  }

  async cancelar(idReserva: string, u: UsuarioToken, motivoUsuario?: string) {
    const r = await this.reservas.findOne({ where: { idReserva }, relations: { viaje: { ruta: true, embarcacion: true }, tiquetes: true } });
    if (!r) throw new NotFoundException('Reserva no encontrada');
    if (!this.puedeVerReserva(r, u)) throw new ForbiddenException('No puede gestionar esta reserva');
    const politica = await this.evaluarPolitica(r);
    if (!politica.permitido) throw new ConflictException(politica.motivo);
    await this.ejecutarCancelacion(r, politica.porcentaje, motivoUsuario ?? politica.motivo);
    return { politica, reserva: await this.detalle(idReserva) };
  }

  private async ejecutarCancelacion(r: Reserva, porcentaje: number, motivo: string) {
    const monto = Math.round((r.totalPagar * porcentaje) / 100);
    const pagada = r.estadoPago === EstadoPago.APROBADO;
    let refExterna: string | null = null;
    await this.ds.transaction(async (m) => {
      const [bloq] = await m.query(`SELECT estado_pago FROM reservas WHERE id_reserva = $1 FOR UPDATE`, [r.idReserva]);
      if (bloq.estado_pago !== r.estadoPago) throw new ConflictException('La reserva cambió de estado; recargue e intente de nuevo');
      const estado = !pagada ? EstadoPago.CANCELADO : porcentaje === 100 ? EstadoPago.REEMBOLSADO : porcentaje > 0 ? EstadoPago.REEMBOLSO_PARCIAL : EstadoPago.CANCELADO;
      await this.liberar(m, r.idReserva, estado, EstadoTiquete.CANCELADO);
      if (pagada && monto > 0) {
        const rf = await this.pasarela.reembolsar(r.metodoPago ?? 'NEQUI', monto, r.referenciaPago);
        refExterna = rf.referenciaExterna;
        await m.getRepository(Transaccion).insert({ reservaId: r.idReserva, tipo: 'REEMBOLSO', metodo: r.metodoPago ?? 'NEQUI', monto, estado: rf.estado, referenciaExterna: rf.referenciaExterna, detalle: motivo.slice(0, 250) });
        await m.query(`UPDATE reservas SET monto_reembolsado = $2 WHERE id_reserva = $1`, [r.idReserva, monto]);
      }
    });
    await this.liberarCandadosReserva(r.idReserva, r.viajeId, r.tiquetes.map((t) => t.asiento));
    this.realtime.aViaje(r.viajeId, 'asientos:actualizados', { idViaje: r.viajeId });
    const texto = pagada
      ? monto > 0
        ? `Reserva ${r.codigo} cancelada. Reembolso de ${formatoCop(monto)} (${porcentaje} %) procesado${refExterna ? ` — ref. ${refExterna}` : ''}. ${motivo}`
        : `Reserva ${r.codigo} cancelada sin reembolso. ${motivo}`
      : `Reserva ${r.codigo} cancelada y cupos liberados.`;
    if (r.usuarioId) await this.notificaciones.notificarUsuario(r.usuarioId, { titulo: 'Reserva cancelada', mensaje: texto, tipo: 'REEMBOLSO', datos: { idReserva: r.idReserva } }, ['APP', 'EMAIL']);
    else if (r.telefonoContacto) await this.notificaciones.notificarDestino('SMS', r.telefonoContacto, { titulo: 'Reserva cancelada', mensaje: texto });
  }

  /** Viaje cancelado por clima o Capitanía: reembolso automático del 100 % (Figura 8.3). */
  async reembolsarViajeCancelado(idViaje: string, motivo: string) {
    const lista = await this.reservas.find({ where: { viajeId: idViaje, estadoPago: In([EstadoPago.APROBADO, EstadoPago.PENDIENTE]) }, relations: { tiquetes: true, viaje: true } });
    for (const r of lista) await this.ejecutarCancelacion(r, 100, `Viaje cancelado: ${motivo}`);
    return lista.length;
  }

  // ======================= Consultas del pasajero (RF25-RF27, RF34) =======================

  async misReservas(u: UsuarioToken, filtro: 'activas' | 'historial' | 'todas' = 'todas') {
    const qb = this.reservas
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.tiquetes', 't')
      .leftJoinAndSelect('r.viaje', 'v')
      .leftJoinAndSelect('v.ruta', 'ruta')
      .leftJoinAndSelect('ruta.origen', 'origen')
      .leftJoinAndSelect('ruta.destino', 'destino')
      .leftJoinAndSelect('v.embarcacion', 'e')
      .leftJoinAndSelect('e.operador', 'o')
      .leftJoinAndSelect('v.capitan', 'c')
      .where('r.usuario_id = :u', { u: u.sub })
      .orderBy('v.fecha_hora_salida', filtro === 'historial' ? 'DESC' : 'ASC')
      .addOrderBy('t.asiento', 'ASC');
    if (filtro === 'activas') qb.andWhere(`r.estado_pago IN ('APROBADO','PENDIENTE') AND v.estado NOT IN ('FINALIZADO','CANCELADO','ARRIBADO')`);
    if (filtro === 'historial') qb.andWhere(`(v.estado IN ('FINALIZADO','CANCELADO','ARRIBADO') OR r.estado_pago NOT IN ('APROBADO','PENDIENTE'))`);
    const lista = await qb.getMany();
    const calificados = new Set(
      (await this.ds.query(`SELECT viaje_id FROM calificaciones WHERE usuario_id = $1`, [u.sub])).map((x: { viaje_id: string }) => x.viaje_id),
    );
    return lista.map(({ viaje, tiquetes, ...r }) => ({ ...r, tiquetes, viaje: vistaViajeCorta(viaje), calificado: calificados.has(viaje.idViaje) }));
  }

  async reservaDe(idReserva: string, u: UsuarioToken) {
    const r = await this.reservas.findOne({ where: { idReserva }, relations: { viaje: { embarcacion: true } } });
    if (!r) throw new NotFoundException('Reserva no encontrada');
    if (!this.puedeVerReserva(r, u)) throw new ForbiddenException('No puede consultar esta reserva');
    const transacciones = await this.transacciones.find({ where: { reservaId: idReserva }, order: { createdAt: 'ASC' } });
    return { ...(await this.detalle(idReserva)), transacciones };
  }

  async tiquete(idTiquete: string, u: UsuarioToken) {
    const t = await this.tiquetes.findOne({ where: { idTiquete }, relations: { reserva: true, viaje: { ruta: { origen: true, destino: true }, embarcacion: { operador: true }, capitan: true } } });
    if (!t) throw new NotFoundException('Tiquete no encontrado');
    if (!this.puedeVerReserva({ usuarioId: t.reserva.usuarioId, viaje: t.viaje }, u)) throw new ForbiddenException('No puede consultar este tiquete');
    const { viaje, reserva, ...resto } = t;
    return { ...resto, reserva: { idReserva: reserva.idReserva, codigo: reserva.codigo, estadoPago: reserva.estadoPago, metodoPago: reserva.metodoPago }, viaje: vistaViajeCorta(viaje) };
  }

  /** FA-3: QR dinámico de corta vida (90 s) cuando hay conexión; el estático sirve sin conexión. */
  async qrDinamico(idTiquete: string, u: UsuarioToken) {
    const t = await this.tiquetes.findOne({ where: { idTiquete }, relations: { reserva: true, viaje: true } });
    if (!t || t.reserva.usuarioId !== u.sub) throw new NotFoundException('Tiquete no encontrado');
    if (t.estado !== EstadoTiquete.PAGADO) throw new ConflictException('Sólo los tiquetes pagados y no utilizados tienen QR de abordaje');
    return { token: this.qr.firmarTiquete({ idTiquete: t.idTiquete, viajeId: t.viajeId, asiento: t.asiento }, t.viaje.matriculaLancha, 90), expiraEnSegundos: 90 };
  }

  // ======================= Taquilla (DO-3) =======================

  async ventaTaquilla(dto: VentaTaquillaDto, op: UsuarioToken) {
    const r = await this.crearReserva(dto, op, 'TAQUILLA');
    return this.pagar(r.idReserva, { metodo: MetodoPago.EFECTIVO_TAQUILLA }, null, op, true);
  }

  /** Confirma en taquilla el pago en efectivo de una reserva pendiente (Efecty o pago en muelle). */
  async confirmarPagoPendiente(codigo: string, op: UsuarioToken) {
    const r = await this.reservas.findOne({ where: [{ codigo: codigo.trim().toUpperCase() }, { referenciaPago: codigo.trim().toUpperCase() }], relations: { viaje: { embarcacion: true } } });
    if (!r) throw new NotFoundException('No se encontró una reserva con ese código o referencia');
    if (op.rol === Rol.OPERADOR && r.viaje.embarcacion.operadorId !== op.empresaId) throw new ForbiddenException('La reserva corresponde a otra empresa');
    if (r.estadoPago !== EstadoPago.PENDIENTE) throw new ConflictException(`La reserva está ${r.estadoPago}`);
    return this.pagar(r.idReserva, { metodo: MetodoPago.EFECTIVO_TAQUILLA }, null, op, true);
  }

  async pendientesTaquilla(op: UsuarioToken) {
    const qb = this.reservas
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.tiquetes', 't')
      .leftJoinAndSelect('r.viaje', 'v')
      .leftJoinAndSelect('v.ruta', 'ruta')
      .leftJoinAndSelect('ruta.origen', 'origen')
      .leftJoinAndSelect('ruta.destino', 'destino')
      .leftJoinAndSelect('v.embarcacion', 'e')
      .where(`r.estado_pago = 'PENDIENTE' AND r.metodo_pago IN ('EFECTY','TAQUILLA')`)
      .orderBy('v.fecha_hora_salida', 'ASC');
    if (op.rol === Rol.OPERADOR) qb.andWhere('e.operador_id = :emp', { emp: op.empresaId });
    return (await qb.getMany()).map(({ viaje, ...r }) => ({ ...r, viaje: vistaViajeCorta(viaje) }));
  }

  // ======================= Abordaje con QR (CU-07, RF28, RF45) =======================

  private async autorizarAbordaje(v: Viaje, u: UsuarioToken) {
    if (u.rol === Rol.CAPITAN && v.capitanId !== u.sub) throw new ForbiddenException('No es el capitán asignado a este viaje');
    if (u.rol === Rol.OPERADOR && v.embarcacion.operadorId !== u.empresaId) throw new ForbiddenException('El viaje pertenece a otra empresa');
  }

  async validarQr(token: string, viajeId: string, u: UsuarioToken, escaneadoAt?: Date) {
    const v = await this.cargarViaje(viajeId);
    await this.autorizarAbordaje(v, u);
    const ver = this.qr.verificar(token);
    if (!ver.valido) {
      await this.auditoria.registrar({ usuarioId: u.sub, rol: u.rol, accion: 'QR_RECHAZADO', recurso: viajeId, resultado: 'DENEGADO', detalle: { motivo: ver.motivo } });
      if (ver.motivo === 'FIRMA' || ver.motivo === 'CLAVE_DESCONOCIDA') {
        await this.alertas.insert({ tipo: 'FRAUDE_QR', severidad: 'MEDIA', idViaje: viajeId, matricula: v.matriculaLancha, mensaje: 'Intento de abordaje con QR alterado o falsificado', atendida: false });
      }
      const mensajes = { FORMATO: 'Código no reconocido como tiquete de Ruta Segura', FIRMA: 'Tiquete inválido o firma digital alterada', CLAVE_DESCONOCIDA: 'Tiquete inválido o firma digital alterada', EXPIRADO: 'QR dinámico vencido: pida al pasajero actualizar su tiquete' };
      return { resultado: ver.motivo === 'EXPIRADO' ? 'EXPIRADO' : 'FIRMA_INVALIDA', mensaje: mensajes[ver.motivo!], abordados: v.abordados, capacidad: v.capacidad };
    }
    const p = ver.payload!;
    if (p.vid !== viajeId) return { resultado: 'OTRO_VIAJE', mensaje: 'El tiquete corresponde a otro viaje', abordados: v.abordados, capacidad: v.capacidad };
    if (v.estado !== EstadoViaje.ABORDANDO) return { resultado: 'VIAJE_NO_ABORDANDO', mensaje: `El viaje no está en abordaje (estado: ${v.estado})`, abordados: v.abordados, capacidad: v.capacidad };

    // Consumo atómico del tiquete + control de aforo (CU-07 2a y 4a)
    const res = await this.ds.transaction(async (m) => {
      const t = filasDe<{ id_tiquete: string; nombre_pasajero: string; asiento: string; documento: string; tipo_tarifa: string }>(
        await m.query(
          `UPDATE tiquetes SET estado = 'ABORDADO', abordado_at = $3, abordado_por = $4 WHERE id_tiquete = $1 AND viaje_id = $2 AND estado = 'PAGADO' RETURNING id_tiquete, nombre_pasajero, asiento, documento, tipo_tarifa`,
          [p.tid, viajeId, escaneadoAt ?? new Date(), u.sub],
        ),
      );
      if (!t.length) return null;
      const aforo = filasDe<{ abordados: number; capacidad: number }>(
        await m.query(`UPDATE viajes SET abordados = abordados + 1 WHERE id_viaje = $1 AND abordados < capacidad RETURNING abordados, capacidad`, [viajeId]),
      );
      if (!aforo.length) throw new ConflictException('SOBRECUPO');
      return { tiquete: t[0], aforo: aforo[0] };
    }).catch((e) => {
      if (e instanceof ConflictException && e.message === 'SOBRECUPO') return 'SOBRECUPO' as const;
      throw e;
    });

    if (res === 'SOBRECUPO') {
      await this.alertas.insert({ tipo: 'SOBRECUPO', severidad: 'ALTA', idViaje: viajeId, matricula: v.matriculaLancha, mensaje: 'Intento de abordaje por encima de la capacidad de matrícula', atendida: false });
      return { resultado: 'SOBRECUPO', mensaje: 'Capacidad máxima alcanzada: no se permite el abordaje', abordados: v.abordados, capacidad: v.capacidad };
    }
    if (!res) {
      const t = await this.tiquetes.findOne({ where: { idTiquete: p.tid } });
      if (!t) return { resultado: 'NO_ENCONTRADO', mensaje: 'Tiquete no registrado', abordados: v.abordados, capacidad: v.capacidad };
      if (t.estado === EstadoTiquete.ABORDADO) {
        return { resultado: 'YA_UTILIZADO', mensaje: `Tiquete ya utilizado a las ${horaColombia(new Date(t.abordadoAt!))}`, pasajero: { nombre: t.nombrePasajero, asiento: t.asiento }, abordados: v.abordados, capacidad: v.capacidad };
      }
      if (t.estado === EstadoTiquete.RESERVADO) return { resultado: 'NO_PAGADO', mensaje: 'La reserva no ha sido pagada', abordados: v.abordados, capacidad: v.capacidad };
      return { resultado: 'ANULADO', mensaje: `Tiquete ${t.estado.toLowerCase()}`, abordados: v.abordados, capacidad: v.capacidad };
    }
    const datos = { idViaje: viajeId, abordados: res.aforo.abordados, capacidad: res.aforo.capacidad };
    this.realtime.aViaje(viajeId, 'abordaje', datos);
    this.realtime.aFlota('abordaje', datos, v.embarcacion.operadorId);
    return {
      resultado: 'VALIDO',
      mensaje: `Abordaje autorizado — asiento ${res.tiquete.asiento}`,
      pasajero: { idTiquete: res.tiquete.id_tiquete, nombre: res.tiquete.nombre_pasajero, asiento: res.tiquete.asiento, documento: res.tiquete.documento, tipoTarifa: res.tiquete.tipo_tarifa },
      abordados: res.aforo.abordados,
      capacidad: res.aforo.capacidad,
    };
  }

  /** CU-05b: datos para validar QR sin conexión en la terminal del capitán. */
  async paqueteOffline(viajeId: string, u: UsuarioToken) {
    const v = await this.cargarViaje(viajeId);
    await this.autorizarAbordaje(v, u);
    const lista = await this.tiquetes.find({ where: { viajeId, estado: In([EstadoTiquete.PAGADO, EstadoTiquete.ABORDADO]) }, order: { asiento: 'ASC' } });
    return {
      idViaje: viajeId,
      matricula: v.matriculaLancha,
      capacidad: v.capacidad,
      abordados: v.abordados,
      claves: this.qr.clavesViaje(viajeId),
      tiquetes: lista.map((t) => ({ idTiquete: t.idTiquete, asiento: t.asiento, nombre: t.nombrePasajero, documento: t.documento, estado: t.estado, abordadoAt: t.abordadoAt })),
      generado: new Date(),
    };
  }

  /** Sincroniza las validaciones realizadas sin conexión (Store-and-Forward del abordaje). */
  async sincronizarAbordaje(viajeId: string, validaciones: { token: string; escaneadoAt: string }[], u: UsuarioToken) {
    const resultados = [];
    for (const val of validaciones) {
      const r = await this.validarQr(val.token, viajeId, u, new Date(val.escaneadoAt));
      resultados.push({ token: val.token.slice(-12), resultado: r.resultado, mensaje: r.mensaje });
    }
    const v = await this.viajes.findOne({ where: { idViaje: viajeId } });
    return { procesadas: resultados.length, resultados, abordados: v?.abordados, capacidad: v?.capacidad };
  }
}
