import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { IsIn, IsNumber, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { DataSource, Repository } from 'typeorm';
import { Roles, UsuarioActual, UsuarioToken } from '../../common/auth';
import { fechaColombia, rangoDiaColombia } from '../../common/util';
import { EstadoSOS, EstadoViaje, Rol } from '../../domain/enums';
import { Alerta, OrdenPuerto } from '../../infrastructure/database/entities';
import { CatalogoService } from '../catalogo/catalogo';
import { SosService } from '../emergencias/sos.service';
import { SeguridadService } from '../seguridad/seguridad.service';
import { TelemetriaService } from '../tracking/telemetria.service';
import { ViajesService } from '../viajes/viajes.service';

class CancelarViajeDto {
  @ApiProperty() @IsString() @Length(3, 250) motivo: string;
}

class ReporteClimaDto {
  @ApiProperty({ example: 38 }) @IsNumber() @Min(0) @Max(150) vientoNudos: number;
  @ApiProperty({ example: 3.2 }) @IsNumber() @Min(0) @Max(20) alturaOlaMts: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(200) rafagasNudos?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) lluviaMm?: number;
  @ApiPropertyOptional({ example: 'Boya de Bahía Málaga' }) @IsOptional() @IsString() @Length(0, 200) descripcion?: string;
  @ApiPropertyOptional({ example: 6 }) @IsOptional() @IsNumber() @Min(1) @Max(72) vigenciaHoras?: number;
}

class OrdenPuertoDto {
  @ApiProperty({ example: 'Mar de leva con olas de 3 m en las bocanas' }) @IsString() @Length(5, 250) motivo: string;
  @ApiProperty({ enum: ['TODAS', 'MAR_ABIERTO'] }) @IsIn(['TODAS', 'MAR_ABIERTO']) alcance: 'TODAS' | 'MAR_ABIERTO';
}

class EstadoSosDto {
  @ApiProperty({ enum: [EstadoSOS.EN_ATENCION_SAR, EstadoSOS.RESCATADOS, EstadoSOS.FALSA_ALARMA] })
  @IsIn([EstadoSOS.EN_ATENCION_SAR, EstadoSOS.RESCATADOS, EstadoSOS.FALSA_ALARMA])
  estado: EstadoSOS;
}

/**
 * Consola Web Institucional de la Autoridad Marítima (DIMAR / Capitanía de Puerto / Guardacostas) — CU-08.
 */
@ApiTags('Autoridad Marítima DIMAR (CU-06, CU-07, CU-08)')
@ApiBearerAuth()
@Roles(Rol.AUTORIDAD, Rol.ADMIN)
@Controller('authority')
export class AutoridadController {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Alerta) private readonly alertas: Repository<Alerta>,
    @InjectRepository(OrdenPuerto) private readonly ordenes: Repository<OrdenPuerto>,
    private readonly telemetria: TelemetriaService,
    private readonly viajes: ViajesService,
    private readonly sos: SosService,
    private readonly seguridad: SeguridadService,
    private readonly catalogo: CatalogoService,
  ) {}

  /** Radar marítimo en tiempo real: flota activa, KPIs, emergencias y alertas (CP-09 protege esta ruta). */
  @Get('fleet-radar')
  async radar(@UsuarioActual() u: UsuarioToken) {
    const [flota, kpis, sosActivos, alertas, muelles, condiciones] = await Promise.all([
      this.telemetria.radar(u),
      this.kpis(),
      this.sos.listar(true),
      this.alertas.find({ where: { atendida: false }, order: { createdAt: 'DESC' }, take: 50 }),
      this.catalogo.listarMuelles(),
      this.seguridad.condiciones(),
    ]);
    return { flota, kpis, sosActivos, alertas, muelles, condiciones, generado: new Date() };
  }

  /** KPIs del panel superior (CU-08 paso 3). */
  @Get('kpis')
  async kpis() {
    const { desde, hasta } = rangoDiaColombia(fechaColombia());
    const [r] = await this.ds.query(
      `SELECT
        (SELECT COUNT(DISTINCT codigo_ruta) FROM viajes WHERE fecha_hora_salida >= $1 AND fecha_hora_salida < $2 AND estado <> 'CANCELADO')::int AS rutas_activas,
        (SELECT COUNT(*) FROM viajes WHERE estado IN ('EN_NAVEGACION','EN_EMERGENCIA'))::int AS embarcaciones_operando,
        (SELECT COALESCE(SUM(abordados),0) FROM viajes WHERE estado IN ('EN_NAVEGACION','EN_EMERGENCIA'))::int AS personas_en_agua,
        (SELECT COUNT(*) FROM alertas WHERE NOT atendida AND created_at >= $1)::int AS alertas_abiertas,
        (SELECT COUNT(*) FROM incidentes_sos WHERE created_at >= $1)::int AS sos_hoy,
        (SELECT COUNT(*) FROM viajes WHERE estado = 'ABORDANDO' AND manifiesto_generado_at IS NOT NULL)::int AS zarpes_pendientes,
        (SELECT COUNT(*) FROM viajes WHERE fecha_hora_salida >= $1 AND fecha_hora_salida < $2)::int AS viajes_hoy,
        (SELECT ROUND(AVG(EXTRACT(EPOCH FROM (hora_arribo_real - hora_zarpe_real)) / 60)) FROM viajes WHERE hora_arribo_real IS NOT NULL AND hora_zarpe_real IS NOT NULL AND hora_arribo_real > NOW() - INTERVAL '30 days') AS tiempo_promedio_min`,
      [desde, hasta],
    );
    return {
      rutasActivas: r.rutas_activas,
      embarcacionesEnOperacion: r.embarcaciones_operando,
      personasEnAgua: r.personas_en_agua,
      incidentesReportados: r.alertas_abiertas + r.sos_hoy,
      alertasAbiertas: r.alertas_abiertas,
      sosHoy: r.sos_hoy,
      zarpesPendientes: r.zarpes_pendientes,
      viajesHoy: r.viajes_hoy,
      tiempoPromedioViajeMin: r.tiempo_promedio_min === null ? null : Number(r.tiempo_promedio_min),
    };
  }

  /** Viajes en abordaje (con o sin manifiesto) para autorizar el zarpe (CU-07 paso 7). */
  @Get('zarpes')
  async zarpes(@UsuarioActual() u: UsuarioToken) {
    const hoy = fechaColombia();
    const lista = await this.viajes.viajesEmpresa(u, hoy, fechaColombia(new Date(Date.now() + 86_400_000)));
    return lista.filter((v) => [EstadoViaje.ABORDANDO, EstadoViaje.RETRASADO, EstadoViaje.PROGRAMADO].includes(v.estado as EstadoViaje));
  }

  @Post('viajes/:id/autorizar-zarpe')
  autorizar(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() u: UsuarioToken) {
    return this.viajes.autorizarZarpe(id, u);
  }

  /** Cancelación por clima u orden de Capitanía (reembolso automático). */
  @Post('viajes/:id/cancelar')
  cancelar(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelarViajeDto, @UsuarioActual() u: UsuarioToken) {
    return this.viajes.cambiarEstado(id, { estado: EstadoViaje.CANCELADO, motivo: dto.motivo }, u);
  }

  /** CU-08 paso 4: telemetría, pasajeros a bordo, capitán y ETA de una lancha. */
  @Get('viajes/:id/detalle')
  async detalle(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() u: UsuarioToken) {
    const [manifiesto, seguimiento] = await Promise.all([this.viajes.manifiesto(id, u), this.telemetria.seguimiento(id)]);
    return { manifiesto, seguimiento };
  }

  @Get('alertas')
  listarAlertas(@Query('todas') todas?: string) {
    return this.alertas.find({ where: todas ? {} : { atendida: false }, order: { createdAt: 'DESC' }, take: 200 });
  }

  @Patch('alertas/:id/atender')
  async atender(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioToken) {
    await this.alertas.update(id, { atendida: true, atendidaPor: u.sub });
    return this.alertas.findOne({ where: { id } });
  }

  @Get('sos')
  listarSos(@Query('activos') activos?: string) {
    return this.sos.listar(activos === '1' || activos === 'true');
  }

  @Patch('sos/:id')
  estadoSos(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EstadoSosDto, @UsuarioActual() u: UsuarioToken) {
    return this.sos.actualizar(id, dto.estado, u);
  }

  /** CP-05: inyección de reporte meteorológico de boya / CIOH. */
  @Post('clima')
  clima(@Body() dto: ReporteClimaDto, @UsuarioActual() u: UsuarioToken) {
    return this.seguridad.inyectarReporte(dto, u.sub);
  }

  @Get('ordenes-puerto')
  async listarOrdenes() {
    return { activas: await this.seguridad.ordenesActivas(), historial: await this.ordenes.find({ order: { createdAt: 'DESC' }, take: 30 }) };
  }

  @Post('ordenes-puerto')
  emitir(@Body() dto: OrdenPuertoDto, @UsuarioActual() u: UsuarioToken) {
    return this.seguridad.emitirCierre(dto.motivo, dto.alcance, u.sub);
  }

  @Post('ordenes-puerto/:id/levantar')
  levantar(@Param('id', ParseIntPipe) id: number) {
    return this.seguridad.levantarCierre(id);
  }

  /** Análisis de tráfico fluvial por ruta y zona. */
  @Get('trafico')
  async trafico(@Query('dias') dias = '7') {
    const n = Math.min(90, Math.max(1, Number(dias) || 7));
    const porRuta = await this.ds.query(
      `SELECT v.codigo_ruta, r.nombre, r.zona, COUNT(*)::int AS viajes, COALESCE(SUM(v.abordados),0)::int AS pasajeros,
              ROUND(AVG(EXTRACT(EPOCH FROM (v.hora_arribo_real - v.hora_zarpe_real)) / 60)) AS minutos_promedio
       FROM viajes v JOIN rutas r ON r.codigo_ruta = v.codigo_ruta
       WHERE v.fecha_hora_salida > NOW() - ($1 || ' days')::interval AND v.fecha_hora_salida < NOW() AND v.estado <> 'CANCELADO'
       GROUP BY 1,2,3 ORDER BY viajes DESC`,
      [n],
    );
    const alertasPorTipo = await this.ds.query(`SELECT tipo, COUNT(*)::int AS total FROM alertas WHERE created_at > NOW() - ($1 || ' days')::interval GROUP BY 1 ORDER BY 2 DESC`, [n]);
    return { dias: n, porRuta, alertasPorTipo };
  }
}
