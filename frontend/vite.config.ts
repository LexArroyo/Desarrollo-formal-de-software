import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const API = process.env.VITE_PROXY_API ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Diseño PWA con caché de itinerarios y del propio cliente para consulta sin conexión (sección 1.4)
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icono.svg'],
      manifest: {
        name: 'Ruta Segura — Transporte fluvial de Buenaventura',
        short_name: 'Ruta Segura',
        description: 'Consulta, reserva y monitoreo seguro del transporte fluvial en Buenaventura',
        theme_color: '#0f766e',
        background_color: '#e6f0f1',
        display: 'standalone',
        lang: 'es-CO',
        icons: [{ src: 'icono.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      workbox: {
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api/, /^\/socket\.io/, /^\/mqtt/, /^\/descargas/],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/v1/viajes/buscar') || url.pathname.startsWith('/api/v1/catalogo') || url.pathname.startsWith('/api/v1/seguridad/condiciones'),
            handler: 'NetworkFirst',
            options: { cacheName: 'itinerarios', networkTimeoutSeconds: 4, expiration: { maxEntries: 80, maxAgeSeconds: 86400 } },
          },
          {
            urlPattern: ({ url }) => url.hostname.includes('tile.openstreetmap.org') || url.hostname.includes('openseamap.org'),
            handler: 'CacheFirst',
            options: { cacheName: 'cartas-nauticas', expiration: { maxEntries: 600, maxAgeSeconds: 30 * 86400 } },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': { target: API, changeOrigin: true },
      '/socket.io': { target: API, ws: true, changeOrigin: true },
      '/mqtt': { target: process.env.VITE_PROXY_MQTT ?? 'ws://localhost:9001', ws: true, changeOrigin: true },
    },
  },
  build: { chunkSizeWarningLimit: 1500 },
});
