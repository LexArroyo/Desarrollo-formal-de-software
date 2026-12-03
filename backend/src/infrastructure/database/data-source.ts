import { DataSource, DataSourceOptions } from 'typeorm';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { CONFIG } from '../../config';
import { ENTIDADES } from './entities';

export const opcionesBaseDatos: DataSourceOptions = {
  type: 'postgres',
  url: CONFIG.databaseUrl,
  entities: ENTIDADES,
  synchronize: false,
  namingStrategy: new SnakeNamingStrategy(),
  extra: { max: 20 },
};

export const crearDataSource = () => new DataSource(opcionesBaseDatos);
