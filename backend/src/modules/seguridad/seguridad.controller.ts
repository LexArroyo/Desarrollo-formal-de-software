import { Controller, Get, NotFoundException, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public, UsuarioActual, UsuarioToken } from '../../common/auth';
import { SeguridadService } from './seguridad.service';

@ApiTags('Índice de Seguridad Fluvial (CU-04)')
@Controller('seguridad')
export class SeguridadController {
  constructor(private readonly seguridad: SeguridadService) {}

  /** Clima, estado y curva de marea, órdenes de puerto vigentes. */
  @Public()
  @Get('condiciones')
  condiciones() {
    return this.seguridad.condiciones();
  }

  /** Desglose del Índice de Seguridad de un viaje (la consulta queda en auditoría). */
  @Public()
  @Get('viajes/:id/indice')
  async indice(@Param('id', ParseUUIDPipe) id: string, @UsuarioActual() u?: UsuarioToken) {
    const r = await this.seguridad.indicePorId(id, u);
    if (!r) throw new NotFoundException('Viaje no encontrado');
    return r;
  }
}
