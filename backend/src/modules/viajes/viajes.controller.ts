import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Public, Roles, UsuarioActual, UsuarioToken } from '../../common/auth';
import { Rol } from '../../domain/enums';
import { ActualizarViajeDto, BuscarViajesDto, CalificarDto, CambiarEstadoDto, ManifiestoDto, ProgramarViajesDto, TarifaDto } from './viajes.dto';
import { ViajesService } from './viajes.service';

@ApiTags('Viajes: búsqueda, programación y ciclo de vida (CU-01, CU-07, RF07–RF16, RF31, RF35, RF40–RF44)')
@Controller('viajes')
export class ViajesController {
  constructor(private readonly viajes: ViajesService) {}

  /** CU-01: búsqueda por origen, destino y fecha con filtros (RF12) y ordenamiento (RF13). */
  @Public()
  @Get('buscar')
  buscar(@Query() q: BuscarViajesDto) {
    return this.viajes.buscar(q);
  }

  @ApiBearerAuth()
  @Roles(Rol.CAPITAN)
  @Get('capitan/mios')
  delCapitan(@UsuarioActual() u: UsuarioToken) {
    return this.viajes.viajesCapitan(u);
  }

  @ApiBearerAuth()
  @Roles(Rol.OPERADOR, Rol.ADMIN, Rol.AUTORIDAD)
  @Get('gestion/lista')
  deEmpresa(@UsuarioActual() u: UsuarioToken, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('estado') estado?: string) {
    return this.viajes.viajesEmpresa(u, desde, hasta, estado);
  }

  @ApiBearerAuth()
  @Roles(Rol.OPERADOR)
  @Post('programar')
  programar(@Body() dto: ProgramarViajesDto, @UsuarioActual() u: UsuarioToken) {
    return this.viajes.programar(dto, u);
  }

  /** RF10 / RF31: detalle público del viaje con estado e Índice de Seguridad. */
  @Public()
  @Get(':id')
  detalle(@Param('id', ParseUUIDPipe) id: string) {
    return this.viajes.detallePublico(id);
  }

  @Public()
  @Get(':id/asientos')
  asientos(@Param('id', ParseUUIDPipe) id: string) {
    return this.viajes.asientos(id);
  }

  @Public()
  @Get(':id/calificaciones')
  calificaciones(@Param('id', ParseUUIDPipe) id: string) {
    return this.viajes.calificacionesDeViaje(id);
  }

  @ApiBearerAuth()
  @Post(':id/calificaciones')
  calificar(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CalificarDto, @UsuarioActual() u: UsuarioToken) {
    return this.viajes.calificar(id, dto, u);
  }

  @ApiBearerAuth()
  @Roles(Rol.OPERADOR, Rol.ADMIN)
  @Patch(':id/tarifa')
  tarifa(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TarifaDto, @UsuarioActual() u: UsuarioToken) {
    return this.viajes.actualizarTarifa(id, dto, u);
  }

  @ApiBearerAuth()
  @Roles(Rol.OPERADOR, Rol.ADMIN)
  @Patch(':id')
  actualizar(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ActualizarViajeDto, @UsuarioActual() u: UsuarioToken) {
    return this.viajes.actualizar(id, dto, u);
  }

  @ApiBearerAuth()
  @Roles(Rol.OPERADOR, Rol.CAPITAN, Rol.ADMIN, Rol.AUTORIDAD)
  @Get(':id/ocupacion')
  ocupacion(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() u: UsuarioToken) {
    return this.viajes.ocupacion(id, u);
  }

  @ApiBearerAuth()
  @Roles(Rol.OPERADOR, Rol.CAPITAN, Rol.ADMIN, Rol.AUTORIDAD)
  @Get(':id/pasajeros')
  pasajeros(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() u: UsuarioToken) {
    return this.viajes.pasajeros(id, u);
  }

  @ApiBearerAuth()
  @Roles(Rol.OPERADOR, Rol.CAPITAN, Rol.AUTORIDAD, Rol.ADMIN)
  @Post(':id/estado')
  estado(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CambiarEstadoDto, @UsuarioActual() u: UsuarioToken) {
    return this.viajes.cambiarEstado(id, dto, u);
  }

  @ApiBearerAuth()
  @Roles(Rol.OPERADOR, Rol.CAPITAN, Rol.ADMIN)
  @Post(':id/manifiesto')
  generarManifiesto(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ManifiestoDto, @UsuarioActual() u: UsuarioToken) {
    return this.viajes.generarManifiesto(id, dto.chalecosVerificados, u);
  }

  @ApiBearerAuth()
  @Roles(Rol.OPERADOR, Rol.CAPITAN, Rol.AUTORIDAD, Rol.ADMIN)
  @Get(':id/manifiesto')
  manifiesto(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() u: UsuarioToken) {
    return this.viajes.manifiesto(id, u);
  }
}
