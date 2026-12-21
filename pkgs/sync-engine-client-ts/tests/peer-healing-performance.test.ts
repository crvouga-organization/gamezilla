import { expect, test } from 'bun:test';
import { healOptimisticPeerOrphans } from '@pkgs/sync-engine-client-ts/optimistic-peer-rows';
import { fakeSqlClient } from './fake-sql-client';

// regression: sync-peer-healing-repeated-pending-scan
for (const size of [1, 10, 100]) {
  test(`healing ${size} tables scans pending writes once and preserves their rows`, async () => {
    let pendingReads = 0;
    let writes = 0;
    const db = fakeSqlClient({
      query: (statement) =>
        new Promise((resolve) => {
          if (statement.text.includes('COUNT(*)')) {
            resolve([{ c: size }]);
            return;
          }
          if (statement.text.includes('FROM sync_engine_mutations')) {
            pendingReads += 1;
            resolve([{ id: 'pending-write' }]);
            return;
          }
          resolve([{ row_id: 'local-note', mutation_id: 'pending-write' }]);
        }),
      run: () =>
        new Promise((resolve) => {
          writes += 1;
          resolve({ changes: 1, lastInsertRowid: 0 });
        }),
    });
    const tables = Object.fromEntries(
      Array.from({ length: size }, (_, i) => [`notes_${i}`, []])
    );
    expect(
      await healOptimisticPeerOrphans(db, tables, '2026-10-30T00:00:00Z')
    ).toEqual([]);
    expect(pendingReads).toBe(1);
    expect(writes).toBe(0);
  });
}
