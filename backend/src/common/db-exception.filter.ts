import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { TransicionInvalidaError } from '../domain/estado-viaje';

/** Traduce errores de base de datos y de dominio a respuestas HTTP comprensibles. */
@Catch()
export class ErroresFilter implements ExceptionFilter {
  private readonly log = new Logger('API');

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() !== 'http') return;
    const res = host.switchToHttp().getResponse<Response>();

    if (exception instanceof HttpException) {
      const cuerpo = exception.getResponse();
      res.status(exception.getStatus()).json(typeof cuerpo === 'string' ? { statusCode: exception.getStatus(), message: cuerpo } : cuerpo);
      return;
    }
    if (exception instanceof TransicionInvalidaError) {
      res.status(HttpStatus.CONFLICT).json({ statusCode: 409, message: exception.message });
      return;
    }
    if (exception instanceof QueryFailedError) {
      const codigo = (exception.driverError as { code?: string } | undefined)?.code;
      if (codigo === '23505') {
        res.status(HttpStatus.CONFLICT).json({ statusCode: 409, message: 'El registro ya existe o el recurso fue tomado por otra operación concurrente.' });
        return;
      }
      if (codigo === '23503') {
        res.status(HttpStatus.CONFLICT).json({ statusCode: 409, message: 'El registro está relacionado con otros datos y no puede modificarse.' });
        return;
      }
      if (codigo === '23514') {
        res.status(HttpStatus.CONFLICT).json({ statusCode: 409, message: 'La operación viola una regla de integridad (capacidad o cupos).' });
        return;
      }
      if (codigo === '22P02') {
        res.status(HttpStatus.BAD_REQUEST).json({ statusCode: 400, message: 'Identificador inválido.' });
        return;
      }
    }
    this.log.error(exception instanceof Error ? exception.stack : String(exception));
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ statusCode: 500, message: 'Error interno del servidor' });
  }
}
