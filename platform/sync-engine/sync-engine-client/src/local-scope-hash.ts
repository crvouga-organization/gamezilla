import type { SqlClient } from '@platform/sql-client-shared/interface';
import { queryProjector } from '@platform/sql-client-shared/query-projection';
import { Sql } from '@platform/sql-shared/sql';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import type {
  QueryCtx,
  QueryDef,
} from '@platform/sync-engine-shared/queries-types';
import { DEFAULT_QUERY_LIMIT } from '@platform/sync-engine-shared/queries-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import type { QueryRow } from '@platform/sync-engine-shared/v2';

export async function computeLocalScopeHash(args: {
  readonly db: SqlClient;
  readonly query: QueryDef<unknown>;
  readonly params: Readonly<Record<string, unknown>>;
  readonly env: MutationEnv;
}): Promise<string | null> {
  const paramsSchema = args.query.params;
  if (paramsSchema === undefined) return null;
  const parsedResult = await parseStandardSchema(paramsSchema, args.params);
  if (!parsedResult.ok) return null;
  const parsed = parsedResult.value;

  const ctx: QueryCtx = {
    db: {
      query: (query) =>
        args.db.query(new Sql<QueryRow>(query.strings, query.values)),
    },
    env: {
      actorId: args.env.actorId,
      deviceId: args.env.deviceId,
      accountId: args.env.accountId,
      isAnon: args.env.isAnon,
      now: args.env.now,
    },
  };

  const limit = args.query.limit ?? DEFAULT_QUERY_LIMIT;
  const projector = queryProjector(args.db);
  if (projector !== undefined) {
    const plan = await captureTables(args.query, ctx.env, parsed);
    if (plan !== null) {
      try {
        // Older owners ignore the extension and execute only this harmless read.
        const hash = await projector.read({
          sql: 'SELECT 1',
          values: [],
          projection: { kind: 'hash', tables: plan, limit },
        });
        if (typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash))
          return hash;
      } catch {
        return null;
      }
    }
  }
  let tables: Readonly<Record<string, readonly QueryRow[]>>;
  try {
    tables = await args.query.run(ctx, parsed);
  } catch {
    return null;
  }

  const limited: Record<string, readonly QueryRow[]> = Object.create(null);
  let remaining = limit;
  for (const [name, rows] of Object.entries(tables)) {
    const kept =
      rows.length <= remaining ? rows : rows.slice(0, Math.max(0, remaining));
    limited[name] = kept;
    remaining -= kept.length;
  }
  return hashQueryTables(limited);
}

// Only direct table reads can be replayed in SQLite. A query which inspects,
// changes or combines its results needs the ordinary row-returning client.
async function captureTables(
  query: QueryDef<unknown>,
  env: QueryCtx['env'],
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
    const tables = await query.run({ env, db: { query: capture } }, params);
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
