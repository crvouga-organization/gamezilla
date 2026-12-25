import { present } from '@platform/assert-shared/present';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import type { ResultQueryRunner } from '@platform/sync-engine-results-shared/result-runner';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import type { QueryContract } from '@platform/sync-engine-shared/queries-types';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';

export async function openGamesDb(): Promise<SqlClient> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await db.run(
    sql`CREATE TABLE games (id TEXT PRIMARY KEY, owner_id TEXT, score INTEGER, deleted_at TEXT)`
  );
  await db.run(sql`CREATE TABLE users (id TEXT PRIMARY KEY, deleted_at TEXT)`);
  await db.run(sql`CREATE TABLE bans (id TEXT PRIMARY KEY, deleted_at TEXT)`);
  return db;
}

export async function insertGame(
  db: SqlClient,
  id: string,
  owner: string,
  options: { readonly score?: number; readonly deleted?: string } = {}
): Promise<void> {
  const score = options.score ?? 1;
  const deleted = options.deleted ?? null;
  await db.run(
    sql`INSERT INTO games (id, owner_id, score, deleted_at) VALUES (${id}, ${owner}, ${score}, ${deleted})`
  );
}

export function openResultApp(args: {
  readonly db: SqlClient;
  readonly contracts: readonly QueryContract[];
  readonly runners: readonly ResultQueryRunner<unknown, unknown>[];
  readonly actorId?: string;
  readonly now?: () => number;
}) {
  let checkpoint = 0;
  const app = createSyncApp({
    resolveAuth: async () => ({
      actorId: args.actorId ?? 'alice',
      deviceId: 'device',
      accountId: 'alice',
      isAnon: false,
    }),
    getSql: () => args.db,
    queries: queryRegistry(args.contracts),
    queryRunners: resultRunnerRegistry(args.runners),
    mutations: mutationRegistry([]),
    now: args.now ?? (() => Date.UTC(2026, 0, 1)),
    createId: () => 'id',
    nextCheckpoint: () => String(++checkpoint),
  });
  return {
    app,
    async post(
      item: Record<string, unknown>,
      protocol: number = SYNC_PROTOCOL_VERSION
    ): Promise<{ readonly status: number; readonly response: QueryResponse }> {
      const res = await app.request('http://test/query', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [SYNC_PROTOCOL_HEADER]: String(protocol),
        },
        body: JSON.stringify({ queries: [item] }),
      });
      if (res.status !== 200) {
        return { status: res.status, response: { status: 'denied' } };
      }
      const responses = await readQueryResponses(res);
      return {
        status: res.status,
        response: present(responses[0], 'the query response'),
      };
    },
  };
}

const QUERY_RESPONSE_STATUSES: ReadonlySet<unknown> = new Set([
  'ok',
  'unsupported',
  'retry_later',
  'not_modified',
  'denied',
]);

function isQueryResponse(value: unknown): value is QueryResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    QUERY_RESPONSE_STATUSES.has(value.status)
  );
}

export async function readQueryResponses(
  res: Response
): Promise<readonly QueryResponse[]> {
  const body: unknown = await res.json();
  if (typeof body !== 'object' || body === null || !('responses' in body)) {
    throw new Error('query response body has no responses');
  }
  const responses: unknown = body.responses;
  if (!Array.isArray(responses) || !responses.every(isQueryResponse)) {
    throw new Error('query response body has an entry with no known status');
  }
  return responses;
}

export function okResult(response: QueryResponse) {
  if (response.status !== 'ok' || !('result' in response))
    throw new Error(`expected a result snapshot, got ${response.status}`);
  return response;
}
