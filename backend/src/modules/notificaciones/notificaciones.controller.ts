import { Controller, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UsuarioActual, UsuarioToken } from '../../common/auth';
import { Notificacion } from '../../infrastructure/database/entities';

/** RF33: notificaciones de cambios de estado, retrasos, cancelaciones, llegada y emergencias. */
@ApiTags('Notificaciones (RF25, RF33)')
@ApiBearerAuth()
@Controller('notificaciones')
export class NotificacionesController {
  constructor(@InjectRepository(Notificacion) private readonly repo: Repository<Notificacion>) {}

  @Get()
  listar(@UsuarioActual() u: UsuarioToken, @Query('limite') limite = '50') {
    return this.repo.find({ where: { usuarioId: u.sub, canal: 'APP' }, order: { createdAt: 'DESC' }, take: Math.min(200, Number(limite) || 50) });
  }

  @Get('no-leidas')
  async noLeidas(@UsuarioActual() u: UsuarioToken) {
    return { total: await this.repo.count({ where: { usuarioId: u.sub, canal: 'APP', leida: false } }) };
  }

  @Patch(':id/leida')
  async leer(@Param('id', ParseIntPipe) id: number, @UsuarioActual() u: UsuarioToken) {
    await this.repo.update({ id, usuarioId: u.sub }, { leida: true });
    return { ok: true };
  }

  @Post('leer-todas')
  async leerTodas(@UsuarioActual() u: UsuarioToken) {
    await this.repo.update({ usuarioId: u.sub, leida: false }, { leida: true });
    return { ok: true };
  }
}
