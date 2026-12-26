import type { Sql } from '@platform/sql-shared/sql';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { flush } from 'solid-js';
import { pendingSyncEngine } from './synced-clock-fixture';

export function readingFrom(db: SyncEngine['db']) {
  const watches: Sql<unknown>[] = [];
  const reads = new Set<() => Promise<void>>();
  const watch = <T extends Record<string, unknown>>(query: Sql<T>) => {
    watches.push(query);
    let rows: readonly T[] | null = null;
    return {
      getSnapshot: () => rows ?? [],
      getHydrated: () => rows !== null,
      subscribe: (changed: () => void) => {
        const refresh = async () => {
          rows = await db.query(query);
          changed();
        };
        reads.add(refresh);
        return () => reads.delete(refresh);
      },
    };
  };
  const engine: SyncEngine = { ...pendingSyncEngine(), watch };
  const settled = async () => {
    await Promise.all(Array.from(reads, (read) => read()));
    flush();
  };
  async function staggered(visit: () => void) {
    for (const read of [...reads]) {
      await read();
      flush();
      visit();
    }
  }
  return { engine, settled, staggered, watches };
}
