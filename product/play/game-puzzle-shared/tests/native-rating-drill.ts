// @io-wall-ok clock timers

import { lstatSync } from 'node:fs';
import { monotonicClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { openPgClient } from '@platform/sql-client-postgres-server/connect';
import { createPostgresDbScope } from '@platform/sql-client-shared/postgres-db-scope';
import { verifyRatingTransactions } from './native-rating-concurrency';

async function connect(root: string) {
  const { sqlClient } = await openPgClient({
    connectionString:
      'postgresql://drill@' +
      encodeURIComponent(root) +
      ':5432/puzzle_rating?sslmode=disable',
    dbScope: createPostgresDbScope('public'),
    clientOptions: { connectionTimeoutMillis: 3000, query_timeout: 12000 },
  });
  return { sqlClient, [Symbol.asyncDispose]: () => sqlClient.disconnect() };
}

async function verify(root: string | undefined) {
  if (!root || !/^\/tmp\/pg-drill-[A-Za-z0-9]+$/.test(root))
    throw new Error('Expected a private PostgreSQL scratch directory');
  const dir = lstatSync(root);
  if (
    !dir.isDirectory() ||
    (dir.mode & 0o077) !== 0 ||
    dir.uid !== process.getuid?.()
  )
    throw new Error('Invalid PostgreSQL scratch directory ownership or mode');
  await using first = await connect(root);
  await using second = await connect(root);
  await verifyRatingTransactions(first.sqlClient, second.sqlClient, {
    clock: monotonicClock,
    timers: wallTimers,
  });
  process.stdout.write('PostgreSQL rating drill passed.\n');
}

if (import.meta.main) await verify(process.argv[2]);
