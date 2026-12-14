import type { LogicalSchema } from './schema';
import type { BackendFactory, MatrixBackend } from './types';

export async function forEachBackendSample(
  factories: readonly BackendFactory[],
  schema: LogicalSchema,
  fn: (backend: MatrixBackend) => Promise<void>
): Promise<void> {
  for (const factory of factories) {
    const backend = await factory.open();
    try {
      await fn(backend);
    } finally {
      await closeSample(
        backend,
        schema.tables.map((table) => table.name)
      );
    }
  }
}

export async function closeSample(
  backend: MatrixBackend,
  tables: readonly string[]
): Promise<void> {
  try {
    await backend.cleanup(tables);
  } finally {
    await backend.close();
  }
}
