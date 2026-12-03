/**
 * com.rutasegura.application — Módulos de casos de uso (Diagrama de Paquetes, Figura 6.1).
 * Las dependencias apuntan hacia el dominio; la infraestructura se inyecta por InfraModule (global).
 */
import { Controller, Get, Global, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Public } from '../common/auth';
import { CONFIG } from '../config';
import { AuditoriaService } from '../infrastructure/audit/auditoria.service';
import { CacheService } from '../infrastructure/cache/cache.service';
import { DatabaseInitService } from '../infrastructure/database/database-init.service';
import { ENTIDADES } from '../infrastructure/database/entities';
import { NotificacionesService } from '../infrastructure/notifications/notificaciones.service';
import { PasarelaPagosService } from '../infrastructure/payments/pasarela-pagos.service';
import { RealtimeService } from '../infrastructure/realtime/realtime.service';
import { QrService } from '../infrastructure/security/qr.service';
import { AdminController, OperadorController } from './admin/admin.controller';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { AutoridadController } from './autoridad/autoridad.controller';
import { CatalogoController, CatalogoService } from './catalogo/catalogo';
import { MqttBrokerService } from './emergencias/mqtt-broker.service';
import { SosController } from './emergencias/sos.controller';
import { SosService } from './emergencias/sos.service';
import { EmpresasController, FlotaController, FlotaService } from './flota/flota';
import { NotificacionesController } from './notificaciones/notificaciones.controller';
import { AbordajeController, ReservasController, TaquillaController, TiquetesController } from './reservas/reservas.controller';
import { ReservasService } from './reservas/reservas.service';
import { SeguridadController } from './seguridad/seguridad.controller';
import { SeguridadService } from './seguridad/seguridad.service';
import { LiveGateway } from './tracking/live.gateway';
import { SimuladorFlotaService } from './tracking/simulador.service';
import { TelemetriaService } from './tracking/telemetria.service';
import { TrackingController } from './tracking/tracking.controller';
import { ViajesController } from './viajes/viajes.controller';
import { ViajesService } from './viajes/viajes.service';

const COMPARTIDOS = [CacheService, RealtimeService, AuditoriaService, NotificacionesService, PasarelaPagosService, QrService];

@Global()
@Module({
  imports: [TypeOrmModule.forFeature(ENTIDADES)],
  providers: [DatabaseInitService, ...COMPARTIDOS],
  exports: [TypeOrmModule, ...COMPARTIDOS],
})
export class InfraModule {}

@Module({ controllers: [AuthController], providers: [AuthService], exports: [AuthService] })
export class AuthModule {}

@Module({ controllers: [CatalogoController], providers: [CatalogoService], exports: [CatalogoService] })
export class CatalogoModule {}

@Module({ imports: [AuthModule], controllers: [EmpresasController, FlotaController], providers: [FlotaService] })
export class FlotaModule {}

@Module({ controllers: [SeguridadController], providers: [SeguridadService], exports: [SeguridadService] })
export class SeguridadModule {}

@Module({ imports: [SeguridadModule], controllers: [ReservasController, TiquetesController, AbordajeController, TaquillaController], providers: [ReservasService], exports: [ReservasService] })
export class ReservasModule {}

@Module({ imports: [ReservasModule, SeguridadModule], controllers: [ViajesController], providers: [ViajesService], exports: [ViajesService] })
export class ViajesModule {}

@Module({ controllers: [TrackingController], providers: [TelemetriaService, LiveGateway, SimuladorFlotaService], exports: [TelemetriaService, SimuladorFlotaService] })
export class TrackingModule {}

@Module({ imports: [TrackingModule, SeguridadModule], controllers: [SosController], providers: [SosService, MqttBrokerService], exports: [SosService] })
export class EmergenciasModule {}

@Module({ imports: [TrackingModule, ViajesModule, EmergenciasModule, SeguridadModule, CatalogoModule], controllers: [AutoridadController] })
export class AutoridadModule {}

@Module({ imports: [TrackingModule], controllers: [AdminController, OperadorController, NotificacionesController] })
export class AdminModule {}

@ApiTags('Salud del sistema')
@Controller('salud')
class SaludController {
  constructor(
    private readonly ds: DataSource,
    private readonly cache: CacheService,
  ) {}

  @Public()
  @Get()
  async salud() {
    const [pg] = await this.ds.query(`SELECT postgis_full_version() IS NOT NULL AS postgis, NOW() AS hora`);
    return { estado: 'ok', baseDatos: true, postgis: pg.postgis, redis: this.cache.usaRedis, mqtt: CONFIG.mqttHabilitado ? { tcp: CONFIG.mqttTcpPort, ws: CONFIG.mqttWsPort } : false, hora: pg.hora };
  }
}

@Module({ controllers: [SaludController] })
export class SaludModule {}

export const MODULOS = [InfraModule, AuthModule, CatalogoModule, FlotaModule, SeguridadModule, ReservasModule, ViajesModule, TrackingModule, EmergenciasModule, AutoridadModule, AdminModule, SaludModule];
