import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { mkdirSync } from 'fs';
import { join } from 'path';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { ErroresFilter } from './common/db-exception.filter';
import { CONFIG } from './config';

export async function crearApp() {
  mkdirSync(join(process.cwd(), 'uploads', 'documentos'), { recursive: true });
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['log', 'warn', 'error'] });
  app.setGlobalPrefix('api/v1');
  app.enableCors({ origin: CONFIG.corsOrigin, credentials: true });
  app.use(helmet({ crossOriginResourcePolicy: false, contentSecurityPolicy: false }));
  app.set('trust proxy', 1);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new ErroresFilter());
  app.enableShutdownHooks();

  const doc = new DocumentBuilder()
    .setTitle('Ruta Segura API')
    .setDescription('Plataforma Inteligente de Organización, Consulta y Monitoreo Fluvial — Universidad del Pacífico, Buenaventura')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc));
  return app;
}

async function bootstrap() {
  const app = await crearApp();
  await app.listen(CONFIG.port, '0.0.0.0');
  Logger.log(`API Ruta Segura en http://localhost:${CONFIG.port}/api/v1 — documentación en /api/docs`, 'Arranque');
}

if (require.main === module) void bootstrap();
