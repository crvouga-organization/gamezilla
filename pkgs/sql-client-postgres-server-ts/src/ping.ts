import { crash } from '@pkgs/assert-root-shared-ts/crash';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import { pgQueryRows } from '@pkgs/sql-client-postgres-shared-ts/normalize-pg-int8';
import { sanitizePostgresUrlForNodePg } from '@pkgs/sql-client-postgres-shared-ts/sanitize-url-for-node-pg';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import { Client } from 'pg';
import { openSession } from './open-session';
import {
  createPgClientSession,
  type PgClientConnection,
} from './pg-client-session';

type ReadinessPgClientOptions = {
  readonly connectionTimeoutMillis?: number;
  readonly query_timeout?: number;
  readonly pipeline?: boolean;
};

type ReadinessPgDriverConfig = ReadinessPgClientOptions & {
  readonly connectionString: string;
};

type OpenReadinessPgClientArgs = {
  readonly connectionString: string;
  readonly clientOptions?: ReadinessPgClientOptions;
  readonly createDriver?: (
    config: ReadinessPgDriverConfig
  ) => PgClientConnection;
};

function unsupportedReadinessOp(operation: string): never {
  throw new Error(
    `Readiness Postgres client does not support ${operation}; use openPgClient`
  );
}

export async function openReadinessPgClient(
  args: OpenReadinessPgClientArgs
): Promise<SqlClient> {
  crash(
    args.connectionString.trim().length > 0,
    'openReadinessPgClient requires a non-empty connectionString'
  );
  const config: ReadinessPgDriverConfig = {
    connectionString: sanitizePostgresUrlForNodePg(args.connectionString),
    ...args.clientOptions,
  };
  const driver =
    args.createDriver === undefined
      ? new Client(config)
      : args.createDriver(config);
  const client = createPgClientSession(driver);
  await openSession({
    connect: () => client.connect(),
    close: () => client.end(),
    initialize: async () => undefined,
  });
  return {
    connect: async () => undefined,
    disconnect: () => client.end(),
    async query<T extends Record<string, unknown>>(
      statement: Sql<T>
    ): Promise<T[]> {
      const res = await client.query(statement.sql, [...statement.values]);
      return pgQueryRows(res, statement);
    },
    run: () => unsupportedReadinessOp('run'),
    transaction: () => unsupportedReadinessOp('transaction'),
    prepare: () => unsupportedReadinessOp('prepare'),
  };
}

const PING_ATTEMPTS = 5;
const PING_RETRY_DELAYS_MS = [0, 500, 1_000, 2_000, 4_000] as const;
const PING_CONNECT_TIMEOUT_MS = 10_000;

const TRANSIENT_ERROR_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  '57P01',
  '57P02',
  '57P03',
  '53300',
]);

const TRANSIENT_MESSAGE_SNIPPETS = [
  'connection terminated',
  'client has encountered a connection error and is not queryable',
  'connection reset',
  'econnreset',
  'econnrefused',
  'etimedout',
  'timeout expired',
  'timeout exceeded when trying to connect',
  'query read timeout',
  'server closed the connection',
  'connection refused',
  'too many clients',
  'remaining connection slots',
  'cannot connect now',
  'the database system is starting up',
  'ssl connection has been closed unexpectedly',
] as const;

const PERMANENT_MESSAGE_SNIPPETS = [
  'password authentication failed',
  'no pg_hba.conf entry',
] as const;

export async function pingPostgres(
  connectionString: string,
  timers: Timers
): Promise<void> {
  const sanitized = sanitizePostgresUrlForNodePg(connectionString);
  return connectPostgresProbe(() => pingPostgresOnce(sanitized), timers);
}

export async function connectPostgresProbe<T>(
  open: () => Promise<T>,
  timers: Pick<Timers, 'setTimeout'>
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < PING_ATTEMPTS; attempt++) {
    const delayMs = PING_RETRY_DELAYS_MS[attempt] ?? 0;
    if (delayMs > 0) await sleep(delayMs, timers);
    try {
      return await open();
    } catch (error) {
      lastError = error;
      if (!isTransientPingError(error) || attempt === PING_ATTEMPTS - 1) {
        break;
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(String(lastError ?? 'Postgres ping failed'));
}

async function pingPostgresOnce(connectionString: string): Promise<void> {
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: PING_CONNECT_TIMEOUT_MS,
  });
  try {
    await client.connect();
    await client.query('SELECT 1');
  } catch (probeError: unknown) {
    await endAfterFailedProbe(client, probeError);
  }
  await client.end();
}

async function endAfterFailedProbe(
  client: Client,
  probeError: unknown
): Promise<never> {
  try {
    await client.end();
  } catch (closeError: unknown) {
    throw new AggregateError(
      [probeError, closeError],
      'Postgres ping failed and closing its client also failed'
    );
  }
  throw probeError;
}

function sleep(ms: number, timers: Pick<Timers, 'setTimeout'>): Promise<void> {
  return new Promise((resolve) => {
    timers.setTimeout(resolve, ms);
  });
}

function readErrorCode(error: Error): string {
  if (!('code' in error)) return '';
  return typeof error.code === 'string' ? error.code : '';
}

function isPermanentConfigError(message: string): boolean {
  for (const snippet of PERMANENT_MESSAGE_SNIPPETS) {
    if (message.includes(snippet)) return true;
  }
  return (
    message.includes('does not exist') &&
    (message.includes('database') || message.includes('role'))
  );
}

function matchesTransientMessage(message: string): boolean {
  for (const snippet of TRANSIENT_MESSAGE_SNIPPETS) {
    if (message.includes(snippet)) return true;
  }
  return false;
}

const MAX_TRANSIENT_ERROR_NODES = 16;

function isSingleTransientPingError(error: unknown): boolean {
  if (!(error instanceof Error)) return true;
  if (TRANSIENT_ERROR_CODES.has(readErrorCode(error))) return true;
  const msg = error.message.toLowerCase();
  if (isPermanentConfigError(msg)) return false;
  return matchesTransientMessage(msg);
}

export function isTransientPingError(error: unknown): boolean {
  const stack: unknown[] = [error];
  for (let seen = 0; seen < MAX_TRANSIENT_ERROR_NODES; seen++) {
    if (stack.length === 0) return true;
    const current = stack.pop();
    if (current instanceof AggregateError) {
      if (current.errors.length === 0) return false;
      for (const entry of current.errors) stack.push(entry);
      continue;
    }
    if (!isSingleTransientPingError(current)) return false;
  }
  return stack.length === 0;
}
