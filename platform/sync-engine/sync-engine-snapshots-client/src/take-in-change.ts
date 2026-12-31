import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join, type Sql } from '@platform/sql-shared/sql';
import type {
  ForgottenRows,
  Mutation,
  MutationCtx,
} from '@platform/sync-engine-shared/mutations-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';

export type OpenChange<A> = {
  readonly id: string;
  readonly args: A;
  readonly atMs: number;
};

type LastChange = {
  readonly id: string;
  readonly name: string;
  readonly args: string;
  readonly created_at: string;
  readonly waits_until: string | null;
};

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export async function readOpenChange<A>(
  tx: Pick<SqlClient, 'query'>,
  clientId: string,
  mutation: Mutation<A>
): Promise<OpenChange<A> | null> {
  if (mutation.sharedLater?.takesIn === undefined) return null;
  const [last] = await tx.query(sql<LastChange>`
    SELECT id, name, args, created_at, waits_until FROM sync_engine_mutations
    WHERE client_id = ${clientId} AND deleted_at IS NULL
    ORDER BY seq DESC, id DESC LIMIT 1
  `);
  if (last?.name !== mutation.name || last.waits_until === null) return null;
  const parsed = await parseStandardSchema(
    mutation.args,
    parsedJson(last.args)
  );
  const atMs = Date.parse(last.created_at);
  return parsed.ok && Number.isFinite(atMs)
    ? { id: last.id, args: parsed.value, atMs }
    : null;
}

function releaseClaims(
  mutationId: string,
  forgotten: ForgottenRows
): readonly Sql<unknown>[] {
  return Object.entries(forgotten)
    .filter(([, ids]) => ids.length > 0)
    .map(
      ([table, ids]) => sql`
        DELETE FROM sync_engine_optimistic_peer_rows
        WHERE sync_engine_optimistic_peer_rows.mutation_id = ${mutationId}
          AND sync_engine_optimistic_peer_rows.table_name = ${table}
          AND sync_engine_optimistic_peer_rows.row_id IN (${join(ids.map((id) => sql`${id}`))})
      `
    );
}

export type JoinedChange<A> = { readonly id: string; readonly args: A };

export async function takeIn<A>(
  ctx: MutationCtx,
  mutation: Mutation<A>,
  open: OpenChange<A> | null,
  next: A
): Promise<JoinedChange<A> | null> {
  const takesIn = mutation.sharedLater?.takesIn;
  if (takesIn === undefined || open === null) return null;
  const elapsedMs = ctx.env.now().getTime() - open.atMs;
  const args = takesIn.join(open.args, next, elapsedMs);
  if (args === null) return null;
  const forgotten = await takesIn.forget(ctx, open.args, next);
  await Promise.all(
    releaseClaims(open.id, forgotten).map((release) => ctx.tx.run(release))
  );
  return { id: open.id, args };
}

export type ChangeTiming = {
  readonly waitsUntil: string | null;
  readonly writes: boolean;
};

export function joinedChangeSql<A>(
  joined: JoinedChange<A>,
  at: string,
  { waitsUntil, writes }: ChangeTiming
): Sql<unknown> {
  return sql`
    UPDATE sync_engine_mutations SET
      args = ${JSON.stringify(joined.args)},
      created_at = ${at},
      updated_at = ${at},
      waits_until = ${waitsUntil},
      optimistic_writes = CASE WHEN ${writes ? 1 : 0} = 1 THEN 1 ELSE optimistic_writes END
    WHERE id = ${joined.id}
  `;
}
