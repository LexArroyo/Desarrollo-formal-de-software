# Guía de exposición — Ruta Segura

Guion de unos 15 minutos. Lo que va entre comillas se puede decir tal cual.

## 1. El problema (1 min)

> "En Buenaventura miles de personas dependen de las lanchas para llegar a Juanchaco, La Bocana o los ríos. Hoy no hay horarios confiables, las tarifas cambian según quién te atienda, no se controla el sobrecupo y, cuando una lancha tiene una emergencia en un estero sin señal, nadie sabe dónde está."

## 2. La solución (1 min)

> "Ruta Segura es una plataforma con cuatro componentes: una app para el pasajero, una terminal para el capitán, una consola para la DIMAR y la Guardacostas, y un motor que calcula qué tan seguro es cada viaje."

Además tiene un portal para las cooperativas y un panel de administración.

## 3. Stack tecnológico (3 min)

| Capa | Tecnología | Por qué |
|---|---|---|
| App móvil y web | React 19 + Vite + Tailwind 4, empaquetada con Capacitor 7 | Un solo código sirve como página web y como APK Android |
| Backend | NestJS 11 (Node.js + TypeScript) | Modular y tipado; cada caso de uso es un módulo |
| Base de datos | PostgreSQL 16 + PostGIS | Guarda rutas y posiciones como geometrías y calcula distancias reales en el mar |
| Caché y bloqueos | Redis 7 | Bloquea un asiento 10 minutos mientras alguien paga |
| Tiempo real | Socket.io (WebSockets) | La lancha se mueve en el mapa sin recargar |
| Telemetría | MQTT (broker aedes) | Protocolo IoT, liviano para celulares con mala señal |
| Mapas | Leaflet + OpenStreetMap + OpenSeaMap | Cartas náuticas gratis, sin claves de API |
| Clima | Open-Meteo + reportes que ingresa la DIMAR | Viento y oleaje reales de la bahía |
| Seguridad | JWT + bcrypt + HMAC-SHA256 | Sesiones, contraseñas cifradas y QR imposibles de falsificar |
| Despliegue | Docker + Nginx en un VPS Ubuntu | Todo levanta con un comando |
| Pruebas | Jest + Supertest; k6 para carga | Verifican los casos de prueba del documento |

**Si preguntan por qué no se usó exactamente lo del documento:**

- **Next.js:** se unificó todo en una sola app React para no mantener dos proyectos.
- **EMQX:** se cambió por un broker MQTT embebido, más liviano para la fase 1.
- **Mapbox:** se usó OpenStreetMap, que es gratuito.
- **TimescaleDB:** se usó el particionado nativo de PostgreSQL por mes.
- **SQLite en el celular:** se usó IndexedDB, que cumple la misma función.

## 4. Lo técnico que vale la pena explicar (4 min)

**a) Índice de Seguridad Fluvial (algoritmo 10.1)**

> "Cada viaje tiene un puntaje de 0 a 100: 35 % clima, 25 % marea, 20 % historial de accidentes en esa ruta y 20 % estado de la lancha. Si hay más de 25 nudos de viento en una bocana abierta, el sistema bloquea la venta automáticamente."

**b) No se puede vender el mismo asiento dos veces**

> "Usamos tres capas: un bloqueo en Redis por asiento, una resta atómica de cupos en la base de datos y un índice único. Lo probamos con dos compras simultáneas por los últimos dos cupos: solo una pasa y la otra recibe 'Cupos agotados'."

**c) QR firmado**

> "Cada tiquete lleva una firma HMAC-SHA256. Si alguien cambia un solo carácter, el QR se rechaza. Si lo intenta usar dos veces, sale 'Tiquete ya utilizado a las…'. El celular del capitán puede validarlo incluso sin internet."

**d) Funciona sin señal (Store-and-Forward)**

> "En los esteros se pierde la señal. La terminal guarda las posiciones GPS en el teléfono y, cuando vuelve la cobertura, las envía en un solo lote sin perder ni duplicar ninguna."

**e) SOS**

> "El capitán mantiene presionado 3 segundos. En menos de un segundo suena la alarma en la consola de la DIMAR con la posición y las personas a bordo, y se avisa a las lanchas que están a menos de 5 millas."

## 5. Demo en vivo (5 min)

**Preparar antes de empezar:**

- Computador en http://2.24.100.82:8089: una ventana normal con la sesión de **pasajero** y una ventana de **incógnito** con la de **DIMAR** (tienen que ser ventanas distintas porque comparten la sesión).
- Celular con el APK (http://2.24.100.82:8089/descargas/RutaSegura.apk) y la sesión de **capitán**.
- 5 minutos antes: entrar como admin → **Simulación → Iniciar**, para que se vean lanchas moviéndose en el radar.
- En la consola DIMAR, pulsar **"Activar alarma sonora"**.

**Orden:**

1. **Pasajero:** buscar Buenaventura → Juanchaco y mostrar el Índice de Seguridad. Comprar en la lancha **El Pacífico** (Transporte Marítimo del Pacífico), que es la del capitán de prueba. Pagar con Nequi y mostrar el QR.
2. **Capitán (celular):** abrir ese viaje → *Iniciar abordaje* → escanear el QR en la pantalla del computador (si la cámara en vivo falla, usar **"Foto del QR"**) → generar el manifiesto.
3. **DIMAR:** pestaña *Zarpes* → *Autorizar zarpe*.
4. **Capitán:** *Navegación GPS* → *Iniciar transmisión*. El pasajero entra a *Mis viajes* → *Sigue tu embarcación* y ve la lancha moverse.
5. **Capitán:** botón SOS. En la consola suena la alarma.
6. **DIMAR:** *Clima y puerto* → registrar 38 nudos y ola de 3,2 m. Los viajes se ponen en rojo y se bloquea la venta.

Contraseña de todas las cuentas de demostración: `RutaSegura2026*`.

## 6. Calidad (1 min)

> "Automatizamos los casos de prueba del documento: 19 pruebas unitarias y 11 de integración, todas en verde. La búsqueda responde en 0,25 s cuando se pedía menos de 0,8, y el SOS llega en 0,1 s cuando se pedía menos de 3."

## 7. Limitaciones (decirlas antes de que las pregunten)

> "Los pagos, los SMS y las notificaciones push están en modo de prueba, sin proveedores reales. Las tarifas y los horarios son de ejemplo y hay que validarlos con las cooperativas. Además, el servidor todavía no tiene dominio ni HTTPS, por eso la app completa es el APK."

## 8. Preguntas probables

- **¿Arquitectura?** "Arquitectura limpia: dominio, casos de uso e infraestructura separados."
- **¿Cómo protegen las contraseñas?** "Con bcrypt, nunca se guardan en texto plano."
- **¿Y si un pasajero no tiene cuenta bancaria?** "El operador le vende en efectivo desde la taquilla y le emite el mismo QR."
- **¿Y si alguien intenta entrar a la consola DIMAR sin permiso?** "Recibe un error 403 y el intento queda registrado en la auditoría."
