import { describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { schedulePipelinedCommit } from '@platform/sql-client-shared/interface';
import { createWebSqlClient } from '@platform/sql-client-sqlite-web-client/web-sql-client';
import { isSqliteWorkerRequest } from '@platform/sql-client-sqlite-web-shared/protocol';
import { createSqliteWorkerSqlOwner } from '@platform/sql-client-sqlite-web-shared/sqlite-worker-sql-owner';
import sql from '@platform/sql-shared/sql';
import {
  createFakeWorker,
  memoryBackend,
  openBatchFixture,
} from './sqlite-worker.fixture';

async function openFamily() {
  const fixture = await openBatchFixture();
  const { client } = fixture;
  await client.run(sql`CREATE TABLE parent (id INTEGER PRIMARY KEY)`);
  await client.run(
    sql`CREATE TABLE child (id INTEGER PRIMARY KEY, parent_id INTEGER NOT NULL REFERENCES parent (id) DEFERRABLE INITIALLY DEFERRED)`
  );
  return { client, [Symbol.asyncDispose]: fixture[Symbol.asyncDispose] };
}

// regression: failed-commit-blocks-the-database
describe.each([
  { how: 'after its statements', isEarly: false },
  { how: 'together with its statements', isEarly: true },
])('a commit that was sent $how and failed', ({ isEarly }) => {
  test('leaves nothing behind and does not block later work', async () => {
    await using family = await openFamily();
    const { client } = family;
    const lost = client.transaction(async (tx) => {
      const saved = tx.run(sql`INSERT INTO child VALUES (${1}, ${99})`);
      if (isEarly) schedulePipelinedCommit(tx);
      await saved;
    });
    await expect(lost).rejects.toThrow('FOREIGN KEY constraint failed');
    await client.transaction((tx) =>
      tx.run(sql`INSERT INTO parent VALUES (${1})`)
    );
    const rows = await client.query<{ kind: string }>(
      sql`SELECT 'child' AS kind FROM child UNION ALL SELECT 'parent' FROM parent`
    );
    expect(rows).toEqual([{ kind: 'parent' }]);
  });
});

function asksToCommit(message: unknown): boolean {
  return (
    isSqliteWorkerRequest(message) &&
    message.op === 'run' &&
    'sql' in message.args &&
    message.args.sql === 'COMMIT'
  );
}

async function openBusyAtCommit() {
  const backend = await memoryBackend();
  const logger = createNoopLogger();
  const { timers } = createHarnessClock();
  const commit = Promise.withResolvers<void>();
  const client = createWebSqlClient('busy', {
    timers,
    logger,
    wipeChannel: 'busy-wipe',
    forceLeaderElection: true,
    createOwner: ({ dbName }) =>
      createSqliteWorkerSqlOwner({
        dbName,
        timers,
        logger,
        spawnWorker: () => {
          const worker = createFakeWorker(backend);
          const { postMessage } = worker;
          return Object.assign(worker, {
            postMessage: (message: unknown) => {
              if (asksToCommit(message)) commit.resolve();
              else postMessage(message);
            },
          });
        },
      }),
  });
  await client.run(sql`CREATE TABLE saved (id INTEGER PRIMARY KEY)`);
  return { client, commitAsked: commit.promise };
}

test.each(['resetDatabase', 'disconnect'] as const)(
  'a commit that %s cut off is answered, and so is the save behind it',
  async (letGo) => {
    const { client, commitAsked } = await openBusyAtCommit();
    const save = (id: number) => sql`INSERT INTO saved VALUES (${id})`;
    const cutOff = client.transaction(
      (tx) => tx.run(save(1)),
      'foreground-local-write'
    );
    await commitAsked;
    const answers = Promise.allSettled([cutOff, client.run(save(2))]);
    await client[letGo]();
    expect(await answers).toMatchObject([
      { status: 'rejected' },
      { status: 'rejected' },
    ]);
  }
);
