/** Pruebas de integración (casos de prueba CP-xx). Requieren PostgreSQL+PostGIS (docker compose up -d db redis). */
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: 'test',
  testRegex: '.*\\.e2e-spec\\.ts$',
  transform: { '^.+\\.ts$': 'ts-jest' },
  setupFiles: ['<rootDir>/setup-env.ts'],
  testEnvironment: 'node',
  testTimeout: 60000,
};
