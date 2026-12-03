import { DataSource } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { CONFIG } from '../../config';
import { Coordenada, coordsALineString, longitudPolilinea } from '../../domain/geo';
import { QrSigner } from '../security/qr-signer';
import { Calificacion, Embarcacion, Empresa, Reserva, Tiquete, Transaccion, Usuario, Viaje } from './entities';

/**
 * Datos de demostración del Distrito de Buenaventura: muelles, corredores náuticos (PostGIS),
 * cooperativas, flota, capitanes, horarios de 3 semanas, reservas, historial y calificaciones.
 * Las tarifas, horarios y operadores son de ejemplo (pendientes de validar con las cooperativas).
 */
export const PASSWORD_DEMO = 'RutaSegura2026*';
const TZ = '-05:00';

type MuelleSeed = { id: string; nombre: string; comunidad: string; tipo: 'PUERTO' | 'BAHIA' | 'RIO'; lat: number; lng: number; tasa: number; calado: number };
const MUELLES: MuelleSeed[] = [
  { id: 'BUN-TUR', nombre: 'Muelle Turístico de Buenaventura', comunidad: 'Buenaventura', tipo: 'PUERTO', lat: 3.889, lng: -77.079, tasa: 2000, calado: 2.0 },
  { id: 'JUA', nombre: 'Muelle de Juanchaco', comunidad: 'Juanchaco', tipo: 'BAHIA', lat: 3.9265, lng: -77.359, tasa: 0, calado: 1.5 },
  { id: 'LAD', nombre: 'Embarcadero de Ladrilleros', comunidad: 'Ladrilleros', tipo: 'BAHIA', lat: 3.947, lng: -77.382, tasa: 0, calado: 1.2 },
  { id: 'LBO', nombre: 'Muelle de La Bocana', comunidad: 'La Bocana', tipo: 'BAHIA', lat: 3.836, lng: -77.1738, tasa: 0, calado: 1.2 },
  { id: 'PIA', nombre: 'Muelle de Pianguita', comunidad: 'Pianguita', tipo: 'BAHIA', lat: 3.8505, lng: -77.158, tasa: 0, calado: 1.0 },
  { id: 'BAZ', nombre: 'Muelle de Bazán Bocana', comunidad: 'Bazán Bocana', tipo: 'BAHIA', lat: 3.83, lng: -77.192, tasa: 0, calado: 1.0 },
  { id: 'MER', nombre: 'Muelle de Puerto Merizalde', comunidad: 'Puerto Merizalde', tipo: 'BAHIA', lat: 3.26, lng: -77.47, tasa: 0, calado: 1.5 },
  { id: 'DAG', nombre: 'Embarcadero de Zacarías (Río Dagua)', comunidad: 'Río Dagua', tipo: 'RIO', lat: 3.8137, lng: -77.0137, tasa: 0, calado: 0.8 },
  { id: 'ANC', nombre: 'Embarcadero de Taparal (Bajo Anchicayá)', comunidad: 'Río Anchicayá', tipo: 'RIO', lat: 3.772, lng: -77.098, tasa: 0, calado: 0.8 },
  { id: 'RAP', nombre: 'Embarcadero Río Raposo', comunidad: 'Río Raposo', tipo: 'RIO', lat: 3.705, lng: -77.215, tasa: 0, calado: 0.8 },
  { id: 'CAJ', nombre: 'Embarcadero Río Cajambre', comunidad: 'Río Cajambre', tipo: 'RIO', lat: 3.52, lng: -77.305, tasa: 0, calado: 0.8 },
  { id: 'YUR', nombre: 'Embarcadero Río Yurumanguí', comunidad: 'Río Yurumanguí', tipo: 'RIO', lat: 3.37, lng: -77.44, tasa: 0, calado: 0.8 },
  { id: 'NAY', nombre: 'Embarcadero Río Naya', comunidad: 'Río Naya', tipo: 'RIO', lat: 3.205, lng: -77.5, tasa: 0, calado: 0.8 },
  { id: 'SJU', nombre: 'Embarcadero Río San Juan', comunidad: 'Río San Juan', tipo: 'RIO', lat: 4.058, lng: -77.44, tasa: 0, calado: 1.0 },
];

/**
 * Puntos de paso sobre el agua (verificados contra la cartografía OpenStreetMap / OpenSeaMap):
 * B0–B4 siguen el canal de navegación de la bahía al sur de la franja de La Bocana, B5 es la salida
 * por la bocana; O1–O3 bordean la península por mar abierto hacia Bahía Málaga; S1–S6 recorren la
 * costa sur mar adentro y N1–N2 la costa norte hacia el delta del San Juan. Coordenadas aproximadas.
 */
const WP: Record<string, [number, number]> = {
  B0: [3.878, -77.094],
  B1: [3.865, -77.11],
  B2: [3.8548, -77.1357],
  B3: [3.8428, -77.1614],
  B4: [3.8223, -77.1803],
  B5: [3.8188, -77.2043],
  O1: [3.818, -77.26],
  O2: [3.83, -77.31],
  O3: [3.87, -77.335],
  MALAGA: [3.905, -77.335],
  PUNTA: [3.895, -77.375],
  N1: [3.93, -77.4],
  N2: [4.02, -77.455],
  S1: [3.76, -77.25],
  S2: [3.65, -77.32],
  S3: [3.55, -77.36],
  S4: [3.45, -77.41],
  S5: [3.35, -77.48],
  S6: [3.24, -77.53],
};

const BAHIA = ['B0', 'B1', 'B2', 'B3', 'B4', 'B5'];
const PENINSULA = [...BAHIA, 'O1', 'O2', 'O3'];
const SUR = [...BAHIA, 'S1', 'S2', 'S3'];

type RutaSeed = { destino: string; via: (string | [number, number])[]; zona: string; marAbierto: boolean; tarifa: number; calado: number };
const RUTAS: RutaSeed[] = [
  { destino: 'JUA', via: [...PENINSULA, 'MALAGA'], zona: 'MAR_ABIERTO', marAbierto: true, tarifa: 35000, calado: 1.2 },
  { destino: 'LAD', via: [...PENINSULA, 'PUNTA', [3.925, -77.392]], zona: 'MAR_ABIERTO', marAbierto: true, tarifa: 40000, calado: 1.2 },
  { destino: 'LBO', via: ['B0', 'B1', 'B2', 'B3'], zona: 'MAR_ABIERTO', marAbierto: true, tarifa: 40000, calado: 1.0 },
  { destino: 'PIA', via: ['B0', 'B1', 'B2'], zona: 'BAHIA_INTERNA', marAbierto: false, tarifa: 35000, calado: 1.0 },
  { destino: 'BAZ', via: ['B0', 'B1', 'B2', 'B3', 'B4'], zona: 'MAR_ABIERTO', marAbierto: true, tarifa: 55000, calado: 1.0 },
  { destino: 'MER', via: [...SUR, 'S4', 'S5', [3.26, -77.51]], zona: 'MAR_ABIERTO', marAbierto: true, tarifa: 55000, calado: 1.2 },
  { destino: 'DAG', via: [[3.874, -77.076], [3.862, -77.067], [3.848, -77.055], [3.835, -77.04], [3.823, -77.025]], zona: 'ESTERO_RIO', marAbierto: false, tarifa: 45000, calado: 0.8 },
  { destino: 'ANC', via: ['B0', [3.85, -77.106], [3.825, -77.112], [3.8, -77.108], [3.785, -77.104]], zona: 'ESTERO_RIO', marAbierto: false, tarifa: 50000, calado: 0.8 },
  { destino: 'RAP', via: [...BAHIA, 'S1'], zona: 'ESTERO_RIO', marAbierto: true, tarifa: 60000, calado: 0.8 },
  { destino: 'CAJ', via: [...SUR, [3.52, -77.335]], zona: 'ESTERO_RIO', marAbierto: true, tarifa: 80000, calado: 0.8 },
  { destino: 'YUR', via: [...SUR, 'S4', [3.37, -77.465]], zona: 'ESTERO_RIO', marAbierto: true, tarifa: 95000, calado: 0.8 },
  { destino: 'NAY', via: [...SUR, 'S4', 'S5', 'S6'], zona: 'ESTERO_RIO', marAbierto: true, tarifa: 100000, calado: 0.8 },
  { destino: 'SJU', via: [...PENINSULA, 'PUNTA', 'N1', 'N2'], zona: 'MAR_ABIERTO', marAbierto: true, tarifa: 110000, calado: 1.0 },
];
const RETORNOS = ['JUA', 'LAD', 'LBO', 'PIA'];

const EMPRESAS = [
  { nit: '900123456-1', razonSocial: 'Transporte Marítimo del Pacífico', color: '#0f766e', estado: 'APROBADA', hab: 'MT-VAL-2019-0451' },
  { nit: '900234567-2', razonSocial: 'Cooperativa de Lancheros de Buenaventura', color: '#d97706', estado: 'APROBADA', hab: 'MT-VAL-2017-0112' },
  { nit: '901345678-3', razonSocial: 'Marea Exprés S.A.S.', color: '#2563eb', estado: 'APROBADA', hab: 'MT-VAL-2022-0907' },
  { nit: '901456789-4', razonSocial: 'Naviera Los Esteros', color: '#7c3aed', estado: 'PENDIENTE', hab: 'MT-VAL-2026-1203' },
];

type LanchaSeed = { mat: string; nombre: string; empresa: number; tipo: string; cap: number; hp: number; motores: number; vel: number; eslora: number; chalecos: number; inspeccionDias: number };
const LANCHAS: LanchaSeed[] = [
  { mat: 'MC-01-0101', nombre: 'El Pacífico', empresa: 0, tipo: 'LANCHA', cap: 28, hp: 400, motores: 2, vel: 22, eslora: 11.5, chalecos: 30, inspeccionDias: 210 },
  { mat: 'MC-01-0102', nombre: 'La Perla del Pacífico', empresa: 0, tipo: 'LANCHA', cap: 24, hp: 400, motores: 2, vel: 21, eslora: 10.8, chalecos: 26, inspeccionDias: 150 },
  { mat: 'MC-01-0103', nombre: 'Ballena Jorobada', empresa: 0, tipo: 'MOTONAVE', cap: 32, hp: 500, motores: 2, vel: 18, eslora: 13.2, chalecos: 34, inspeccionDias: 300 },
  { mat: 'MC-01-0201', nombre: 'El Delfín', empresa: 1, tipo: 'LANCHA', cap: 20, hp: 200, motores: 1, vel: 18, eslora: 9.6, chalecos: 22, inspeccionDias: 90 },
  { mat: 'MC-01-0202', nombre: 'Bahía Málaga', empresa: 1, tipo: 'LANCHA', cap: 24, hp: 400, motores: 2, vel: 20, eslora: 10.5, chalecos: 24, inspeccionDias: 120 },
  { mat: 'MC-01-0203', nombre: 'Río Bravo', empresa: 1, tipo: 'PANGA', cap: 16, hp: 115, motores: 1, vel: 15, eslora: 8.2, chalecos: 16, inspeccionDias: 60 },
  { mat: 'MC-01-0301', nombre: 'Marea Exprés I', empresa: 2, tipo: 'LANCHA', cap: 26, hp: 450, motores: 2, vel: 24, eslora: 11.8, chalecos: 28, inspeccionDias: 240 },
  { mat: 'MC-01-0302', nombre: 'Marea Exprés II', empresa: 2, tipo: 'LANCHA', cap: 26, hp: 450, motores: 2, vel: 24, eslora: 11.8, chalecos: 26, inspeccionDias: 5 },
  { mat: 'MC-01-0401', nombre: 'Estero Azul', empresa: 3, tipo: 'PANGA', cap: 18, hp: 150, motores: 1, vel: 16, eslora: 8.6, chalecos: 18, inspeccionDias: 180 },
];

const CAPITANES = [
  { correo: 'capitan@rutasegura.co', nombre: 'Jhon Jairo Riascos Angulo', tel: '3101000001', empresa: 0, lic: 'DIMAR-PAT-0451', exp: 14 },
  { correo: 'capitan.perla@rutasegura.co', nombre: 'Wilmer Caicedo Valencia', tel: '3101000002', empresa: 0, lic: 'DIMAR-PAT-0452', exp: 9 },
  { correo: 'capitan.ballena@rutasegura.co', nombre: 'Esteban Mosquera Hurtado', tel: '3101000003', empresa: 0, lic: 'DIMAR-PAT-0453', exp: 21 },
  { correo: 'capitan.delfin@rutasegura.co', nombre: 'Luis Alberto Obregón', tel: '3101000004', empresa: 1, lic: 'DIMAR-PAT-0611', exp: 17 },
  { correo: 'capitan.malaga@rutasegura.co', nombre: 'Henry Castillo Cuero', tel: '3101000005', empresa: 1, lic: 'DIMAR-PAT-0612', exp: 11 },
  { correo: 'capitan.riobravo@rutasegura.co', nombre: 'Ananías Grueso Rentería', tel: '3101000006', empresa: 1, lic: 'DIMAR-PAT-0613', exp: 25 },
  { correo: 'capitan.marea1@rutasegura.co', nombre: 'Carlos Andrés Paz Landázuri', tel: '3101000007', empresa: 2, lic: 'DIMAR-PAT-0901', exp: 6 },
  { correo: 'capitan.marea2@rutasegura.co', nombre: 'Yesid Banguera Sinisterra', tel: '3101000008', empresa: 2, lic: 'DIMAR-PAT-0902', exp: 8 },
];

// [ruta, matrícula, correo capitán, hora local, días de la semana (0=domingo) opcional]
type Horario = [string, string, string, string, number[]?];
const HORARIOS: Horario[] = [
  ['BUN-JUA', 'MC-01-0101', 'capitan@rutasegura.co', '08:00'],
  ['BUN-JUA', 'MC-01-0101', 'capitan@rutasegura.co', '10:30'],
  ['BUN-JUA', 'MC-01-0101', 'capitan@rutasegura.co', '14:00'],
  ['BUN-JUA', 'MC-01-0201', 'capitan.delfin@rutasegura.co', '09:00'],
  ['BUN-JUA', 'MC-01-0301', 'capitan.marea1@rutasegura.co', '12:00'],
  ['BUN-LAD', 'MC-01-0102', 'capitan.perla@rutasegura.co', '07:30'],
  ['BUN-LAD', 'MC-01-0102', 'capitan.perla@rutasegura.co', '13:00'],
  ['BUN-LAD', 'MC-01-0202', 'capitan.malaga@rutasegura.co', '11:00'],
  ['BUN-LBO', 'MC-01-0202', 'capitan.malaga@rutasegura.co', '08:30'],
  ['BUN-LBO', 'MC-01-0202', 'capitan.malaga@rutasegura.co', '16:00'],
  ['BUN-PIA', 'MC-01-0201', 'capitan.delfin@rutasegura.co', '06:30'],
  ['BUN-PIA', 'MC-01-0201', 'capitan.delfin@rutasegura.co', '15:30'],
  ['BUN-BAZ', 'MC-01-0301', 'capitan.marea1@rutasegura.co', '07:00'],
  ['BUN-MER', 'MC-01-0103', 'capitan.ballena@rutasegura.co', '06:00', [1, 3, 5]],
  ['BUN-CAJ', 'MC-01-0103', 'capitan.ballena@rutasegura.co', '06:00', [2, 4, 6]],
  ['BUN-SJU', 'MC-01-0103', 'capitan.ballena@rutasegura.co', '06:00', [0]],
  ['BUN-YUR', 'MC-01-0302', 'capitan.marea2@rutasegura.co', '06:30', [1, 4]],
  ['BUN-NAY', 'MC-01-0302', 'capitan.marea2@rutasegura.co', '06:30', [2, 5]],
  ['BUN-RAP', 'MC-01-0302', 'capitan.marea2@rutasegura.co', '09:30', [0, 3, 6]],
  ['BUN-DAG', 'MC-01-0203', 'capitan.riobravo@rutasegura.co', '10:00'],
  ['BUN-ANC', 'MC-01-0203', 'capitan.riobravo@rutasegura.co', '14:30'],
  ['JUA-BUN', 'MC-01-0301', 'capitan.marea1@rutasegura.co', '16:00'],
  ['LAD-BUN', 'MC-01-0102', 'capitan.perla@rutasegura.co', '16:30'],
  ['LBO-BUN', 'MC-01-0202', 'capitan.malaga@rutasegura.co', '17:30'],
  ['PIA-BUN', 'MC-01-0201', 'capitan.delfin@rutasegura.co', '17:00'],
];

const NOMBRES = ['María', 'José', 'Luz Dary', 'Jhon', 'Yuli', 'Carlos', 'Ana Milena', 'Wilson', 'Paola', 'Andrés', 'Deisy', 'Fredy', 'Leidy', 'Óscar', 'Sandra', 'Julián', 'Marisol', 'Edwin', 'Karen', 'Arley'];
const APELLIDOS = ['Angulo', 'Valencia', 'Caicedo', 'Riascos', 'Mosquera', 'Hurtado', 'Rentería', 'Obregón', 'Cuero', 'Sinisterra', 'Landázuri', 'Banguera', 'Grueso', 'Montaño', 'Torres', 'García', 'Rodríguez', 'López'];
const COMENTARIOS = ['Muy puntuales y el capitán explicó las normas de seguridad.', 'Buen viaje, aunque el mar estaba picado en la bocana.', 'Excelente servicio, chalecos en buen estado.', 'Salimos 15 minutos tarde pero el viaje fue tranquilo.', 'Me gustó poder seguir la lancha en el mapa.', 'Lancha cómoda, volvería a viajar.'];

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function etiquetaAsiento(i: number): string {
  return `${String.fromCharCode(65 + Math.floor(i / 4))}${(i % 4) + 1}`;
}

function fechaLocal(base: Date, deltaDias: number): string {
  const d = new Date(base.getTime() + deltaDias * 86_400_000 - 5 * 3_600_000);
  return d.toISOString().slice(0, 10);
}

function codigoReserva(rand: () => number): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = 'RS-';
  for (let i = 0; i < 6; i++) s += abc[Math.floor(rand() * abc.length)];
  return s;
}

async function insertarPorLotes<T extends object>(ds: DataSource, entidad: new () => T, filas: Partial<T>[], lote = 300) {
  for (let i = 0; i < filas.length; i += lote) {
    await ds.getRepository(entidad).insert(filas.slice(i, i + lote) as never);
  }
}

export async function sembrarDatos(ds: DataSource, opts: { soloSiVacia: boolean }): Promise<boolean> {
  if (opts.soloSiVacia) {
    const [{ n }] = await ds.query('SELECT COUNT(*)::int AS n FROM muelles');
    if (n > 0) return false;
  } else {
    await ds.query(
      'TRUNCATE auditoria, calificaciones, notificaciones, alertas, ordenes_puerto, reportes_clima, incidentes_historicos, incidentes_sos, telemetria_log, transacciones, tiquetes, reservas, promociones, viajes, embarcaciones, rutas, muelles, usuarios, empresas CASCADE',
    );
  }

  const rand = mulberry32(20260915);
  const pick = <T>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
  const qr = QrSigner.desdeConfig(CONFIG.qrSecret, CONFIG.qrKeyId, CONFIG.qrPreviousSecrets);
  const hash = await bcrypt.hash(PASSWORD_DEMO, 10);
  const ahora = new Date();

  // --- Muelles ---
  for (const m of MUELLES) {
    await ds.query(
      `INSERT INTO muelles (id_muelle, nombre, comunidad, tipo, ubicacion, es_flotante, calado_minimo_mts, tasa_uso_cop) VALUES ($1,$2,$3,$4, ST_SetSRID(ST_MakePoint($5,$6),4326), $7, $8, $9)`,
      [m.id, m.nombre, m.comunidad, m.tipo, m.lng, m.lat, m.tipo !== 'PUERTO', m.calado, m.tasa],
    );
  }
  const muelle = (id: string) => MUELLES.find((m) => m.id === id)!;

  // --- Rutas (ida y retornos) ---
  const rutasInfo = new Map<string, { tarifa: number; minutos: number; puntos: Coordenada[] }>();
  const crearRuta = async (codigo: string, origen: MuelleSeed, destino: MuelleSeed, puntos: Coordenada[], r: RutaSeed) => {
    const distancia = longitudPolilinea(puntos);
    const minutos = Math.round((distancia / 18) * 60 + 5);
    await ds.query(
      `INSERT INTO rutas (codigo_ruta, nombre, origen_id, destino_id, distancia_millas, tiempo_promedio_min, trazado_canal, zona, mar_abierto, calado_requerido_mts)
       VALUES ($1,$2,$3,$4,$5,$6, ST_SetSRID(ST_GeomFromGeoJSON($7),4326), $8, $9, $10)`,
      [codigo, `${origen.comunidad} → ${destino.comunidad}`, origen.id, destino.id, distancia.toFixed(2), minutos, JSON.stringify(coordsALineString(puntos)), r.zona, r.marAbierto, r.calado],
    );
    rutasInfo.set(codigo, { tarifa: r.tarifa, minutos, puntos });
  };
  const bun = muelle('BUN-TUR');
  for (const r of RUTAS) {
    const dest = muelle(r.destino);
    const puntos: Coordenada[] = [
      { lat: bun.lat, lng: bun.lng },
      ...r.via.map((v) => (typeof v === 'string' ? { lat: WP[v][0], lng: WP[v][1] } : { lat: v[0], lng: v[1] })),
      { lat: dest.lat, lng: dest.lng },
    ];
    await crearRuta(`BUN-${r.destino}`, bun, dest, puntos, r);
    if (RETORNOS.includes(r.destino)) await crearRuta(`${r.destino}-BUN`, dest, bun, [...puntos].reverse(), r);
  }

  // --- Empresas ---
  const empresas: Empresa[] = [];
  for (const e of EMPRESAS) {
    empresas.push(
      await ds.getRepository(Empresa).save({ nit: e.nit, razonSocial: e.razonSocial, color: e.color, estado: e.estado, habilitacionMintransporte: e.hab, telefono: '6022400000', correo: `contacto@${e.razonSocial.split(' ')[0].toLowerCase()}.co` }),
    );
  }

  // --- Usuarios de demostración ---
  const usuarios = ds.getRepository(Usuario);
  const base = { passwordHash: hash, activo: true, tipoUsuario: 'TURISTA', estadoVerificacion: 'SIN_DOCUMENTO', intentosRecuperacion: 0 };
  await usuarios.save({ ...base, nombreCompleto: 'Administrador Ruta Segura', correo: 'admin@rutasegura.co', telefono: '3000000001', rol: 'ADMIN' });
  await usuarios.save({ ...base, nombreCompleto: 'Oficial de Guardia — Capitanía de Puerto de Buenaventura', correo: 'dimar@rutasegura.co', telefono: '3000000002', rol: 'AUTORIDAD' });
  await usuarios.save({ ...base, nombreCompleto: 'Despachador Transporte Marítimo del Pacífico', correo: 'operador@rutasegura.co', telefono: '3000000003', rol: 'OPERADOR', empresaId: empresas[0].idEmpresa });
  await usuarios.save({ ...base, nombreCompleto: 'Despachador Coolancheros', correo: 'operador.coolancheros@rutasegura.co', telefono: '3000000004', rol: 'OPERADOR', empresaId: empresas[1].idEmpresa });
  await usuarios.save({ ...base, nombreCompleto: 'Despachador Marea Exprés', correo: 'operador.marea@rutasegura.co', telefono: '3000000005', rol: 'OPERADOR', empresaId: empresas[2].idEmpresa });
  await usuarios.save({ ...base, nombreCompleto: 'Representante Naviera Los Esteros', correo: 'operador.esteros@rutasegura.co', telefono: '3000000006', rol: 'OPERADOR', empresaId: empresas[3].idEmpresa });
  const pasajeroDemo = await usuarios.save({
    ...base,
    nombreCompleto: 'Valentina Rentería Mosquera',
    correo: 'pasajero@rutasegura.co',
    telefono: '3150000000',
    rol: 'PASAJERO',
    tipoDocumento: 'CC',
    numDocumento: '1111222333',
    comunidadResidencia: 'Buenaventura',
    tipoUsuario: 'COMUNITARIO',
    estadoVerificacion: 'VERIFICADO',
  });
  const capitanes = new Map<string, Usuario>();
  for (const c of CAPITANES) {
    const vigencia = new Date(ahora.getTime() + 400 * 86_400_000).toISOString().slice(0, 10);
    capitanes.set(
      c.correo,
      await usuarios.save({ ...base, nombreCompleto: c.nombre, correo: c.correo, telefono: c.tel, rol: 'CAPITAN', empresaId: empresas[c.empresa].idEmpresa, licenciaDimar: c.lic, aniosExperiencia: c.exp, vigenciaCertificado: vigencia }),
    );
  }
  const pasajeros: Usuario[] = [pasajeroDemo];
  for (let i = 0; i < 30; i++) {
    const nombre = `${pick(NOMBRES)} ${pick(APELLIDOS)} ${pick(APELLIDOS)}`;
    const comunitario = rand() < 0.45;
    pasajeros.push(
      await usuarios.save({
        ...base,
        nombreCompleto: nombre,
        correo: `pasajero${i + 1}@correo.co`,
        telefono: `31${String(20000000 + i * 7919).padStart(8, '0')}`,
        rol: 'PASAJERO',
        tipoDocumento: 'CC',
        numDocumento: String(1000000000 + Math.floor(rand() * 99999999)),
        tipoUsuario: comunitario ? 'COMUNITARIO' : 'TURISTA',
        comunidadResidencia: comunitario ? pick(['Juanchaco', 'Ladrilleros', 'La Bocana', 'Pianguita', 'Río Raposo', 'Río Cajambre']) : null,
        estadoVerificacion: rand() < 0.7 ? 'VERIFICADO' : rand() < 0.5 ? 'PENDIENTE' : 'SIN_DOCUMENTO',
        documentoArchivo: null,
      }),
    );
  }

  // --- Embarcaciones ---
  const lanchas = new Map<string, LanchaSeed>();
  for (const l of LANCHAS) {
    lanchas.set(l.mat, l);
    await ds.getRepository(Embarcacion).insert({
      matriculaDimar: l.mat,
      nombreLancha: l.nombre,
      operadorId: empresas[l.empresa].idEmpresa,
      tipo: l.tipo,
      capacidadPasajeros: l.cap,
      potenciaMotoresHp: l.hp,
      numeroMotores: l.motores,
      velocidadCruceroNudos: l.vel,
      esloraMetros: l.eslora,
      chalecosCertificados: l.chalecos,
      fechaVenceInspeccion: new Date(ahora.getTime() + l.inspeccionDias * 86_400_000).toISOString().slice(0, 10),
      polizaVigenteHasta: new Date(ahora.getTime() + (l.inspeccionDias + 30) * 86_400_000).toISOString().slice(0, 10),
      estado: 'OPERATIVA',
    });
  }

  // --- Viajes, reservas y tiquetes ---
  const viajes: Partial<Viaje>[] = [];
  const reservas: Partial<Reserva>[] = [];
  const tiquetes: Partial<Tiquete>[] = [];
  const transacciones: Partial<Transaccion>[] = [];
  const calificaciones: Partial<Calificacion>[] = [];
  const codigos = new Set<string>();
  let viajeDemoFuturo: { id: string; mat: string; capacidad: number; ocupados: Set<number> } | null = null;
  let viajeDemoPasado: { id: string; mat: string; capacidad: number; ocupados: Set<number> } | null = null;

  for (let d = -7; d <= 13; d++) {
    const fecha = fechaLocal(ahora, d);
    const diaSemana = new Date(`${fecha}T12:00:00${TZ}`).getUTCDay();
    for (const [codigoRuta, mat, correoCap, hora, dias] of HORARIOS) {
      if (dias && !dias.includes(diaSemana)) continue;
      const info = rutasInfo.get(codigoRuta)!;
      const lancha = lanchas.get(mat)!;
      const salida = new Date(`${fecha}T${hora}:00${TZ}`);
      const llegada = new Date(salida.getTime() + info.minutos * 60_000);
      const idViaje = randomUUID();
      let estado = 'PROGRAMADO';
      if (llegada < ahora) estado = 'FINALIZADO';
      else if (salida <= ahora) estado = 'EN_NAVEGACION';

      // ocupación: pasados 45-95 %, futuros decrecen con la distancia en días
      const factor = estado === 'PROGRAMADO' ? Math.max(0, 0.45 - d * 0.035) * rand() : 0.45 + rand() * 0.5;
      const objetivo = Math.min(lancha.cap - 2, Math.floor(lancha.cap * factor));
      const asientos = Array.from({ length: lancha.cap }, (_, i) => i).sort(() => rand() - 0.5);
      const ocupados = new Set<number>();
      let vendidos = 0;
      let abordados = 0;
      while (vendidos < objetivo) {
        const cant = Math.min(objetivo - vendidos, 1 + Math.floor(rand() * 3));
        const pasajero = pick(pasajeros.slice(1));
        const idReserva = randomUUID();
        let codigo = codigoReserva(rand);
        while (codigos.has(codigo)) codigo = codigoReserva(rand);
        codigos.add(codigo);
        let subtotal = 0;
        for (let k = 0; k < cant; k++) {
          const idx = asientos[vendidos + k];
          ocupados.add(idx);
          const comunitario = pasajero.tipoUsuario === 'COMUNITARIO' && k === 0;
          const valor = comunitario ? Math.round((info.tarifa * 0.7) / 1000) * 1000 : info.tarifa;
          subtotal += valor;
          const idTiquete = randomUUID();
          const abordo = estado !== 'PROGRAMADO';
          if (abordo) abordados++;
          tiquetes.push({
            idTiquete,
            reservaId: idReserva,
            viajeId: idViaje,
            asiento: etiquetaAsiento(idx),
            nombrePasajero: k === 0 ? pasajero.nombreCompleto : `${pick(NOMBRES)} ${pick(APELLIDOS)}`,
            documento: k === 0 ? pasajero.numDocumento! : String(1000000000 + Math.floor(rand() * 99999999)),
            edad: k === 0 ? 20 + Math.floor(rand() * 45) : 5 + Math.floor(rand() * 60),
            telefonoEmergencia: pasajero.telefono,
            tipoTarifa: comunitario ? 'COMUNITARIO' : 'TURISTA',
            valor,
            estado: abordo ? 'ABORDADO' : 'PAGADO',
            qrToken: qr.firmar({ tid: idTiquete, vid: idViaje, mat, asi: etiquetaAsiento(idx), iat: Math.floor(salida.getTime() / 1000) - 86_400 }),
            abordadoAt: abordo ? new Date(salida.getTime() - 10 * 60_000) : null,
          });
        }
        const tasa = muelle(codigoRuta.split('-')[0] === 'BUN' ? 'BUN-TUR' : codigoRuta.split('-')[0]).tasa * cant;
        const total = subtotal + tasa;
        const metodo = pick(['NEQUI', 'DAVIPLATA', 'PSE', 'TARJETA', 'EFECTIVO_TAQUILLA', 'NEQUI']);
        const creada = new Date(salida.getTime() - (1 + Math.floor(rand() * 72)) * 3_600_000);
        reservas.push({
          idReserva,
          codigo,
          usuarioId: metodo === 'EFECTIVO_TAQUILLA' ? null : pasajero.idUsuario,
          viajeId: idViaje,
          cantPasajeros: cant,
          subtotal,
          tasaMuelle: tasa,
          descuento: 0,
          totalPagar: total,
          comisionPlataforma: Math.round((subtotal * CONFIG.comisionPct) / 100),
          estadoPago: 'APROBADO',
          metodoPago: metodo,
          referenciaPago: `${metodo.slice(0, 3)}-${codigo.slice(3)}`,
          canal: metodo === 'EFECTIVO_TAQUILLA' ? 'TAQUILLA' : 'APP',
          correoContacto: pasajero.correo,
          telefonoContacto: pasajero.telefono,
          pagadoAt: creada,
          montoReembolsado: 0,
          createdAt: creada,
        });
        transacciones.push({ reservaId: idReserva, tipo: 'PAGO', metodo, monto: total, estado: 'APROBADO', referenciaExterna: `${metodo.slice(0, 3)}-${codigo.slice(3)}`, detalle: 'Pago de demostración' });
        if (estado === 'FINALIZADO' && metodo !== 'EFECTIVO_TAQUILLA' && rand() < 0.35 && !calificaciones.some((c) => c.usuarioId === pasajero.idUsuario && c.viajeId === idViaje)) {
          calificaciones.push({ usuarioId: pasajero.idUsuario, viajeId: idViaje, puntuacion: rand() < 0.75 ? 4 + Math.round(rand()) : 3, comentario: pick(COMENTARIOS) });
        }
        vendidos += cant;
      }
      const viaje: Partial<Viaje> = {
        idViaje,
        codigoRuta,
        matriculaLancha: mat,
        capitanId: capitanes.get(correoCap)!.idUsuario,
        fechaHoraSalida: salida,
        fechaHoraArriboEstimada: llegada,
        tarifaCop: info.tarifa,
        tarifaComunitariaCop: Math.round((info.tarifa * 0.7) / 1000) * 1000,
        capacidad: lancha.cap,
        cuposDisponibles: lancha.cap - vendidos,
        abordados,
        estado,
        retrasoMin: 0,
        motivoEstado: estado === 'EN_NAVEGACION' ? 'SIMULACION' : null,
        scoreSeguridad: 100,
        manifiestoGeneradoAt: estado !== 'PROGRAMADO' ? new Date(salida.getTime() - 5 * 60_000) : null,
        chalecosVerificados: estado !== 'PROGRAMADO' ? abordados : null,
        zarpeAutorizadoAt: estado !== 'PROGRAMADO' ? salida : null,
        horaZarpeReal: estado !== 'PROGRAMADO' ? salida : null,
        horaArriboReal: estado === 'FINALIZADO' ? llegada : null,
      };
      viajes.push(viaje);
      if (codigoRuta === 'BUN-JUA' && mat === 'MC-01-0101') {
        if (d === -2 && hora === '08:00') viajeDemoPasado = { id: idViaje, mat, capacidad: lancha.cap, ocupados };
        if (!viajeDemoFuturo && estado === 'PROGRAMADO' && salida.getTime() - ahora.getTime() > 60 * 60_000) viajeDemoFuturo = { id: idViaje, mat, capacidad: lancha.cap, ocupados };
      }
    }
  }

  // Reservas del pasajero de demostración: una pasada (calificable) y una próxima (QR para escanear)
  const reservaDemo = (v: { id: string; mat: string; capacidad: number; ocupados: Set<number> }, pasado: boolean) => {
    const viaje = viajes.find((x) => x.idViaje === v.id)!;
    const libres = Array.from({ length: v.capacidad }, (_, i) => i).filter((i) => !v.ocupados.has(i)).slice(0, 2);
    const idReserva = randomUUID();
    const codigo = pasado ? 'RS-DEMO01' : 'RS-DEMO02';
    const acompanante = { nombre: 'Samuel Rentería Mosquera', documento: '1111222444', edad: 12 };
    let subtotal = 0;
    libres.forEach((idx, k) => {
      v.ocupados.add(idx);
      const valor = k === 0 ? viaje.tarifaComunitariaCop! : viaje.tarifaCop!;
      subtotal += valor;
      const idTiquete = randomUUID();
      tiquetes.push({
        idTiquete,
        reservaId: idReserva,
        viajeId: v.id,
        asiento: etiquetaAsiento(idx),
        nombrePasajero: k === 0 ? pasajeroDemo.nombreCompleto : acompanante.nombre,
        documento: k === 0 ? pasajeroDemo.numDocumento! : acompanante.documento,
        edad: k === 0 ? 27 : acompanante.edad,
        telefonoEmergencia: '3150000001',
        tipoTarifa: k === 0 ? 'COMUNITARIO' : 'TURISTA',
        valor,
        estado: pasado ? 'ABORDADO' : 'PAGADO',
        qrToken: qr.firmar({ tid: idTiquete, vid: v.id, mat: v.mat, asi: etiquetaAsiento(idx) }),
        abordadoAt: pasado ? new Date(viaje.fechaHoraSalida!.getTime() - 8 * 60_000) : null,
      });
    });
    viaje.cuposDisponibles! -= libres.length;
    if (pasado) viaje.abordados! += libres.length;
    const total = subtotal + 2000 * libres.length;
    reservas.push({
      idReserva,
      codigo,
      usuarioId: pasajeroDemo.idUsuario,
      viajeId: v.id,
      cantPasajeros: libres.length,
      subtotal,
      tasaMuelle: 2000 * libres.length,
      descuento: 0,
      totalPagar: total,
      comisionPlataforma: Math.round((subtotal * CONFIG.comisionPct) / 100),
      estadoPago: 'APROBADO',
      metodoPago: 'NEQUI',
      referenciaPago: `NEQ-${codigo.slice(3)}`,
      canal: 'APP',
      correoContacto: pasajeroDemo.correo,
      telefonoContacto: pasajeroDemo.telefono,
      pagadoAt: new Date(viaje.fechaHoraSalida!.getTime() - 26 * 3_600_000),
      montoReembolsado: 0,
      createdAt: new Date(viaje.fechaHoraSalida!.getTime() - 26 * 3_600_000),
    });
    transacciones.push({ reservaId: idReserva, tipo: 'PAGO', metodo: 'NEQUI', monto: total, estado: 'APROBADO', referenciaExterna: `NEQ-${codigo.slice(3)}`, detalle: 'Pago de demostración' });
  };
  if (viajeDemoPasado) reservaDemo(viajeDemoPasado, true);
  if (viajeDemoFuturo) reservaDemo(viajeDemoFuturo, false);

  await insertarPorLotes(ds, Viaje, viajes);
  await insertarPorLotes(ds, Reserva, reservas);
  await insertarPorLotes(ds, Tiquete, tiquetes);
  await insertarPorLotes(ds, Transaccion, transacciones);
  await insertarPorLotes(ds, Calificacion, calificaciones);

  // --- Promociones (RF18) ---
  await ds.query(
    `INSERT INTO promociones (codigo, descripcion, porcentaje, monto_fijo_cop, valido_hasta, usos_maximos) VALUES
     ('BALLENAS2026', 'Temporada de avistamiento de ballenas jorobadas: 15% de descuento', 15, NULL, NOW() + INTERVAL '365 days', 500),
     ('BIENVENIDA', 'Primer viaje con Ruta Segura: 10% de descuento', 10, NULL, NOW() + INTERVAL '365 days', NULL),
     ('COMUNIDAD5000', 'Descuento fijo para consejos comunitarios', NULL, 5000, NOW() + INTERVAL '180 days', 1000)`,
  );

  // --- Siniestralidad histórica (F_hist) en el mismo mes de años anteriores ---
  const mes = String(ahora.getUTCMonth() + 1).padStart(2, '0');
  const anio = ahora.getUTCFullYear();
  const historicos: [string, number, string, string][] = [
    ['BUN-JUA', anio - 1, 'VOLCAMIENTO', 'Zozobra parcial por mar de leva en la bocana de Bahía Málaga'],
    ['BUN-LBO', anio - 2, 'AVERIA_MOTOR', 'Lancha a la deriva por falla de motor fuera de borda'],
    ['BUN-SJU', anio - 1, 'VARADURA', 'Encallamiento en bajamar en las bocas del San Juan'],
    ['BUN-SJU', anio - 2, 'VOLCAMIENTO', 'Vuelco por oleaje en mar abierto'],
    ['BUN-SJU', anio - 3, 'ASALTO', 'Asalto armado en estero aislado'],
    ['BUN-CAJ', anio - 1, 'VARADURA', 'Varadura en bajo arenoso durante vaciante'],
  ];
  for (const [ruta, a, tipo, desc] of historicos) {
    await ds.query(`INSERT INTO incidentes_historicos (codigo_ruta, fecha, tipo, descripcion) VALUES ($1, $2, $3, $4)`, [ruta, `${a}-${mes}-12`, tipo, desc]);
  }

  // --- Reporte meteorológico base (CIOH sintético) ---
  await ds.query(
    `INSERT INTO reportes_clima (fuente, viento_nudos, rafagas_nudos, altura_ola_mts, lluvia_mm, descripcion) VALUES ('SIMULADO', 8, 12, 1.1, 0.5, 'Condiciones típicas de la bahía: viento suave del suroeste')`,
  );
  return true;
}
