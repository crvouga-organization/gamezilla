import { expect, test } from 'bun:test';
import type { SqliteWorkerPort } from '@platform/sql-client-sqlite-web-shared/protocol';
import { attachInitializingSqliteWorkerHost } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-startup';
import {
  SQLITE_WORKER_API_CONFIG,
  sqliteProgramUrl,
} from '@platform/sql-client-sqlite-web-shared/sqlite-worker-url';

// regression: sqlite-worker-initialization-rejection-hides-cause
test('an early open receives the WASM initialization error instead of timing out', async () => {
  const responses: unknown[] = [];
  const answered = Promise.withResolvers<void>();
  const port: SqliteWorkerPort = {
    onmessage: null,
    postMessage: (message) => {
      responses.push(message);
      answered.resolve();
    },
  };
  const error = new TypeError('Failed to fetch sqlite3.wasm');
  attachInitializingSqliteWorkerHost(port, async () => {
    throw error;
  });
  port.onmessage?.(
    new MessageEvent('message', {
      data: { id: 'open_1', op: 'open', args: { dbName: 'user_a' } },
    })
  );
  await answered.promise;
  expect(responses).toEqual([
    {
      id: 'open_1',
      ok: false,
      error: expect.objectContaining({
        name: 'TypeError',
        message: 'Failed to fetch sqlite3.wasm',
      }),
    },
  ]);
});

test('worker bootstrap config disables unused OPFS proxy VFSes even without URL flags', () => {
  expect(SQLITE_WORKER_API_CONFIG.disable.vfs.opfs).toBe(true);
  expect(SQLITE_WORKER_API_CONFIG.disable.vfs['opfs-wl']).toBe(true);
  expect('opfs-sahpool' in SQLITE_WORKER_API_CONFIG.disable.vfs).toBe(false);
});

test('SQLite transaction and watch programs load only generated entry filenames', () => {
  expect(sqliteProgramUrl('program-aB_9-x.js')).toBe(
    '/sql-workers/programs/program-aB_9-x.js'
  );
  for (const name of [
    '../program-a.js',
    'program-../other.js',
    'program-a%2fb.js',
    'program-a.js?other',
    'program-a.js#fragment',
    'chunk-a.js',
    'program-.js',
    '//example.test/program-a.js',
  ])
    expect(() => sqliteProgramUrl(name)).toThrow('Invalid SQLite program name');
});
