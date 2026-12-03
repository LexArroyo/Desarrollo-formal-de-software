import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

/**
 * Persistencia local Offline-First (IndexedDB; en la app nativa equivale a la tabla SQLite
 * offline_telemetry_queue del CU-05). Almacena:
 *  - telemetria: muestras GPS pendientes de envío (Store-and-Forward)
 *  - validaciones: escaneos QR hechos sin conexión, pendientes de sincronizar
 *  - paquetes: claves derivadas + manifiesto para validar QR sin red
 *  - tiquetes: copia local de los tiquetes del pasajero para mostrarlos sin conexión
 */
export interface MuestraLocal {
  muestraId: string;
  idViaje: string;
  lat: number;
  lng: number;
  velocidadNudos: number;
  rumboGrados?: number;
  precisionMts?: number;
  nivelBateria?: number;
  timestamp: string;
  estado: 'PENDIENTE';
}

interface Esquema extends DBSchema {
  telemetria: { key: string; value: MuestraLocal; indexes: { porViaje: string } };
  validaciones: { key: string; value: { clave: string; idViaje: string; token: string; escaneadoAt: string } ; indexes: { porViaje: string } };
  paquetes: { key: string; value: any };
  tiquetes: { key: string; value: any };
}

let db: Promise<IDBPDatabase<Esquema>> | null = null;
function base() {
  db ??= openDB<Esquema>('ruta-segura', 1, {
    upgrade(d) {
      d.createObjectStore('telemetria', { keyPath: 'muestraId' }).createIndex('porViaje', 'idViaje');
      d.createObjectStore('validaciones', { keyPath: 'clave' }).createIndex('porViaje', 'idViaje');
      d.createObjectStore('paquetes');
      d.createObjectStore('tiquetes');
    },
  });
  return db;
}

export const colaTelemetria = {
  agregar: async (m: MuestraLocal) => (await base()).put('telemetria', m),
  pendientes: async (idViaje: string) => (await base()).getAllFromIndex('telemetria', 'porViaje', idViaje),
  contar: async (idViaje: string) => (await base()).countFromIndex('telemetria', 'porViaje', idViaje),
  purgar: async (ids: string[]) => {
    const tx = (await base()).transaction('telemetria', 'readwrite');
    await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
  },
};

export const colaValidaciones = {
  agregar: async (idViaje: string, token: string) => (await base()).put('validaciones', { clave: `${idViaje}:${token.slice(-24)}`, idViaje, token, escaneadoAt: new Date().toISOString() }),
  pendientes: async (idViaje: string) => (await base()).getAllFromIndex('validaciones', 'porViaje', idViaje),
  purgar: async (claves: string[]) => {
    const tx = (await base()).transaction('validaciones', 'readwrite');
    await Promise.all([...claves.map((c) => tx.store.delete(c)), tx.done]);
  },
};

export const paquetesOffline = {
  guardar: async (idViaje: string, p: any) => (await base()).put('paquetes', p, idViaje),
  obtener: async (idViaje: string) => (await base()).get('paquetes', idViaje),
};

export const tiquetesLocales = {
  guardar: async (lista: any[]) => {
    const tx = (await base()).transaction('tiquetes', 'readwrite');
    await tx.store.clear();
    await Promise.all([...lista.map((r) => tx.store.put(r, r.idReserva)), tx.done]);
  },
  todos: async () => (await base()).getAll('tiquetes'),
};
