import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthGuard } from './common/auth';
import { CONFIG } from './config';
import { opcionesBaseDatos } from './infrastructure/database/data-source';
import { MODULOS } from './modules';

@Module({
  imports: [
    TypeOrmModule.forRoot(opcionesBaseDatos),
    JwtModule.register({ global: true, secret: CONFIG.jwtSecret, signOptions: { expiresIn: CONFIG.jwtExpiresSeg } }),
    ScheduleModule.forRoot(),
    // API Gateway: limitación de tasa por IP (Rate Limiting)
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: Number(process.env.THROTTLE_LIMIT ?? 600) }]),
    ...MODULOS,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
