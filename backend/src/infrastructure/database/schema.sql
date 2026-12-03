-- =====================================================================
-- RUTA SEGURA — Esquema relacional y geoespacial (PostgreSQL 16 + PostGIS)
-- Basado en la sección 9 del Documento Técnico (SRID 4326 / WGS 84).
-- Script idempotente: se ejecuta al iniciar el backend.
-- =====================================================================

-- 1. EXTENSIONES
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. EMPRESAS TRANSPORTADORAS (OperadorTransporte) — RF36, RF47
CREATE TABLE IF NOT EXISTS empresas (
    id_empresa UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nit VARCHAR(20) NOT NULL UNIQUE,
    razon_social VARCHAR(150) NOT NULL,
    habilitacion_mintransporte VARCHAR(40),
    telefono VARCHAR(20),
    correo VARCHAR(120),
    color VARCHAR(9) NOT NULL DEFAULT '#0f766e',
    estado VARCHAR(15) NOT NULL DEFAULT 'PENDIENTE', -- 'PENDIENTE', 'APROBADA', 'SUSPENDIDA'
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. USUARIOS (Usuario abstracto -> Pasajero, Capitan, Operador, Autoridad, Admin) — RF01..RF06, RF46
CREATE TABLE IF NOT EXISTS usuarios (
    id_usuario UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nombre_completo VARCHAR(120) NOT NULL,
    correo VARCHAR(120) NOT NULL UNIQUE,
    telefono VARCHAR(20) NOT NULL UNIQUE,
    password_hash VARCHAR(100) NOT NULL,
    rol VARCHAR(15) NOT NULL DEFAULT 'PASAJERO', -- 'PASAJERO','CAPITAN','OPERADOR','AUTORIDAD','ADMIN'
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    -- Pasajero
    tipo_documento VARCHAR(5),
    num_documento VARCHAR(30),
    comunidad_residencia VARCHAR(100),
    tipo_usuario VARCHAR(15) NOT NULL DEFAULT 'TURISTA', -- 'TURISTA','COMUNITARIO'
    documento_archivo VARCHAR(255),
    estado_verificacion VARCHAR(15) NOT NULL DEFAULT 'SIN_DOCUMENTO', -- 'SIN_DOCUMENTO','PENDIENTE','VERIFICADO','RECHAZADO'
    -- Capitán
    licencia_dimar VARCHAR(40),
    anios_experiencia INT,
    vigencia_certificado DATE,
    -- Capitán / Operador -> empresa
    empresa_id UUID REFERENCES empresas(id_empresa) ON DELETE SET NULL,
    -- Recuperación de contraseña (RF04)
    codigo_recuperacion_hash VARCHAR(100),
    codigo_recuperacion_expira TIMESTAMPTZ,
    intentos_recuperacion INT NOT NULL DEFAULT 0,
    ultimo_acceso TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_usuarios_rol ON usuarios(rol);
CREATE INDEX IF NOT EXISTS idx_usuarios_empresa ON usuarios(empresa_id);

-- 4. MUELLES Y PUERTOS
CREATE TABLE IF NOT EXISTS muelles (
    id_muelle VARCHAR(20) PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    comunidad VARCHAR(100) NOT NULL,
    tipo VARCHAR(10) NOT NULL DEFAULT 'BAHIA', -- 'PUERTO','BAHIA','RIO'
    ubicacion GEOMETRY(Point, 4326) NOT NULL,
    es_flotante BOOLEAN DEFAULT TRUE,
    calado_minimo_mts NUMERIC(3,1) DEFAULT 1.5,
    tasa_uso_cop NUMERIC(10,2) NOT NULL DEFAULT 0,
    activo BOOLEAN DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_muelles_geom ON muelles USING GIST(ubicacion);

-- 5. RUTAS FLUVIALES / MARÍTIMAS — RF39, RF48
CREATE TABLE IF NOT EXISTS rutas (
    codigo_ruta VARCHAR(30) PRIMARY KEY,
    nombre VARCHAR(120) NOT NULL,
    origen_id VARCHAR(20) NOT NULL REFERENCES muelles(id_muelle),
    destino_id VARCHAR(20) NOT NULL REFERENCES muelles(id_muelle),
    distancia_millas NUMERIC(5,2) NOT NULL,
    tiempo_promedio_min INT NOT NULL,
    trazado_canal GEOMETRY(LineString, 4326) NOT NULL,
    zona VARCHAR(20) NOT NULL DEFAULT 'BAHIA_INTERNA', -- 'BAHIA_INTERNA','MAR_ABIERTO','ESTERO_RIO'
    mar_abierto BOOLEAN NOT NULL DEFAULT FALSE, -- cruza bocanas abiertas (restricción FA-2)
    calado_requerido_mts NUMERIC(3,1) NOT NULL DEFAULT 1.0,
    creada_por_empresa UUID REFERENCES empresas(id_empresa) ON DELETE SET NULL,
    activa BOOLEAN DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_rutas_trazado ON rutas USING GIST(trazado_canal);
CREATE INDEX IF NOT EXISTS idx_rutas_origen_destino ON rutas(origen_id, destino_id);

-- 6. EMBARCACIONES — RF37
CREATE TABLE IF NOT EXISTS embarcaciones (
    matricula_dimar VARCHAR(30) PRIMARY KEY,
    nombre_lancha VARCHAR(100) NOT NULL,
    operador_id UUID NOT NULL REFERENCES empresas(id_empresa) ON DELETE CASCADE,
    tipo VARCHAR(20) NOT NULL DEFAULT 'LANCHA', -- 'LANCHA','MOTONAVE','PANGA'
    capacidad_pasajeros INT NOT NULL CHECK (capacidad_pasajeros > 0),
    potencia_motores_hp INT NOT NULL,
    numero_motores INT NOT NULL DEFAULT 1,
    velocidad_crucero_nudos NUMERIC(4,1) NOT NULL DEFAULT 18,
    eslora_metros NUMERIC(4,2),
    chalecos_certificados INT NOT NULL,
    fecha_vence_inspeccion DATE NOT NULL,
    poliza_vigente_hasta DATE,
    estado VARCHAR(30) DEFAULT 'OPERATIVA' -- 'OPERATIVA', 'MANTENIMIENTO', 'SUSPENDIDA'
);

-- 7. VIAJES PROGRAMADOS — RF40..RF44, diagrama de estados 8.3
CREATE TABLE IF NOT EXISTS viajes (
    id_viaje UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    codigo_ruta VARCHAR(30) NOT NULL REFERENCES rutas(codigo_ruta),
    matricula_lancha VARCHAR(30) NOT NULL REFERENCES embarcaciones(matricula_dimar),
    capitan_id UUID NOT NULL REFERENCES usuarios(id_usuario),
    fecha_hora_salida TIMESTAMP WITH TIME ZONE NOT NULL,
    fecha_hora_arribo_estimada TIMESTAMP WITH TIME ZONE NOT NULL,
    tarifa_cop NUMERIC(10,2) NOT NULL,
    tarifa_comunitaria_cop NUMERIC(10,2) NOT NULL,
    capacidad INT NOT NULL,
    cupos_disponibles INT NOT NULL CHECK (cupos_disponibles >= 0),
    abordados INT NOT NULL DEFAULT 0,
    estado VARCHAR(30) DEFAULT 'PROGRAMADO', -- 'PROGRAMADO','RETRASADO','ABORDANDO','EN_NAVEGACION','EN_EMERGENCIA','ARRIBADO','FINALIZADO','CANCELADO'
    retraso_min INT NOT NULL DEFAULT 0,
    motivo_estado VARCHAR(255),
    score_seguridad INT DEFAULT 100,
    manifiesto_generado_at TIMESTAMPTZ,
    chalecos_verificados INT,
    zarpe_autorizado_por UUID REFERENCES usuarios(id_usuario),
    zarpe_autorizado_at TIMESTAMPTZ,
    hora_zarpe_real TIMESTAMPTZ,
    hora_arribo_real TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_viajes_busqueda ON viajes(codigo_ruta, fecha_hora_salida, estado);
CREATE INDEX IF NOT EXISTS idx_viajes_capitan ON viajes(capitan_id, fecha_hora_salida);

-- 8. PROMOCIONES — RF18
CREATE TABLE IF NOT EXISTS promociones (
    codigo VARCHAR(30) PRIMARY KEY,
    descripcion VARCHAR(200) NOT NULL,
    porcentaje INT CHECK (porcentaje BETWEEN 1 AND 100),
    monto_fijo_cop NUMERIC(10,2),
    valido_desde TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    valido_hasta TIMESTAMPTZ NOT NULL,
    usos_maximos INT,
    usos INT NOT NULL DEFAULT 0,
    activa BOOLEAN NOT NULL DEFAULT TRUE
);

-- 9. RESERVAS — RF17..RF22, RF29, CU-02
CREATE TABLE IF NOT EXISTS reservas (
    id_reserva UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    codigo VARCHAR(12) NOT NULL UNIQUE,
    usuario_id UUID REFERENCES usuarios(id_usuario),
    viaje_id UUID NOT NULL REFERENCES viajes(id_viaje),
    cant_pasajeros INT NOT NULL CHECK (cant_pasajeros > 0),
    subtotal NUMERIC(12,2) NOT NULL,
    tasa_muelle NUMERIC(12,2) NOT NULL DEFAULT 0,
    descuento NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_pagar NUMERIC(12,2) NOT NULL,
    comision_plataforma NUMERIC(12,2) NOT NULL DEFAULT 0,
    codigo_promo VARCHAR(30) REFERENCES promociones(codigo),
    estado_pago VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE', -- 'PENDIENTE','APROBADO','RECHAZADO','EXPIRADO','CANCELADO','REEMBOLSADO','REEMBOLSO_PARCIAL'
    metodo_pago VARCHAR(20), -- 'NEQUI','DAVIPLATA','PSE','TARJETA','EFECTY','TAQUILLA','EFECTIVO_TAQUILLA'
    referencia_pago VARCHAR(40),
    canal VARCHAR(10) NOT NULL DEFAULT 'APP', -- 'APP','TAQUILLA'
    correo_contacto VARCHAR(120),
    telefono_contacto VARCHAR(20),
    expira_at TIMESTAMPTZ,
    pagado_at TIMESTAMPTZ,
    cancelado_at TIMESTAMPTZ,
    monto_reembolsado NUMERIC(12,2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_reservas_usuario ON reservas(usuario_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reservas_viaje ON reservas(viaje_id);
CREATE INDEX IF NOT EXISTS idx_reservas_expira ON reservas(estado_pago, expira_at);

-- 10. TIQUETES (un tiquete QR por pasajero) — RF23..RF28, RF45
CREATE TABLE IF NOT EXISTS tiquetes (
    id_tiquete UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    reserva_id UUID NOT NULL REFERENCES reservas(id_reserva) ON DELETE CASCADE,
    viaje_id UUID NOT NULL REFERENCES viajes(id_viaje),
    asiento VARCHAR(5) NOT NULL,
    nombre_pasajero VARCHAR(120) NOT NULL,
    documento VARCHAR(30) NOT NULL,
    edad INT NOT NULL CHECK (edad >= 0 AND edad < 120),
    telefono_emergencia VARCHAR(20) NOT NULL,
    tipo_tarifa VARCHAR(15) NOT NULL DEFAULT 'TURISTA', -- 'TURISTA','COMUNITARIO','INFANTE'
    valor NUMERIC(10,2) NOT NULL,
    estado VARCHAR(15) NOT NULL DEFAULT 'RESERVADO', -- 'RESERVADO','PAGADO','ABORDADO','CANCELADO','EXPIRADO'
    qr_token TEXT,
    abordado_at TIMESTAMPTZ,
    abordado_por UUID REFERENCES usuarios(id_usuario),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- RNF12 / CP-02: dos usuarios no pueden tener el mismo asiento activo en el mismo viaje
CREATE UNIQUE INDEX IF NOT EXISTS ux_tiquetes_asiento_activo
    ON tiquetes(viaje_id, asiento) WHERE estado IN ('RESERVADO','PAGADO','ABORDADO');
CREATE INDEX IF NOT EXISTS idx_tiquetes_reserva ON tiquetes(reserva_id);

-- 11. TRANSACCIONES (pagos y reembolsos) — RF21, RF30, RNF11
CREATE TABLE IF NOT EXISTS transacciones (
    id_transaccion UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    reserva_id UUID NOT NULL REFERENCES reservas(id_reserva) ON DELETE CASCADE,
    tipo VARCHAR(10) NOT NULL, -- 'PAGO','REEMBOLSO'
    metodo VARCHAR(20) NOT NULL,
    monto NUMERIC(12,2) NOT NULL,
    estado VARCHAR(15) NOT NULL, -- 'APROBADO','RECHAZADO','PENDIENTE'
    referencia_externa VARCHAR(60),
    idempotency_key VARCHAR(80) UNIQUE,
    detalle VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. TELEMETRÍA (PARTICIONADA POR MES) — CU-05, RF32
CREATE TABLE IF NOT EXISTS telemetria_log (
    id_telemetria BIGSERIAL,
    id_viaje UUID REFERENCES viajes(id_viaje),
    matricula VARCHAR(30),
    muestra_id VARCHAR(64),
    posicion GEOMETRY(Point, 4326) NOT NULL,
    velocidad_nudos NUMERIC(4,1) NOT NULL,
    rumbo_grados NUMERIC(5,1),
    altitud_mts NUMERIC(6,1),
    nivel_bateria INT,
    precision_mts NUMERIC(6,1),
    origen VARCHAR(10) NOT NULL DEFAULT 'HTTP', -- 'MQTT','HTTP','LOTE'
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    recibido_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    PRIMARY KEY (id_telemetria, created_at)
) PARTITION BY RANGE (created_at);
CREATE TABLE IF NOT EXISTS telemetria_log_default PARTITION OF telemetria_log DEFAULT;
CREATE INDEX IF NOT EXISTS idx_telemetria_pos ON telemetria_log USING GIST(posicion);
CREATE INDEX IF NOT EXISTS idx_telemetria_viaje_tiempo ON telemetria_log(id_viaje, created_at DESC);
ALTER TABLE telemetria_log ALTER COLUMN muestra_id TYPE VARCHAR(64);
-- Store-and-Forward: una muestra reenviada no se duplica
CREATE UNIQUE INDEX IF NOT EXISTS ux_telemetria_muestra ON telemetria_log(muestra_id, created_at);

-- 13. INCIDENTES SOS — CU-06
CREATE TABLE IF NOT EXISTS incidentes_sos (
    id_incidente UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    id_viaje UUID REFERENCES viajes(id_viaje),
    matricula VARCHAR(30),
    capitan_id UUID REFERENCES usuarios(id_usuario),
    tipo_alerta VARCHAR(50) NOT NULL, -- 'AVERIA_MOTOR','VIA_DE_AGUA','MEDICA','ACCIDENTE','INCENDIO','ASALTO','OTRO'
    posicion_sos GEOMETRY(Point, 4326) NOT NULL,
    velocidad_nudos NUMERIC(4,1),
    rumbo_grados NUMERIC(5,1),
    personas_a_bordo INT NOT NULL,
    silencioso BOOLEAN NOT NULL DEFAULT FALSE,
    descripcion VARCHAR(500),
    canales VARCHAR(200),
    lanchas_notificadas INT NOT NULL DEFAULT 0,
    estado_atencion VARCHAR(30) DEFAULT 'DISPARADA', -- 'DISPARADA','EN_ATENCION_SAR','RESCATADOS','FALSA_ALARMA'
    atendido_por UUID REFERENCES usuarios(id_usuario),
    atendido_at TIMESTAMPTZ,
    resuelto_at TIMESTAMPTZ,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_incidentes_sos_geom ON incidentes_sos USING GIST(posicion_sos);

-- 14. HISTÓRICO DE SINIESTROS NÁUTICOS (alimenta F_hist del Índice de Seguridad)
CREATE TABLE IF NOT EXISTS incidentes_historicos (
    id SERIAL PRIMARY KEY,
    codigo_ruta VARCHAR(30) REFERENCES rutas(codigo_ruta) ON DELETE CASCADE,
    fecha DATE NOT NULL,
    tipo VARCHAR(40) NOT NULL,
    descripcion VARCHAR(255)
);
CREATE INDEX IF NOT EXISTS idx_incidentes_hist_ruta ON incidentes_historicos(codigo_ruta, fecha);

-- 15. REPORTES METEOROLÓGICOS (CIOH / NOAA / Open-Meteo / inyección manual) — CU-04
CREATE TABLE IF NOT EXISTS reportes_clima (
    id SERIAL PRIMARY KEY,
    zona VARCHAR(40) NOT NULL DEFAULT 'BAHIA_BUENAVENTURA',
    fuente VARCHAR(20) NOT NULL, -- 'OPEN_METEO','CIOH_SINTETICO','MANUAL','SIMULADO'
    viento_nudos NUMERIC(5,1) NOT NULL,
    rafagas_nudos NUMERIC(5,1),
    altura_ola_mts NUMERIC(4,1) NOT NULL,
    lluvia_mm NUMERIC(5,1) DEFAULT 0,
    descripcion VARCHAR(200),
    reportado_por UUID REFERENCES usuarios(id_usuario),
    vigente_hasta TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_clima_reciente ON reportes_clima(created_at DESC);

-- 16. ÓRDENES DE PUERTO (cierre por Capitanía / DIMAR) — CU-01 flujo 4b
CREATE TABLE IF NOT EXISTS ordenes_puerto (
    id SERIAL PRIMARY KEY,
    tipo VARCHAR(20) NOT NULL DEFAULT 'CIERRE_PUERTO',
    motivo VARCHAR(255) NOT NULL,
    alcance VARCHAR(20) NOT NULL DEFAULT 'TODAS', -- 'TODAS','MAR_ABIERTO'
    activa BOOLEAN NOT NULL DEFAULT TRUE,
    emitida_por UUID REFERENCES usuarios(id_usuario),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    levantada_at TIMESTAMPTZ
);

-- 17. ALERTAS POR EXCEPCIÓN (desvío, exceso de velocidad, inactividad, SOS, clima, fraude QR)
CREATE TABLE IF NOT EXISTS alertas (
    id SERIAL PRIMARY KEY,
    tipo VARCHAR(30) NOT NULL,
    severidad VARCHAR(10) NOT NULL DEFAULT 'MEDIA', -- 'BAJA','MEDIA','ALTA','CRITICA'
    id_viaje UUID REFERENCES viajes(id_viaje) ON DELETE CASCADE,
    matricula VARCHAR(30),
    mensaje VARCHAR(300) NOT NULL,
    datos JSONB,
    atendida BOOLEAN NOT NULL DEFAULT FALSE,
    atendida_por UUID REFERENCES usuarios(id_usuario),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_alertas_recientes ON alertas(atendida, created_at DESC);

-- 18. NOTIFICACIONES (app, correo, SMS, push) — RF25, RF33
CREATE TABLE IF NOT EXISTS notificaciones (
    id SERIAL PRIMARY KEY,
    usuario_id UUID REFERENCES usuarios(id_usuario) ON DELETE CASCADE,
    destino VARCHAR(120),
    canal VARCHAR(10) NOT NULL DEFAULT 'APP', -- 'APP','EMAIL','SMS','PUSH'
    tipo VARCHAR(30) NOT NULL DEFAULT 'INFO',
    titulo VARCHAR(150) NOT NULL,
    mensaje VARCHAR(1000) NOT NULL,
    datos JSONB,
    leida BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notificaciones_usuario ON notificaciones(usuario_id, created_at DESC);

-- 19. CALIFICACIONES DEL SERVICIO — RF35
CREATE TABLE IF NOT EXISTS calificaciones (
    id SERIAL PRIMARY KEY,
    usuario_id UUID NOT NULL REFERENCES usuarios(id_usuario) ON DELETE CASCADE,
    viaje_id UUID NOT NULL REFERENCES viajes(id_viaje) ON DELETE CASCADE,
    puntuacion INT NOT NULL CHECK (puntuacion BETWEEN 1 AND 5),
    comentario VARCHAR(500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (usuario_id, viaje_id)
);

-- 20. AUDITORÍA Y LOGS DE SEGURIDAD — CP-09, CU-04 (consulta del índice)
CREATE TABLE IF NOT EXISTS auditoria (
    id BIGSERIAL PRIMARY KEY,
    usuario_id UUID,
    rol VARCHAR(15),
    accion VARCHAR(60) NOT NULL,
    recurso VARCHAR(200),
    resultado VARCHAR(10) NOT NULL DEFAULT 'OK', -- 'OK','DENEGADO','ERROR'
    ip VARCHAR(60),
    detalle JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_auditoria_fecha ON auditoria(created_at DESC);
