// Las pruebas de integración usan la misma base de datos de desarrollo (docker compose up -d db redis),
// sin broker MQTT ni tareas programadas para no interferir con un servidor en ejecución.
process.env.MQTT_HABILITADO = 'false';
process.env.TAREAS_PROGRAMADAS = 'false';
process.env.SEED_AL_INICIAR = 'true';
process.env.THROTTLE_LIMIT = '100000';
