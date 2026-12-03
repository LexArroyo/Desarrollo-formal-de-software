import mqtt, { type MqttClient } from 'mqtt';
import { API_URL } from './api';

/**
 * Broker MQTT / IoT (tópico fleet/{matricula}/telemetry, QoS 1) sobre WebSocket.
 * Por defecto se usa la ruta /mqtt del mismo servidor (Nginx / Vite la redirigen al broker),
 * así la app sólo necesita un puerto. VITE_MQTT_URL permite apuntar a otro broker.
 */
function urlPorDefecto() {
  const base = API_URL ? new URL(API_URL) : new URL(location.href);
  return `${base.protocol === 'https:' ? 'wss' : 'ws'}://${base.host}/mqtt`;
}

export const MQTT_URL = (import.meta.env.VITE_MQTT_URL as string | undefined) || urlPorDefecto();

export function conectarMqtt(token: string): MqttClient {
  return mqtt.connect(MQTT_URL, {
    username: 'capitan',
    password: token,
    clientId: `capitan-${Math.random().toString(16).slice(2, 10)}`,
    reconnectPeriod: 5000,
    connectTimeout: 5000,
    clean: true,
  });
}

export function publicar(cliente: MqttClient, topico: string, datos: unknown): Promise<void> {
  return new Promise((ok, mal) => {
    if (!cliente.connected) return mal(new Error('MQTT desconectado'));
    cliente.publish(topico, JSON.stringify(datos), { qos: 1 }, (err) => (err ? mal(err) : ok()));
  });
}
