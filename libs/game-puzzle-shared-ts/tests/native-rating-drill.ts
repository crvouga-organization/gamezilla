// @io-wall-ok clock timers

import { lstatSync } from 'node:fs';
import { monotonicClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { openPgClient } from '@pkgs/sql-client-postgres-server-ts/connect';
import { createPostgresDbScope } from '@pkgs/sql-client-root-shared-ts/postgres-db-scope';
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
  if (!root || !/^\/tmp\/gamezilla-pg-[A-Za-z0-9]+$/.test(root))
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
