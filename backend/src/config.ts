/** Configuración centralizada a partir de variables de entorno (.env). */
import { existsSync } from 'fs';
import { join } from 'path';

// Carga .env si existe (las variables ya definidas en el entorno tienen prioridad)
const archivoEnv = join(process.cwd(), '.env');
if (existsSync(archivoEnv)) {
  try {
    process.loadEnvFile(archivoEnv);
  } catch {
    /* se usan los valores por defecto */
  }
}

const bool = (v: string | undefined, def: boolean) => (v === undefined ? def : ['1', 'true', 'yes', 'si'].includes(v.toLowerCase()));
const int = (v: string | undefined, def: number) => (v === undefined || v === '' ? def : Number(v));

export const config = () => ({
  port: int(process.env.PORT, 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://rutasegura:rutasegura@localhost:5434/rutasegura',
  redisUrl: process.env.REDIS_URL ?? '',
  jwtSecret: process.env.JWT_SECRET ?? 'cambie-este-secreto-en-produccion',
  jwtExpiresSeg: int(process.env.JWT_EXPIRES_SEG, 12 * 3600),
  qrSecret: process.env.QR_SECRET ?? 'cambie-esta-clave-qr-en-produccion',
  qrKeyId: process.env.QR_KEY_ID ?? 'k1',
  qrPreviousSecrets: process.env.QR_PREVIOUS_SECRETS ?? '',
  corsOrigin: (process.env.CORS_ORIGIN ?? 'http://localhost:5173').split(',').map((s) => s.trim()),
  mqttTcpPort: int(process.env.MQTT_TCP_PORT, 1883),
  mqttWsPort: int(process.env.MQTT_WS_PORT, 9001),
  mqttHabilitado: bool(process.env.MQTT_HABILITADO, true),
  weatherProvider: process.env.WEATHER_PROVIDER ?? 'open-meteo',
  comisionPct: int(process.env.COMISION_PLATAFORMA_PCT, 6),
  minutosBloqueo: int(process.env.MINUTOS_BLOQUEO_RESERVA, 10),
  devExponerCodigos: bool(process.env.DEV_EXPONER_CODIGOS, true),
  guardacostasTelefono: process.env.GUARDACOSTAS_TELEFONO ?? '+573000000146',
  seedAlIniciar: bool(process.env.SEED_AL_INICIAR, true),
  tareasProgramadas: bool(process.env.TAREAS_PROGRAMADAS, true),
});

export type AppConfig = ReturnType<typeof config>;
export const CONFIG = config();
