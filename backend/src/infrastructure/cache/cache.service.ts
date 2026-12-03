import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { randomUUID } from 'crypto';
import { CONFIG } from '../../config';

/**
 * Redis Cluster 7 (sección 8.1): caché de última posición GPS y candados atómicos de cupos.
 * Si Redis no está disponible se usa un almacén en memoria equivalente (modo degradado),
 * de modo que la base de datos sigue siendo la garantía final contra el sobrecupo.
 */
@Injectable()
export class CacheService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Cache');
  private redis: Redis | null = null;
  private conectado = false;
  private memoria = new Map<string, { valor: string; expira: number | null }>();

  async onModuleInit() {
    if (!CONFIG.redisUrl) {
      this.log.warn('REDIS_URL no configurado: usando caché en memoria.');
      return;
    }
    this.redis = new Redis(CONFIG.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false, retryStrategy: (n) => Math.min(n * 500, 5000) });
    this.redis.on('ready', () => {
      this.conectado = true;
      this.log.log('Conectado a Redis.');
    });
    this.redis.on('end', () => (this.conectado = false));
    this.redis.on('error', () => {
      if (this.conectado) this.log.warn('Conexión con Redis perdida: modo memoria.');
      this.conectado = false;
    });
    try {
      await this.redis.connect();
    } catch {
      this.log.warn('Redis no disponible: usando caché en memoria.');
    }
  }

  async onModuleDestroy() {
    await this.redis?.quit().catch(() => undefined);
  }

  get usaRedis() {
    return this.conectado;
  }

  private limpiarMemoria(clave: string) {
    const e = this.memoria.get(clave);
    if (e && e.expira !== null && e.expira < Date.now()) this.memoria.delete(clave);
  }

  async get(clave: string): Promise<string | null> {
    if (this.conectado && this.redis) {
      try {
        return await this.redis.get(clave);
      } catch {
        /* cae a memoria */
      }
    }
    this.limpiarMemoria(clave);
    return this.memoria.get(clave)?.valor ?? null;
  }

  async getJson<T>(clave: string): Promise<T | null> {
    const v = await this.get(clave);
    return v ? (JSON.parse(v) as T) : null;
  }

  async set(clave: string, valor: string, ttlMs?: number): Promise<void> {
    if (this.conectado && this.redis) {
      try {
        if (ttlMs) await this.redis.set(clave, valor, 'PX', ttlMs);
        else await this.redis.set(clave, valor);
        return;
      } catch {
        /* cae a memoria */
      }
    }
    this.memoria.set(clave, { valor, expira: ttlMs ? Date.now() + ttlMs : null });
  }

  async setJson(clave: string, valor: unknown, ttlMs?: number) {
    await this.set(clave, JSON.stringify(valor), ttlMs);
  }

  /** SET NX PX — candado distribuido. Devuelve true si se adquirió. */
  async adquirirCandado(clave: string, duenio: string, ttlMs: number): Promise<boolean> {
    if (this.conectado && this.redis) {
      try {
        const r = await this.redis.set(clave, duenio, 'PX', ttlMs, 'NX');
        if (r === 'OK') return true;
        return (await this.redis.get(clave)) === duenio;
      } catch {
        /* cae a memoria */
      }
    }
    this.limpiarMemoria(clave);
    const actual = this.memoria.get(clave);
    if (actual && actual.valor !== duenio) return false;
    this.memoria.set(clave, { valor: duenio, expira: Date.now() + ttlMs });
    return true;
  }

  /** Libera el candado sólo si pertenece al dueño indicado. */
  async liberarCandado(clave: string, duenio: string): Promise<void> {
    if (this.conectado && this.redis) {
      try {
        await this.redis.eval("if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end", 1, clave, duenio);
        return;
      } catch {
        /* cae a memoria */
      }
    }
    if (this.memoria.get(clave)?.valor === duenio) this.memoria.delete(clave);
  }

  async del(clave: string): Promise<void> {
    if (this.conectado && this.redis) {
      try {
        await this.redis.del(clave);
      } catch {
        /* ignora */
      }
    }
    this.memoria.delete(clave);
  }

  /** Marca de una sola vez con TTL (anti-spam de alertas). Devuelve true la primera vez. */
  async primeraVez(clave: string, ttlMs: number): Promise<boolean> {
    // dueño aleatorio: sólo devuelve true si la clave no existía (SET NX)
    return this.adquirirCandado(clave, `una-vez-${randomUUID()}`, ttlMs);
  }
}
