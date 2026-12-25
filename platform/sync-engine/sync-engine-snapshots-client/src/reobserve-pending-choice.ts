import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { canonicalJson } from '@pkgs/sync-engine-shared-ts/canonical';

export async function reobserveParsedPendingChoice(args: {
  readonly db: Pick<SqlClient, 'query'>;
  readonly clientId: string;
  readonly mutationName: string;
  readonly parsedValue: unknown;
}): Promise<string | null> {
  const pending = await args.db.query(sql<{
    readonly id: string;
    readonly args: string;
    readonly deleted_at: string | null;
  }>`
    SELECT id, args, deleted_at FROM sync_engine_mutations
    WHERE client_id = ${args.clientId} AND name = ${args.mutationName}
    ORDER BY seq DESC, id ASC LIMIT 1
  `);
  const choice = pending[0];
  if (choice === undefined || choice.deleted_at !== null) return null;
  return canonicalJson(JSON.parse(choice.args)) ===
    canonicalJson(args.parsedValue)
    ? choice.id
    : null;
}
