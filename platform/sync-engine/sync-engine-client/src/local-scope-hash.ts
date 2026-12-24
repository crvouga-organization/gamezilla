import type { SqlClient } from '@platform/sql-client-shared/interface';
import { Sql } from '@platform/sql-shared/sql';
import { applyHardLimit } from '@platform/sync-engine-shared/apply-hard-limit';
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

  let tables: Readonly<Record<string, readonly QueryRow[]>>;
  try {
    tables = await args.query.run(ctx, parsed);
  } catch {
    return null;
  }

  const limit = args.query.limit ?? DEFAULT_QUERY_LIMIT;
  const limited = applyHardLimit(tables, limit);
  return hashQueryTables(limited);
}
