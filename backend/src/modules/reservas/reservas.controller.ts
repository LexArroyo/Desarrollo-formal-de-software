import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Public, Roles, UsuarioActual, UsuarioToken } from '../../common/auth';
import { Rol } from '../../domain/enums';
import { CancelarDto, ConfirmarPagoDto, CotizarDto, CrearReservaDto, PagarDto, SincronizarAbordajeDto, ValidarQrDto, VentaTaquillaDto } from './reservas.dto';
import { ReservasService } from './reservas.service';

@ApiTags('Reservas, pagos y cancelaciones (CU-02, RF17–RF22, RF29–RF30)')
@ApiBearerAuth()
@Controller('reservas')
export class ReservasController {
  constructor(private readonly reservas: ReservasService) {}

  /** RF17 / RF18 / RF19: liquidación previa (tarifa, tasa de muelle, descuento, total). */
  @Public()
  @Post('cotizar')
  cotizar(@Body() dto: CotizarDto, @UsuarioActual() u?: UsuarioToken) {
    return this.reservas.cotizar(dto, u ?? null);
  }

  /** CU-02 pasos 1-3: registra pasajeros y bloquea los asientos durante 10 minutos. */
  @Post()
  crear(@Body() dto: CrearReservaDto, @UsuarioActual() u: UsuarioToken) {
    return this.reservas.crearReserva(dto, u, 'APP');
  }

  /** CU-02 pasos 4-8. Envíe la cabecera Idempotency-Key para evitar cobros duplicados (RNF11). */
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @Post(':id/pagar')
  pagar(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PagarDto, @UsuarioActual() u: UsuarioToken, @Headers('idempotency-key') idem?: string) {
    return this.reservas.pagar(id, dto, idem?.slice(0, 80) || null, u);
  }

  @Get('mias')
  mias(@UsuarioActual() u: UsuarioToken, @Query('filtro') filtro?: 'activas' | 'historial' | 'todas') {
    return this.reservas.misReservas(u, filtro ?? 'todas');
  }

  @Get(':id')
  detalle(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() u: UsuarioToken) {
    return this.reservas.reservaDe(id, u);
  }

  @Get(':id/politica-cancelacion')
  politica(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() u: UsuarioToken) {
    return this.reservas.politicaCancelacion(id, u);
  }

  @Post(':id/cancelar')
  cancelar(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() u: UsuarioToken, @Body() dto: CancelarDto) {
    return this.reservas.cancelar(id, u, dto.motivo);
  }
}

@ApiTags('Tiquetes digitales QR (RF23–RF27)')
@ApiBearerAuth()
@Controller('tiquetes')
export class TiquetesController {
  constructor(private readonly reservas: ReservasService) {}

  @Get(':id')
  tiquete(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() u: UsuarioToken) {
    return this.reservas.tiquete(id, u);
  }

  @Get(':id/qr-dinamico')
  qrDinamico(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() u: UsuarioToken) {
    return this.reservas.qrDinamico(id, u);
  }
}

@ApiTags('Abordaje y validación QR (CU-07, RF28, RF45)')
@ApiBearerAuth()
@Roles(Rol.CAPITAN, Rol.OPERADOR, Rol.ADMIN)
@Controller('abordaje')
export class AbordajeController {
  constructor(private readonly reservas: ReservasService) {}

  @Post('validar')
  validar(@Body() dto: ValidarQrDto, @UsuarioActual() u: UsuarioToken) {
    return this.reservas.validarQr(dto.token, dto.viajeId, u);
  }

  /** Claves derivadas y manifiesto para validar sin conexión (CU-05b). */
  @Get('viajes/:id/paquete-offline')
  paquete(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() u: UsuarioToken) {
    return this.reservas.paqueteOffline(id, u);
  }

  @Post('sincronizar')
  sincronizar(@Body() dto: SincronizarAbordajeDto, @UsuarioActual() u: UsuarioToken) {
    return this.reservas.sincronizarAbordaje(dto.viajeId, dto.validaciones, u);
  }
}

@ApiTags('Taquilla de muelle (DO-3)')
@ApiBearerAuth()
@Roles(Rol.OPERADOR, Rol.ADMIN)
@Controller('taquilla')
export class TaquillaController {
  constructor(private readonly reservas: ReservasService) {}

  /** Venta asistida con pago en efectivo: emite tiquetes QR respaldados en la misma base de datos. */
  @Post('venta')
  venta(@Body() dto: VentaTaquillaDto, @UsuarioActual() u: UsuarioToken) {
    return this.reservas.ventaTaquilla(dto, u);
  }

  @Post('confirmar-pago')
  confirmar(@Body() dto: ConfirmarPagoDto, @UsuarioActual() u: UsuarioToken) {
    return this.reservas.confirmarPagoPendiente(dto.codigo, u);
  }

  @Get('pendientes')
  pendientes(@UsuarioActual() u: UsuarioToken) {
    return this.reservas.pendientesTaquilla(u);
  }
}
