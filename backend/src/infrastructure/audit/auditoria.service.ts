import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Auditoria } from '../database/entities';

export interface EventoAuditoria {
  usuarioId?: string | null;
  rol?: string | null;
  accion: string;
  recurso?: string | null;
  resultado?: 'OK' | 'DENEGADO' | 'ERROR';
  ip?: string | null;
  detalle?: Record<string, unknown> | null;
}

/** Trazabilidad de logs y auditoría de seguridad (ACT-05, CP-09). */
@Injectable()
export class AuditoriaService {
  private readonly log = new Logger('Auditoria');
  constructor(@InjectRepository(Auditoria) private readonly repo: Repository<Auditoria>) {}

  async registrar(e: EventoAuditoria) {
    try {
      await this.repo.insert({
        usuarioId: e.usuarioId ?? null,
        rol: e.rol ?? null,
        accion: e.accion,
        recurso: e.recurso ?? null,
        resultado: e.resultado ?? 'OK',
        ip: e.ip ?? null,
        detalle: (e.detalle ?? null) as never,
      });
      if (e.resultado === 'DENEGADO') this.log.warn(`Acceso denegado: ${e.rol ?? 'anónimo'} → ${e.recurso}`);
    } catch (err) {
      this.log.error(`No se pudo registrar auditoría: ${(err as Error).message}`);
    }
  }
}
