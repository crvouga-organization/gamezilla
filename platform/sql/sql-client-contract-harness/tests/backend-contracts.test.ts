import { describe } from 'bun:test';
import { runPortableContractTests } from './portable-contract';
import { factoriesForDialect, loadAvailableFactories } from './registry';
import { runSqliteContractTests } from './sqlite-contract';

const backends = await loadAvailableFactories();

for (const backend of backends) {
  describe(`portable SQL on ${backend.name}`, () => {
    runPortableContractTests(
      async () => (await backend.open()).client,
      backend
    );
  });
}

for (const backend of factoriesForDialect(backends, 'sqlite')) {
  describe(`SQLite on ${backend.name}`, () => {
    runSqliteContractTests(async () => (await backend.open()).client);
  });
}
