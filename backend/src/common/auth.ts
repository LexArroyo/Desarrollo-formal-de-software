import { CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { Rol } from '../domain/enums';
import { AuditoriaService } from '../infrastructure/audit/auditoria.service';

export interface UsuarioToken {
  sub: string;
  rol: Rol;
  nombre: string;
  empresaId: string | null;
}

export const ES_PUBLICO = 'esPublico';
export const ROLES = 'roles';

/** Ruta accesible sin token (si se envía token igualmente se adjunta el usuario). */
export const Public = () => SetMetadata(ES_PUBLICO, true);

/** Restringe la ruta a los roles indicados (RNF06). */
export const Roles = (...roles: Rol[]) => SetMetadata(ROLES, roles);

export const UsuarioActual = createParamDecorator((_: unknown, ctx: ExecutionContext): UsuarioToken | undefined => {
  return ctx.switchToHttp().getRequest<Request & { usuario?: UsuarioToken }>().usuario;
});

export function ipDe(req: Request): string {
  return (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '';
}

/**
 * Guardia global (API Gateway): valida el JWT, adjunta el usuario y aplica el control de acceso
 * basado en roles. Los intentos denegados se registran en auditoría (CP-09: 403 Forbidden).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly auditoria: AuditoriaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest<Request & { usuario?: UsuarioToken }>();
    const publico = this.reflector.getAllAndOverride<boolean>(ES_PUBLICO, [ctx.getHandler(), ctx.getClass()]);
    const roles = this.reflector.getAllAndOverride<Rol[]>(ROLES, [ctx.getHandler(), ctx.getClass()]);

    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) {
      try {
        req.usuario = await this.jwt.verifyAsync<UsuarioToken>(auth.slice(7));
      } catch {
        if (!publico) throw new UnauthorizedException('Sesión inválida o expirada');
      }
    }
    if (publico) return true;
    if (!req.usuario) throw new UnauthorizedException('Debe iniciar sesión');

    if (roles?.length && !roles.includes(req.usuario.rol)) {
      await this.auditoria.registrar({
        usuarioId: req.usuario.sub,
        rol: req.usuario.rol,
        accion: 'ACCESO_DENEGADO',
        recurso: `${req.method} ${req.originalUrl}`,
        resultado: 'DENEGADO',
        ip: ipDe(req),
        detalle: { rolesRequeridos: roles },
      });
      throw new ForbiddenException('No tiene permisos para acceder a este recurso');
    }
    return true;
  }
}
