import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { unsafe } from '@pkgs/sql-root-shared-ts/sql';

const MAX_MS = 2_147_483_647;
const SETTINGS = ['lock_timeout', 'statement_timeout'] as const;
type Setting = (typeof SETTINGS)[number];

export class IndexTimeoutResetError extends Error {
  constructor(failures: readonly string[]) {
    super('session timeout reset failed: ' + failures.join(', '));
  }
}

function remaining(clock: Clock, deadline: number): number {
  const ms = Math.floor(deadline - clock.now());
  if (!Number.isSafeInteger(ms) || ms < 1)
    throw new Error('index timeout: deadline expired');
  return Math.min(ms, MAX_MS);
}

async function readTimeouts(client: SqlClient) {
  const rows = await client.query(
    unsafe<Record<string, unknown>>(
      "SELECT name, setting, unit FROM pg_catalog.pg_settings WHERE name IN ('lock_timeout','statement_timeout')"
    )
  );
  function read(name: Setting) {
    const matches = rows.filter((row) => row['name'] === name);
    const raw = matches[0]?.['setting'];
    if (
      matches.length !== 1 ||
      matches[0]?.['unit'] !== 'ms' ||
      typeof raw !== 'string' ||
      !/^\d+$/.test(raw) ||
      Number(raw) > MAX_MS
    )
      throw new Error('Invalid PostgreSQL setting for ' + name);
    return Number(raw);
  }
  return {
    lock_timeout: read('lock_timeout'),
    statement_timeout: read('statement_timeout'),
  };
}

async function setLimit(client: SqlClient, name: Setting, ms: number) {
  await client.run(unsafe(`SET ${name} = '${String(ms)}'`));
}

async function restore(client: SqlClient, original: Record<Setting, number>) {
  const failures: string[] = [];
  for (const name of SETTINGS) {
    try {
      await setLimit(client, name, original[name]);
    } catch (error) {
      failures.push(name + ' ' + String(error));
    }
  }
  if (failures.length) throw new IndexTimeoutResetError(failures);
}

export async function withIndexTimeout<T>(
  client: SqlClient,
  clock: Clock,
  deadline: number,
  run: () => Promise<T>
): Promise<T> {
  remaining(clock, deadline);
  const original = await readTimeouts(client);
  const lock = Math.min(
    2000,
    original.lock_timeout || MAX_MS,
    remaining(clock, deadline)
  );
  try {
    await setLimit(client, 'lock_timeout', lock);
    const budget = remaining(clock, deadline);
    const statement = Math.min(
      original.statement_timeout || MAX_MS,
      budget - Math.min(1000, Math.floor(budget / 4))
    );
    await setLimit(client, 'statement_timeout', statement);
    if (remaining(clock, deadline) < statement)
      throw new Error('index timeout: setup consumed deadline reserve');
    const result = await run();
    remaining(clock, deadline);
    return result;
  } finally {
    await restore(client, original);
  }
}
