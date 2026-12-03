import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsNumber, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import type { Response } from 'express';
import { existsSync } from 'fs';
import { basename, join } from 'path';
import { Brackets, DataSource, Repository } from 'typeorm';
import { Roles, UsuarioActual, UsuarioToken } from '../../common/auth';
import { fechaColombia, rangoDiaColombia } from '../../common/util';
import { Rol } from '../../domain/enums';
import { AuditoriaService } from '../../infrastructure/audit/auditoria.service';
import { Auditoria, Empresa, Promocion, Usuario } from '../../infrastructure/database/entities';
import { NotificacionesService } from '../../infrastructure/notifications/notificaciones.service';
import { DIRECTORIO_DOCUMENTOS } from '../auth/auth.controller';
import { SimuladorFlotaService } from '../tracking/simulador.service';
import { TelemetriaService } from '../tracking/telemetria.service';

class ActualizarUsuarioDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() activo?: boolean;
  @ApiPropertyOptional({ enum: Object.values(Rol) }) @IsOptional() @IsIn(Object.values(Rol)) rol?: Rol;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(3, 120) nombreCompleto?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() correo?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\+?\d{7,15}$/) telefono?: string;
  @ApiPropertyOptional({ enum: ['SIN_DOCUMENTO', 'PENDIENTE', 'VERIFICADO', 'RECHAZADO'] }) @IsOptional() @IsIn(['SIN_DOCUMENTO', 'PENDIENTE', 'VERIFICADO', 'RECHAZADO']) estadoVerificacion?: string;
  @ApiPropertyOptional({ enum: ['TURISTA', 'COMUNITARIO'] }) @IsOptional() @IsIn(['TURISTA', 'COMUNITARIO']) tipoUsuario?: string;
}

class EstadoEmpresaDto {
  @ApiProperty({ enum: ['APROBADA', 'SUSPENDIDA', 'PENDIENTE'] }) @IsIn(['APROBADA', 'SUSPENDIDA', 'PENDIENTE']) estado: string;
}

class PromocionDto {
  @ApiProperty() @Matches(/^[A-Z0-9]{3,30}$/, { message: 'Código en mayúsculas y números' }) codigo: string;
  @ApiProperty() @IsString() @Length(3, 200) descripcion: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(100) porcentaje?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(100) montoFijoCop?: number;
  @ApiProperty() @IsDateString() validoHasta: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) usosMaximos?: number;
}

class ActualizarPromocionDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() activa?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsDateString() validoHasta?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) usosMaximos?: number;
}

class SimulacionDto {
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(12) cantidad?: number;
}

function rango(desde?: string, hasta?: string) {
  const fin = hasta ?? fechaColombia();
  const ini = desde ?? fechaColombia(new Date(Date.now() - 29 * 86_400_000));
  return { ini: rangoDiaColombia(ini).desde, fin: rangoDiaColombia(fin).hasta, desde: ini, hasta: fin };
}

/** Panel de Configuración Global — Administrador del Sistema (ACT-05, RF46–RF50). */
@ApiTags('Administración (RF46–RF50)')
@ApiBearerAuth()
@Roles(Rol.ADMIN)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Usuario) private readonly usuarios: Repository<Usuario>,
    @InjectRepository(Empresa) private readonly empresas: Repository<Empresa>,
    @InjectRepository(Promocion) private readonly promos: Repository<Promocion>,
    @InjectRepository(Auditoria) private readonly auditoriaRepo: Repository<Auditoria>,
    private readonly auditoria: AuditoriaService,
    private readonly notificaciones: NotificacionesService,
    private readonly simulador: SimuladorFlotaService,
  ) {}

  // ---------- RF46: cuentas de usuario ----------
  @Get('usuarios')
  async listarUsuarios(@Query('q') q?: string, @Query('rol') rol?: string, @Query('verificacion') verificacion?: string, @Query('pagina') pagina = '1') {
    const qb = this.usuarios.createQueryBuilder('u').leftJoinAndSelect('u.empresa', 'e').orderBy('u.created_at', 'DESC');
    if (q) qb.andWhere(new Brackets((w) => w.where('u.nombre_completo ILIKE :q', { q: `%${q}%` }).orWhere('u.correo ILIKE :q').orWhere('u.telefono ILIKE :q').orWhere('u.num_documento ILIKE :q')));
    if (rol) qb.andWhere('u.rol = :rol', { rol });
    if (verificacion) qb.andWhere('u.estado_verificacion = :v', { v: verificacion });
    const p = Math.max(1, Number(pagina) || 1);
    const [items, total] = await qb.skip((p - 1) * 50).take(50).getManyAndCount();
    return { items, total, pagina: p, porPagina: 50 };
  }

  @Patch('usuarios/:id')
  async actualizarUsuario(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ActualizarUsuarioDto, @UsuarioActual() admin: UsuarioToken) {
    const u = await this.usuarios.findOne({ where: { idUsuario: id } });
    if (!u) throw new NotFoundException('Usuario no encontrado');
    if (id === admin.sub && (dto.activo === false || (dto.rol && dto.rol !== Rol.ADMIN))) throw new BadRequestException('No puede bloquearse ni quitarse el rol de administrador a sí mismo');
    await this.usuarios.update(id, { ...dto, ...(dto.correo ? { correo: dto.correo.toLowerCase() } : {}) });
    await this.auditoria.registrar({ usuarioId: admin.sub, rol: admin.rol, accion: 'ADMIN_ACTUALIZA_USUARIO', recurso: id, detalle: { ...dto } });
    if (dto.estadoVerificacion && dto.estadoVerificacion !== u.estadoVerificacion) {
      const texto = dto.estadoVerificacion === 'VERIFICADO' ? 'Tu documento de identidad fue verificado.' : dto.estadoVerificacion === 'RECHAZADO' ? 'Tu documento fue rechazado. Carga una imagen legible.' : null;
      if (texto) await this.notificaciones.notificarUsuario(id, { titulo: 'Verificación de identidad', mensaje: texto, tipo: 'CUENTA' }, ['APP', 'EMAIL']);
    }
    if (dto.activo === false) await this.notificaciones.notificarUsuario(id, { titulo: 'Cuenta bloqueada', mensaje: 'Tu cuenta fue bloqueada por el administrador.', tipo: 'CUENTA' }, ['EMAIL']);
    return this.usuarios.findOne({ where: { idUsuario: id }, relations: { empresa: true } });
  }

  @Get('usuarios/:id/documento')
  async documento(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const u = await this.usuarios.findOne({ where: { idUsuario: id } });
    if (!u?.documentoArchivo) throw new NotFoundException('El usuario no ha cargado documento');
    const ruta = join(DIRECTORIO_DOCUMENTOS, basename(u.documentoArchivo));
    if (!existsSync(ruta)) throw new NotFoundException('Archivo no disponible');
    res.sendFile(ruta);
  }

  // ---------- RF47: empresas transportadoras ----------
  @Get('empresas')
  async listarEmpresas() {
    return this.ds.query(
      `SELECT e.*, (SELECT COUNT(*) FROM embarcaciones b WHERE b.operador_id = e.id_empresa)::int AS embarcaciones,
              (SELECT COUNT(*) FROM usuarios u WHERE u.empresa_id = e.id_empresa AND u.rol = 'CAPITAN')::int AS capitanes,
              (SELECT COUNT(*) FROM viajes v JOIN embarcaciones b ON b.matricula_dimar = v.matricula_lancha WHERE b.operador_id = e.id_empresa)::int AS viajes
       FROM empresas e ORDER BY e.estado DESC, e.razon_social`,
    );
  }

  @Patch('empresas/:id/estado')
  async estadoEmpresa(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EstadoEmpresaDto, @UsuarioActual() admin: UsuarioToken) {
    const e = await this.empresas.findOne({ where: { idEmpresa: id } });
    if (!e) throw new NotFoundException('Empresa no encontrada');
    await this.empresas.update(id, { estado: dto.estado });
    await this.auditoria.registrar({ usuarioId: admin.sub, rol: admin.rol, accion: `EMPRESA_${dto.estado}`, recurso: id });
    const operadores = await this.usuarios.find({ where: { empresaId: id, rol: Rol.OPERADOR } });
    for (const o of operadores) {
      await this.notificaciones.notificarUsuario(o.idUsuario, { titulo: `Empresa ${dto.estado.toLowerCase()}`, mensaje: `${e.razonSocial} fue ${dto.estado === 'APROBADA' ? 'aprobada: ya puede programar viajes' : dto.estado.toLowerCase()} en Ruta Segura.`, tipo: 'CUENTA' }, ['APP', 'EMAIL']);
    }
    return this.empresas.findOne({ where: { idEmpresa: id } });
  }

  @Delete('empresas/:id')
  async eliminarEmpresa(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() admin: UsuarioToken) {
    const [{ n }] = await this.ds.query(`SELECT COUNT(*)::int AS n FROM viajes v JOIN embarcaciones b ON b.matricula_dimar = v.matricula_lancha WHERE b.operador_id = $1`, [id]);
    if (n > 0) throw new ConflictException('La empresa tiene viajes registrados: suspéndala en lugar de eliminarla');
    await this.ds.transaction(async (m) => {
      await m.query(`DELETE FROM usuarios WHERE empresa_id = $1 AND rol IN ('OPERADOR','CAPITAN')`, [id]);
      await m.query(`DELETE FROM empresas WHERE id_empresa = $1`, [id]);
    });
    await this.auditoria.registrar({ usuarioId: admin.sub, rol: admin.rol, accion: 'EMPRESA_ELIMINADA', recurso: id });
    return { eliminada: true };
  }

  // ---------- RF50: reportes ----------
  @Get('reportes')
  async reportes(@Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    const r = rango(desde, hasta);
    const p = [r.ini, r.fin];
    const ventasEstados = `('APROBADO','REEMBOLSO_PARCIAL','REEMBOLSADO')`;
    const [resumen] = await this.ds.query(
      `SELECT COUNT(*)::int AS reservas, COALESCE(SUM(cant_pasajeros),0)::int AS tiquetes, COALESCE(SUM(total_pagar),0)::numeric AS ventas,
              COALESCE(SUM(comision_plataforma),0)::numeric AS ganancias, COALESCE(SUM(monto_reembolsado),0)::numeric AS reembolsos,
              COALESCE(SUM(descuento),0)::numeric AS descuentos
       FROM reservas WHERE estado_pago IN ${ventasEstados} AND pagado_at >= $1 AND pagado_at < $2`,
      p,
    );
    const ventasPorDia = await this.ds.query(
      `SELECT to_char(pagado_at AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD') AS dia, COUNT(*)::int AS reservas, SUM(cant_pasajeros)::int AS tiquetes,
              SUM(total_pagar)::numeric AS ventas, SUM(comision_plataforma)::numeric AS ganancias
       FROM reservas WHERE estado_pago IN ${ventasEstados} AND pagado_at >= $1 AND pagado_at < $2 GROUP BY 1 ORDER BY 1`,
      p,
    );
    const porEmpresa = await this.ds.query(
      `SELECT e.razon_social AS empresa, e.color, COUNT(r.*)::int AS reservas, SUM(r.cant_pasajeros)::int AS tiquetes, SUM(r.total_pagar)::numeric AS ventas,
              SUM(r.comision_plataforma)::numeric AS comision, SUM(r.total_pagar - r.comision_plataforma - r.monto_reembolsado)::numeric AS neto_empresa
       FROM reservas r JOIN viajes v ON v.id_viaje = r.viaje_id JOIN embarcaciones b ON b.matricula_dimar = v.matricula_lancha JOIN empresas e ON e.id_empresa = b.operador_id
       WHERE r.estado_pago IN ${ventasEstados} AND r.pagado_at >= $1 AND r.pagado_at < $2 GROUP BY 1,2 ORDER BY ventas DESC`,
      p,
    );
    const porRuta = await this.ds.query(
      `SELECT ru.nombre AS ruta, COUNT(r.*)::int AS reservas, SUM(r.cant_pasajeros)::int AS tiquetes, SUM(r.total_pagar)::numeric AS ventas
       FROM reservas r JOIN viajes v ON v.id_viaje = r.viaje_id JOIN rutas ru ON ru.codigo_ruta = v.codigo_ruta
       WHERE r.estado_pago IN ${ventasEstados} AND r.pagado_at >= $1 AND r.pagado_at < $2 GROUP BY 1 ORDER BY ventas DESC`,
      p,
    );
    const porMetodo = await this.ds.query(
      `SELECT metodo_pago AS metodo, COUNT(*)::int AS reservas, SUM(total_pagar)::numeric AS ventas FROM reservas
       WHERE estado_pago IN ${ventasEstados} AND pagado_at >= $1 AND pagado_at < $2 GROUP BY 1 ORDER BY ventas DESC`,
      p,
    );
    const viajesPorEstado = await this.ds.query(`SELECT estado, COUNT(*)::int AS total FROM viajes WHERE fecha_hora_salida >= $1 AND fecha_hora_salida < $2 GROUP BY 1 ORDER BY 2 DESC`, p);
    const [ocupacion] = await this.ds.query(
      `SELECT ROUND(AVG((capacidad - cupos_disponibles)::numeric / capacidad) * 100, 1) AS ocupacion FROM viajes WHERE estado = 'FINALIZADO' AND fecha_hora_salida >= $1 AND fecha_hora_salida < $2`,
      p,
    );
    const usuariosPorRol = await this.ds.query(`SELECT rol, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE created_at >= $1 AND created_at < $2)::int AS nuevos FROM usuarios GROUP BY 1 ORDER BY 2 DESC`, p);
    const empresasPorEstado = await this.ds.query(`SELECT estado, COUNT(*)::int AS total FROM empresas GROUP BY 1`);
    const num = (x: unknown) => Number(x ?? 0);
    return {
      rango: { desde: r.desde, hasta: r.hasta },
      resumen: { reservas: resumen.reservas, tiquetes: resumen.tiquetes, ventas: num(resumen.ventas), ganancias: num(resumen.ganancias), reembolsos: num(resumen.reembolsos), descuentos: num(resumen.descuentos), ocupacionPromedio: num(ocupacion?.ocupacion) },
      ventasPorDia: ventasPorDia.map((d: Record<string, unknown>) => ({ ...d, ventas: num(d.ventas), ganancias: num(d.ganancias) })),
      porEmpresa: porEmpresa.map((d: Record<string, unknown>) => ({ ...d, ventas: num(d.ventas), comision: num(d.comision), neto_empresa: num(d.neto_empresa) })),
      porRuta: porRuta.map((d: Record<string, unknown>) => ({ ...d, ventas: num(d.ventas) })),
      porMetodo: porMetodo.map((d: Record<string, unknown>) => ({ ...d, ventas: num(d.ventas) })),
      viajesPorEstado,
      usuariosPorRol,
      empresasPorEstado,
    };
  }

  // ---------- RF18: promociones ----------
  @Get('promociones')
  promociones() {
    return this.promos.find({ order: { validoHasta: 'DESC' } });
  }

  @Post('promociones')
  async crearPromocion(@Body() dto: PromocionDto) {
    if (!dto.porcentaje && !dto.montoFijoCop) throw new BadRequestException('Indique un porcentaje o un monto fijo');
    if (await this.promos.findOne({ where: { codigo: dto.codigo } })) throw new ConflictException('El código ya existe');
    return this.promos.save(this.promos.create({ ...dto, porcentaje: dto.porcentaje ?? null, montoFijoCop: dto.montoFijoCop ?? null, usosMaximos: dto.usosMaximos ?? null, validoDesde: new Date(), validoHasta: new Date(dto.validoHasta), usos: 0, activa: true }));
  }

  @Patch('promociones/:codigo')
  async actualizarPromocion(@Param('codigo') codigo: string, @Body() dto: ActualizarPromocionDto) {
    await this.promos.update(codigo, { ...dto, ...(dto.validoHasta ? { validoHasta: new Date(dto.validoHasta) } : {}) });
    return this.promos.findOne({ where: { codigo } });
  }

  // ---------- Auditoría ----------
  @Get('auditoria')
  async verAuditoria(@Query('resultado') resultado?: string, @Query('accion') accion?: string) {
    const qb = this.auditoriaRepo.createQueryBuilder('a').orderBy('a.created_at', 'DESC').take(300);
    if (resultado) qb.andWhere('a.resultado = :r', { r: resultado });
    if (accion) qb.andWhere('a.accion ILIKE :a', { a: `%${accion}%` });
    return qb.getMany();
  }

  // ---------- Demostración ----------
  @Post('simulacion/iniciar')
  iniciarSimulacion(@Body() dto: SimulacionDto) {
    return this.simulador.iniciar(dto.cantidad ?? 4);
  }

  @Post('simulacion/detener')
  detenerSimulacion() {
    return this.simulador.detener();
  }
}

/** Portal del operador / cooperativa: resumen, liquidación de ventas y radar de su flota. */
@ApiTags('Operador / Cooperativa (ACT-03)')
@ApiBearerAuth()
@Roles(Rol.OPERADOR)
@Controller('operador')
export class OperadorController {
  constructor(
    private readonly ds: DataSource,
    private readonly telemetria: TelemetriaService,
  ) {}

  @Get('resumen')
  async resumen(@UsuarioActual() u: UsuarioToken) {
    const { desde, hasta } = rangoDiaColombia(fechaColombia());
    const [r] = await this.ds.query(
      `SELECT
        (SELECT COUNT(*) FROM viajes v JOIN embarcaciones b ON b.matricula_dimar = v.matricula_lancha WHERE b.operador_id = $1 AND v.fecha_hora_salida >= $2 AND v.fecha_hora_salida < $3)::int AS viajes_hoy,
        (SELECT COUNT(*) FROM viajes v JOIN embarcaciones b ON b.matricula_dimar = v.matricula_lancha WHERE b.operador_id = $1 AND v.estado IN ('EN_NAVEGACION','EN_EMERGENCIA'))::int AS navegando,
        (SELECT COALESCE(SUM(v.capacidad - v.cupos_disponibles),0) FROM viajes v JOIN embarcaciones b ON b.matricula_dimar = v.matricula_lancha WHERE b.operador_id = $1 AND v.fecha_hora_salida >= $2 AND v.fecha_hora_salida < $3)::int AS pasajeros_hoy,
        (SELECT COALESCE(SUM(r.total_pagar),0) FROM reservas r JOIN viajes v ON v.id_viaje = r.viaje_id JOIN embarcaciones b ON b.matricula_dimar = v.matricula_lancha WHERE b.operador_id = $1 AND r.estado_pago = 'APROBADO' AND r.pagado_at >= $2 AND r.pagado_at < $3)::numeric AS ventas_hoy,
        (SELECT COUNT(*) FROM embarcaciones WHERE operador_id = $1)::int AS embarcaciones,
        (SELECT COUNT(*) FROM usuarios WHERE empresa_id = $1 AND rol = 'CAPITAN' AND activo)::int AS capitanes,
        (SELECT ROUND(AVG(c.puntuacion), 1) FROM calificaciones c JOIN viajes v ON v.id_viaje = c.viaje_id JOIN embarcaciones b ON b.matricula_dimar = v.matricula_lancha WHERE b.operador_id = $1) AS calificacion`,
      [u.empresaId, desde, hasta],
    );
    return { ...r, ventas_hoy: Number(r.ventas_hoy), calificacion: r.calificacion === null ? null : Number(r.calificacion) };
  }

  /** Liquidación de ventas: recaudo, comisión de la plataforma y neto para la cooperativa. */
  @Get('liquidacion')
  async liquidacion(@UsuarioActual() u: UsuarioToken, @Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    const r = rango(desde, hasta);
    const filas = await this.ds.query(
      `SELECT to_char(r.pagado_at AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD') AS dia, COUNT(*)::int AS reservas, SUM(r.cant_pasajeros)::int AS tiquetes,
              SUM(r.total_pagar)::numeric AS recaudo, SUM(r.tasa_muelle)::numeric AS tasas_muelle, SUM(r.comision_plataforma)::numeric AS comision,
              SUM(r.monto_reembolsado)::numeric AS reembolsos, SUM(r.total_pagar - r.tasa_muelle - r.comision_plataforma - r.monto_reembolsado)::numeric AS neto
       FROM reservas r JOIN viajes v ON v.id_viaje = r.viaje_id JOIN embarcaciones b ON b.matricula_dimar = v.matricula_lancha
       WHERE b.operador_id = $1 AND r.estado_pago IN ('APROBADO','REEMBOLSO_PARCIAL','REEMBOLSADO') AND r.pagado_at >= $2 AND r.pagado_at < $3
       GROUP BY 1 ORDER BY 1 DESC`,
      [u.empresaId, r.ini, r.fin],
    );
    const porMetodo = await this.ds.query(
      `SELECT r.metodo_pago AS metodo, COUNT(*)::int AS reservas, SUM(r.total_pagar)::numeric AS recaudo
       FROM reservas r JOIN viajes v ON v.id_viaje = r.viaje_id JOIN embarcaciones b ON b.matricula_dimar = v.matricula_lancha
       WHERE b.operador_id = $1 AND r.estado_pago IN ('APROBADO','REEMBOLSO_PARCIAL','REEMBOLSADO') AND r.pagado_at >= $2 AND r.pagado_at < $3 GROUP BY 1 ORDER BY 3 DESC`,
      [u.empresaId, r.ini, r.fin],
    );
    const n = (x: unknown) => Number(x ?? 0);
    const dias = filas.map((f: Record<string, unknown>) => ({ ...f, recaudo: n(f.recaudo), tasas_muelle: n(f.tasas_muelle), comision: n(f.comision), reembolsos: n(f.reembolsos), neto: n(f.neto) }));
    const totales = dias.reduce(
      (t: Record<string, number>, d: Record<string, number>) => ({ recaudo: t.recaudo + d.recaudo, comision: t.comision + d.comision, reembolsos: t.reembolsos + d.reembolsos, neto: t.neto + d.neto, tiquetes: t.tiquetes + d.tiquetes }),
      { recaudo: 0, comision: 0, reembolsos: 0, neto: 0, tiquetes: 0 },
    );
    return { rango: { desde: r.desde, hasta: r.hasta }, totales, dias, porMetodo: porMetodo.map((m: Record<string, unknown>) => ({ ...m, recaudo: n(m.recaudo) })) };
  }

  @Get('radar')
  radar(@UsuarioActual() u: UsuarioToken) {
    return this.telemetria.radar(u);
  }
}
