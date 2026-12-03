import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Empaquetado móvil (Android / iOS) con Capacitor. Antes de compilar defina VITE_API_URL con la
 * dirección del servidor (por ejemplo http://2.24.100.82:8089); el MQTT usa la ruta /mqtt del mismo servidor.
 *
 * androidScheme 'http': la app se sirve como http://localhost (contexto seguro para cámara, GPS y
 * WebCrypto) y puede llamar a un servidor http sin bloqueos de contenido mixto.
 */
const config: CapacitorConfig = {
  appId: 'co.edu.unipacifico.rutasegura',
  appName: 'Ruta Segura',
  webDir: 'dist',
  server: { androidScheme: 'http', cleartext: true },
  android: { allowMixedContent: true },
};

export default config;
