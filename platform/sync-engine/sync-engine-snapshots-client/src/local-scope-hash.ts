import type { SqlClient } from '@platform/sql-client-shared/interface';
import { queryProjector } from '@platform/sql-client-shared/interface';
import { Sql } from '@platform/sql-shared/sql';
import { applyHardLimit } from '@platform/sync-engine-shared/apply-hard-limit';
import { heldBehind } from '@platform/sync-engine-shared/bookmark';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import type {
  QueryCtx,
  QueryDef,
} from '@platform/sync-engine-shared/queries-types';
import { DEFAULT_QUERY_LIMIT } from '@platform/sync-engine-shared/queries-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import type { QueryRow } from '@platform/sync-engine-shared/v2';

export function localQueryDb(db: SqlClient): QueryCtx['db'] {
  return {
    query: (query) => db.query(new Sql<QueryRow>(query.strings, query.values)),
  };
}

export async function computeLocalScopeHash(args: {
  readonly db: SqlClient;
  readonly query: QueryDef<unknown>;
  readonly params: Readonly<Record<string, unknown>>;
  readonly env: MutationEnv;
  readonly bookmark?: string | undefined;
}): Promise<string | null> {
  const paramsSchema = args.query.params;
  if (paramsSchema === undefined) return null;
  const parsedResult = await parseStandardSchema(paramsSchema, args.params);
  if (!parsedResult.ok) return null;
  const parsed = parsedResult.value;

  const ctx: QueryCtx = {
    db: localQueryDb(args.db),
    env: {
      actorId: args.env.actorId,
      deviceId: args.env.deviceId,
      accountId: args.env.accountId,
      isAnon: args.env.isAnon,
      now: args.env.now,
    },
    ...heldBehind(args.bookmark),
  };

  const limit = args.query.limit ?? DEFAULT_QUERY_LIMIT;
  const hash = await projectedHash(args.db, args.query, ctx, parsed);
  if (hash !== undefined) return hash;
  let tables: Readonly<Record<string, readonly QueryRow[]>>;
  try {
    tables = await args.query.run(ctx, parsed);
  } catch {
    return null;
  }

  return hashQueryTables(applyHardLimit(tables, limit));
}

async function projectedHash(
  db: SqlClient,
  query: QueryDef<unknown>,
  asked: Pick<QueryCtx, 'env' | 'bookmark'>,
  params: unknown
): Promise<string | null | undefined> {
  const projector = queryProjector(db);
  const limit = query.limit ?? DEFAULT_QUERY_LIMIT;
  if (projector === undefined) return undefined;
  const plan = await captureTables(query, asked, params);
  if (plan === null) return undefined;
  try {
    const hash = await projector.read({
      sql: 'SELECT 1',
      values: [],
      projection: { kind: 'hash', tables: plan, limit },
    });
    return typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)
      ? hash
      : undefined;
  } catch {
    return null;
  }
}

async function captureTables(
  query: QueryDef<unknown>,
  asked: Pick<QueryCtx, 'env' | 'bookmark'>,
  params: unknown
): Promise<[string, Pick<Sql<unknown>, 'sql' | 'values'>][] | null> {
  const reads = new Map<readonly QueryRow[], Sql<unknown>>();
  let inspected = false;
  function inspect(): never {
    inspected = true;
    throw new Error('Query requires local rows');
  }
  async function capture(statement: Sql<unknown>): Promise<QueryRow[]> {
    const rows = new Proxy<QueryRow[]>([], {
      get: (_, key) => (key === 'then' ? undefined : inspect()),
      set: inspect,
      has: inspect,
      ownKeys: inspect,
      getOwnPropertyDescriptor: inspect,
      defineProperty: inspect,
      deleteProperty: inspect,
    });
    reads.set(rows, statement);
    return rows;
  }
  try {
    const tables = await query.run(
      { ...asked, db: { query: capture } },
      params
    );
    const plan: [string, Pick<Sql<unknown>, 'sql' | 'values'>][] = [];
    for (const [name, rows] of Object.entries(tables)) {
      const statement = reads.get(rows);
      if (statement === undefined) return null;
      reads.delete(rows);
      plan.push([name, { sql: statement.sql, values: statement.values }]);
    }
    return inspected || reads.size !== 0 || plan.length === 0 ? null : plan;
  } catch {
    return null;
  }
}
