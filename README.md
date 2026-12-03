# Ruta Segura — Plataforma de transporte fluvial de Buenaventura

Plataforma inteligente de organización, consulta y monitoreo fluvial para Buenaventura y el Pacífico colombiano.
Implementa el *Documento Técnico Maestro* (SRS, ADD, casos de uso CU-01…CU-08, modelo PostGIS y Plan QA CP-01…CP-10)
del proyecto de Ingeniería de Sistemas de la **Universidad del Pacífico**.

**Integrantes:** Juan Sebastián Salazar Aguirre · Cristian López · Alexis Arroyo

---

## Qué incluye

Los cuatro componentes de la sección 1.3 del documento, en un solo cliente React (web/PWA y empaquetable con Capacitor) más una API NestJS:

| Componente | Ruta en la app | Qué hace |
|---|---|---|
| **App del pasajero** | `/` | Búsqueda de itinerarios con filtros y orden, Índice de Seguridad Fluvial, mapa de asientos en vivo, compra con tarifa comunitaria/turista/infante y códigos promocionales, pago (Nequi, Daviplata, PSE, tarjeta, Efecty, taquilla), tiquete QR firmado (válido sin conexión y dinámico cada 60 s con conexión), cancelación con política de reembolso, seguimiento satelital con ETA, notificaciones y calificaciones. |
| **Terminal del capitán** | `/capitan` | Alto contraste y "modo capitán simplificado". Escáner QR con cámara que valida en línea o **sin conexión** (HMAC con clave derivada del viaje + bloqueo de doble abordaje en IndexedDB), manifiesto de zarpe con verificación de chalecos, transmisión GPS por **MQTT** con **Store-and-Forward**, simulador de GPS y modo "zona sin cobertura", **SOS** (mantener 3 s + 5 s de cuenta regresiva, SOS silencioso con triple toque, respaldo por SMS). |
| **Consola DIMAR / Guardacostas** | `/dimar` | Radar marítimo en tiempo real con filtros (cooperativa, zona, velocidad), KPIs, alarma SOS sonora ininterrumpida hasta confirmar recepción, autorización de zarpes con revisión del manifiesto, alertas por excepción (desvío, exceso de velocidad, inactividad, fraude QR, sobrecupo), inyección de reportes meteorológicos, órdenes de puerto cerrado y análisis de tráfico. |
| **Motor de seguridad fluvial** | API `/seguridad` | Algoritmo 10.1 (clima 35 %, marea 25 %, historial 20 %, embarcación 20 %), modelo de mareas semidiurnas, restricción automática por mar de leva (FA-2) y algoritmo 10.2 de ETA con deriva por corriente de marea. |

Además: **portal del operador / cooperativa** (`/operador`: programación de horarios, flota, capitanes, rutas, taquilla en efectivo, liquidación de ventas y radar propio) y **panel de administración** (`/admin`: reportes con gráficas, usuarios y verificación de documentos, aprobación de empresas, rutas y muelles, viajes, promociones, auditoría y simulador de flota).

La carpeta `marea-tiquetes/` conserva sin cambios el prototipo de interfaz original hecho en Lovable; su paleta y tipografía se reutilizaron en el frontend.

## Arquitectura

```
 frontend/  React 19 + Vite + Tailwind 4 + Capacitor 7 (PWA)          backend/  NestJS 11 (Clean Architecture)
 ┌──────────────────────────────────────────────┐   REST /api/v1   ┌──────────────────────────────────────────────┐
 │ pasajero · capitán · operador · DIMAR · admin│ ───────────────► │ application: auth, catalogo, flota, viajes,  │
 │ Leaflet + OpenStreetMap + OpenSeaMap         │   Socket.io      │   reservas, abordaje, tracking, sos,         │
 │ IndexedDB (cola offline, paquete QR, tiquetes)│ ◄──────────────► │   autoridad, admin                           │
 │ WebCrypto (verificación HMAC sin red)        │   MQTT sobre WS  │ analytics: índice de seguridad, mareas, ETA  │
 └──────────────────────────────────────────────┘ ───────────────► │ domain: estados del viaje, geometría náutica │
                                                                    │ infrastructure: PostGIS, Redis, broker MQTT, │
                                                                    │   pasarela de pagos, notificaciones, QR      │
                                                                    └───────┬───────────────────┬──────────────────┘
                                                                  PostgreSQL 16 + PostGIS    Redis 7
```

| Capa del documento | Implementación | Nota |
|---|---|---|
| Backend NestJS + TypeORM | NestJS 11, TypeORM 0.3 | Esquema SQL fiel a la sección 9 (`backend/src/infrastructure/database/schema.sql`) |
| PostgreSQL 16 + PostGIS | `postgis/postgis:16-3.4` | Geometrías SRID 4326, índices GiST, `ST_DWithin` para lanchas a 5 mn de un SOS |
| TimescaleDB / hipertabla | Particionado nativo por mes de `telemetria_log` | Particiones creadas automáticamente |
| Redis Cluster 7 | Redis 7 (un nodo) | Candados `SET NX PX` por asiento y caché de última posición; si Redis cae, modo memoria |
| EMQX | Broker MQTT embebido (aedes) | Tópicos `fleet/{matricula}/telemetry` y `fleet/{matricula}/sos`, QoS 1, autenticación con JWT |
| Mapbox GL / OpenSeaMap | Leaflet + OpenStreetMap + OpenSeaMap | Sin claves de API |
| CIOH / NOAA | Open-Meteo (viento y oleaje, cada hora) + reportes CIOH inyectados por DIMAR | La API del CIOH no es pública |
| Wompi / PSE / Nequi | Pasarela *sandbox* | Nunca recibe datos de tarjeta (RNF07); permite simular rechazo |
| FCM / Twilio / correo | Bandeja de salida (tabla `notificaciones` + log) | Los avisos en la app llegan por WebSocket |
| SQLite en la terminal | IndexedDB | Equivalente web de `offline_telemetry_queue` |

## Puesta en marcha (desarrollo)

Requisitos: **Node.js 20+** (probado con 24) y **Docker Desktop**.

```bash
# 1. Base de datos y caché
docker compose up -d db redis          # PostGIS en el puerto 5434, Redis en 6379

# 2. API (crea el esquema y carga datos de demostración la primera vez)
cd backend
cp .env.example .env
npm install
npm run start:dev                      # http://localhost:3000/api/v1 · Swagger en /api/docs

# 3. Cliente web (en otra terminal)
cd frontend
npm install
npm run dev                            # http://localhost:5173 (si está ocupado, Vite usa el siguiente puerto)
```

`npm run seed` (en `backend/`) **borra todo** y vuelve a cargar los datos de demostración: 14 muelles, 17 rutas trazadas sobre el agua, 4 empresas (una pendiente de aprobación), 9 embarcaciones, 8 capitanes, ~440 viajes (7 días de historial y 2 semanas por delante), reservas, calificaciones, promociones y siniestralidad histórica. Tarifas, horarios y operadores son **de ejemplo**.

### Cuentas de demostración

Contraseña común: **`RutaSegura2026*`** (en la pantalla de ingreso hay botones de acceso rápido).

| Rol | Correo |
|---|---|
| Pasajero comunitario verificado | `pasajero@rutasegura.co` |
| Capitán (lancha El Pacífico, Buenaventura → Juanchaco 8:00 / 10:30 / 14:00) | `capitan@rutasegura.co` |
| Operador — Transporte Marítimo del Pacífico | `operador@rutasegura.co` |
| Autoridad marítima (DIMAR) | `dimar@rutasegura.co` |
| Administrador | `admin@rutasegura.co` |

### Guion para la demostración

1. **Pasajero** (`pasajero@`): buscar Buenaventura → Juanchaco para mañana, abrir un viaje, revisar el Índice de Seguridad, elegir 2 asientos, pagar con Nequi y abrir el tiquete QR. Puede probarse un código promocional (`BALLENAS2026`) y la cancelación desde *Mis viajes*.
2. **Capitán** (`capitan@`, idealmente en otra ventana o el celular): abrir el viaje de las 8:00 → *Iniciar abordaje* → escanear el QR (o pegar el código) → generar el manifiesto.
3. **DIMAR** (`dimar@`): pestaña *Zarpes* → revisar manifiesto → *Autorizar zarpe*. El pasajero recibe el aviso y su tiquete muestra «Sigue tu embarcación».
4. **Capitán**: pestaña *Navegación GPS* → *Iniciar transmisión* (simulador de GPS). Activar «Simular zona sin cobertura» unos minutos y luego desactivarlo: las muestras acumuladas se envían en un lote (CP-04). El pasajero ve la lancha moverse y el ETA.
5. **Capitán**: pestaña *SOS* → mantener presionado 3 s. En la consola DIMAR suena la alarma (pulsar antes *Activar alarma sonora*) y aparece el banner con posición y personas a bordo; confirmar recepción.
6. **DIMAR** → *Clima y puerto*: registrar un reporte de 38 nudos y ola de 3,2 m (CP-05): los viajes por mar abierto pasan a rojo, se bloquea la venta y los pasajeros reciben la advertencia.
7. **Admin** → *Simulación*: poner 4 lanchas a navegar para ver el radar con varias embarcaciones; revisar *Reportes* y *Auditoría* (el intento de un pasajero de abrir el radar queda como DENEGADO).

## Pruebas

```bash
cd backend
npm test            # 19 pruebas unitarias: algoritmos 10.1 y 10.2, mareas, máquina de estados, geometría, firma QR
npm run test:e2e    # 11 pruebas de integración contra PostGIS (requiere docker compose up -d db redis)
```

| Caso del Plan QA | Dónde se verifica | Resultado |
|---|---|---|
| CP-01 búsqueda < 800 ms | `test/casos-prueba.e2e-spec.ts` | ✔ (~0,25 s) |
| CP-02 dos compras simultáneas con 2 cupos | e2e (devuelve «Cupos agotados», sin sobreventa) | ✔ |
| CP-03 latencia de telemetría | prueba manual con socket.io-client | ✔ ~12 ms en local |
| CP-04 360 puntos sin señal → un lote | e2e (y reenvío idempotente) | ✔ |
| CP-05 alerta meteorológica | e2e + unitaria | ✔ semáforo rojo y venta bloqueada |
| CP-06 SOS < 3 s | e2e (consola recibe la alarma en ~0,1 s) | ✔ |
| CP-07 QR alterado / reutilizado | e2e + unitaria | ✔ |
| CP-08 ETA con corriente contraria (+12 min) | unitaria | ✔ |
| CP-09 RBAC 403 + auditoría | e2e | ✔ |
| CP-10 carga 5.000 usuarios / 50 TPS | `pruebas-carga/cp10-k6.js` (k6) | script listo; no ejecutado a escala |

Reglas adicionales cubiertas: RN-01 (no fechas pasadas), RN-02 (ventas en línea se cierran 15 min antes), RN-03 (capacidad DIMAR con decremento atómico de cupos), RN-04 (menores de 2 años con tarifa de seguro), RN-05 (10 nudos en bahía interna, 25 en mar abierto), RNF11 (cabecera `Idempotency-Key`), RNF12 (candado Redis por asiento + índice único parcial en PostgreSQL).

## Trazabilidad (resumen)

| Requerimientos | Caso de uso | Backend | Pantalla |
|---|---|---|---|
| RF01–RF06 cuentas, recuperación por código, documento | — | `modules/auth` | `/registro`, `/ingresar`, `/recuperar`, `/perfil` |
| RF07–RF13 búsqueda, filtros, orden | CU-01 | `viajes.service.buscar` | `/` |
| RF14–RF15 asientos | CU-02 | `viajes.service.asientos`, `reservas.service.crearReserva` | `/viaje/:id` |
| RF17–RF22 cotización, promociones, pago | CU-02 | `reservas.service.calcular / pagar` | `/viaje/:id`, `/pago/:id` |
| RF23–RF27 tiquete QR, comprobante, descarga | CU-02 | `infrastructure/security/qr-signer.ts` | `/tiquete/:id` |
| RF28, RF45 escaneo QR | CU-07, CU-05b | `reservas.service.validarQr / paqueteOffline` | `/capitan/viaje/:id` |
| RF29–RF30 cancelación y reembolso | — | `reservas.service.cancelar` | `/mis-viajes` |
| RF31–RF33 estado, GPS, notificaciones | CU-03, CU-05 | `tracking/telemetria.service.ts`, `live.gateway.ts` | `/seguimiento/:id`, `/notificaciones` |
| RF34–RF35 historial y calificación | — | `reservas.service.misReservas`, `viajes.service.calificar` | `/mis-viajes` |
| RF36–RF45 empresas, flota, capitanes, rutas, horarios, precios, ocupación, estado, pasajeros | CU-07 | `modules/flota`, `modules/catalogo`, `viajes.service` | `/operador` |
| RF46–RF50 administración y reportes | CU-08 | `modules/admin` | `/admin` |
| Índice de Seguridad, clima, mareas, cierre de puerto | CU-04 | `analytics/*`, `modules/seguridad` | `/viaje/:id`, `/dimar` |
| SOS | CU-06 | `modules/emergencias` (HTTP y MQTT) | `/capitan/viaje/:id`, `/dimar` |
| Radar, KPIs, zarpes, alertas | CU-07, CU-08 | `modules/autoridad` (`/authority/fleet-radar`) | `/dimar` |

## Despliegue actual (VPS)

| Qué | Dónde |
|---|---|
| Aplicación web | http://2.24.100.82:8089 |
| Descarga del APK | http://2.24.100.82:8089/descargas/RutaSegura.apk |
| Documentación de la API | http://2.24.100.82:8089/api/docs |
| Código en el servidor | `/opt/rutasegura` (secretos en `deploy/.env`, sólo root) |

El stack (`deploy/docker-compose.vps.yml`, proyecto `rutasegura`) queda aislado: PostgreSQL/PostGIS, Redis y la API no publican puertos; Nginx expone sólo el 8089 y redirige `/api`, `/socket.io` y `/mqtt` (MQTT sobre WebSocket).

```bash
# actualizar después de cambios (en el servidor, dentro de /opt/rutasegura)
docker compose -p rutasegura -f deploy/docker-compose.vps.yml --env-file deploy/.env up -d --build
# reiniciar los datos de demostración (borra todo)
docker exec rutasegura-backend-1 node dist/infrastructure/database/seed.js && docker exec rutasegura-redis-1 redis-cli FLUSHALL && docker restart rutasegura-backend-1
```

El servidor no tiene dominio ni HTTPS. La app nativa funciona completa; en el **navegador** por `http://IP` el escáner QR con video en vivo y el GPS real no están disponibles (el navegador los exige en https). Ahí se usa **«Foto del QR»** o se pega el código, y el simulador de GPS.

## App móvil (Capacitor / APK)

El proyecto Android está versionado en `frontend/android/` con los permisos (cámara, ubicación, vibración, tráfico http), la consulta de `IMAGE_CAPTURE` para «Foto del QR» y los íconos de Ruta Segura.

```powershell
cd frontend
$env:VITE_API_URL="http://2.24.100.82:8089"     # servidor al que se conecta la app (MQTT usa /mqtt del mismo servidor)
npx vite build; npx cap copy android
cd android
$env:JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"   # Capacitor 7 requiere JDK 21
.\gradlew.bat assembleDebug                     # → app/build/outputs/apk/debug/app-debug.apk
```

En la app nativa el escáner usa el decodificador JavaScript (Web Worker): la API `BarcodeDetector` del WebView de Android depende de Google Play Services y cerraba la aplicación. Para transmitir el GPS con la pantalla apagada habría que agregar un plugin de geolocalización en segundo plano.

## Despliegue con Docker

```bash
docker compose --profile app up -d --build   # backend + frontend (Nginx) en http://localhost:8088 (cambie con FRONTEND_PORT)
```

Antes de producción cambie `JWT_SECRET` y `QR_SECRET` en `docker-compose.yml`, y `DEV_EXPONER_CODIGOS=false` (en desarrollo la API devuelve el código de recuperación de contraseña para poder probar sin correo).

## Estructura

```
backend/
  src/domain/            reglas puras: estados del viaje, geometría náutica, enumeraciones
  src/analytics/         índice de seguridad (10.1), mareas, ETA con deriva (10.2)
  src/infrastructure/    esquema SQL, entidades, semilla, Redis, pagos, notificaciones, QR, tiempo real
  src/modules/           casos de uso (controladores + servicios) y broker MQTT
  test/                  casos de prueba CP-xx
frontend/
  src/pages/             pasajero, auth, capitan/, operador/, autoridad/, admin/
  src/components/        mapa náutico, mapa de asientos, medidor del índice, QR, UI
  src/lib/               API, sesión, sockets, MQTT, IndexedDB offline, verificación QR
pruebas-carga/           script k6 para CP-10
marea-tiquetes/          prototipo original (Lovable), sin cambios
```

## Limitaciones y pendientes

- **Integraciones externas simuladas:** la pasarela de pagos es *sandbox*; los SMS, correos y *push* se registran en la bandeja de salida en lugar de enviarse; no hay transmisión satelital (Garmin/Iridium). Cada una tiene su adaptador aislado en `backend/src/infrastructure/` para conectar el proveedor real.
- **Datos de ejemplo:** tarifas, horarios, operadores, matrículas e incidentes históricos son ficticios y deben validarse con las cooperativas y la Capitanía. Las coordenadas de muelles y corredores son aproximadas (verificadas visualmente sobre OpenStreetMap para que vayan por el agua), no cartografía náutica oficial; los tramos por esteros y ríos son esquemáticos.
- **Mareas:** modelo armónico de dos constituyentes (M2 + S2) calibrado al rango de ~4,5 m; en producción debe reemplazarse por la tabla de predicción del CIOH.
- **SOS silencioso:** en web se activa con triple toque sobre el encabezado del viaje; la combinación de botones físicos (volumen/encendido) requiere un plugin nativo.
- **CP-10** tiene el script k6 pero no se ejecutó con 5.000 usuarios reales.
