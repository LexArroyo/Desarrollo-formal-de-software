import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { AuthProvider } from './lib/auth';
import './styles.css';

const cliente = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15_000 } } });

// En la app nativa (Capacitor) los archivos ya vienen empaquetados: el service worker sólo se usa en la web
if (!Capacitor.isNativePlatform()) registerSW({ immediate: true });
else {
  // En el WebView de Android la API BarcodeDetector depende de Google Play Services y, sin la
  // configuración de GMS en el manifiesto, cierra la app al usarse. Se retira para que el escáner
  // use su decodificador JavaScript (Web Worker), que funciona en cualquier dispositivo.
  try {
    delete (window as unknown as Record<string, unknown>).BarcodeDetector;
  } catch {
    /* sin efecto */
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={cliente}>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
