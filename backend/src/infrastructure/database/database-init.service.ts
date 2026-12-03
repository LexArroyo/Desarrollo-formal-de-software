import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { CONFIG } from '../../config';
import { sembrarDatos } from './seed-data';

/**
 * Aplica el esquema relacional/espacial (schema.sql) al iniciar y mantiene las particiones
 * mensuales de la hipertabla de telemetría (sección 9.1 del documento).
 */
@Injectable()
export class DatabaseInitService implements OnModuleInit {
  private readonly log = new Logger('BaseDeDatos');
  constructor(private readonly ds: DataSource) {}

  async onModuleInit() {
    await this.aplicarEsquema(this.ds);
    await this.crearParticiones();
    if (CONFIG.seedAlIniciar) {
      const sembrado = await sembrarDatos(this.ds, { soloSiVacia: true });
      if (sembrado) this.log.log('Datos de demostración cargados (muelles, rutas, flota, viajes y usuarios).');
    }
  }

  async aplicarEsquema(ds: DataSource) {
    const candidatos = [join(__dirname, 'schema.sql'), join(process.cwd(), 'src/infrastructure/database/schema.sql')];
    const ruta = candidatos.find((p) => existsSync(p));
    if (!ruta) throw new Error('No se encontró schema.sql');
    // Un bloqueo asesor evita que dos instancias apliquen el esquema a la vez
    await ds.query('SELECT pg_advisory_lock(4815162342)');
    try {
      await ds.query(readFileSync(ruta, 'utf8'));
    } finally {
      await ds.query('SELECT pg_advisory_unlock(4815162342)');
    }
    this.log.log('Esquema PostgreSQL + PostGIS verificado.');
  }

  /** Crea particiones mensuales (mes anterior, actual y dos siguientes). */
  @Cron(CronExpression.EVERY_DAY_AT_1AM)
  async crearParticiones() {
    const hoy = new Date();
    for (let delta = -1; delta <= 2; delta++) {
      const inicio = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() + delta, 1));
      const fin = new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth() + 1, 1));
      const nombre = `telemetria_log_${inicio.getUTCFullYear()}_${String(inicio.getUTCMonth() + 1).padStart(2, '0')}`;
      const existe = await this.ds.query(`SELECT 1 FROM pg_class WHERE relname = $1`, [nombre]);
      if (existe.length) continue;
      // Si ya hay filas de ese rango en la partición DEFAULT no se puede crear la partición: se omite.
      const enDefault = await this.ds.query(`SELECT 1 FROM telemetria_log_default WHERE created_at >= $1 AND created_at < $2 LIMIT 1`, [inicio, fin]);
      if (enDefault.length) continue;
      await this.ds.query(
        `CREATE TABLE IF NOT EXISTS ${nombre} PARTITION OF telemetria_log FOR VALUES FROM ('${inicio.toISOString()}') TO ('${fin.toISOString()}')`,
      );
      this.log.log(`Partición de telemetría creada: ${nombre}`);
    }
  }
}
