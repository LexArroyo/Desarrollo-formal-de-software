/**
 * npm run seed — reinicia la base de datos con los datos de demostración.
 * ADVERTENCIA: borra todos los registros existentes.
 */
import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';
import { crearDataSource } from './data-source';
import { sembrarDatos, PASSWORD_DEMO } from './seed-data';

async function main() {
  const ds = await crearDataSource().initialize();
  await ds.query(readFileSync(join(__dirname, 'schema.sql'), 'utf8'));
  await sembrarDatos(ds, { soloSiVacia: false });
  const [{ viajes }] = await ds.query('SELECT COUNT(*)::int AS viajes FROM viajes');
  const [{ tiquetes }] = await ds.query('SELECT COUNT(*)::int AS tiquetes FROM tiquetes');
  console.log(`Datos de demostración cargados: ${viajes} viajes, ${tiquetes} tiquetes.`);
  console.log(`Cuentas: admin@, dimar@, operador@, capitan@, pasajero@rutasegura.co — contraseña: ${PASSWORD_DEMO}`);
  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
