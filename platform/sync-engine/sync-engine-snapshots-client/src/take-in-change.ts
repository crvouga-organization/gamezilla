import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join, type Sql } from '@platform/sql-shared/sql';
import type {
  ForgottenRows,
  Mutation,
  MutationCtx,
  SkippableChange,
} from '@platform/sync-engine-shared/mutations-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';

const MAX_SKIP_SCAN = 100;

export type OpenChange<A> = {
  readonly id: string;
  readonly args: A;
  readonly atMs: number;
  readonly skipped?: readonly SkippableChange[];
  readonly optimisticWrites?: boolean;
};

type LastChange = {
  readonly id: string;
  readonly name: string;
  readonly args: string;
  readonly created_at: string;
  readonly waits_until: string | null;
  readonly optimistic_writes?: number | null;
};

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function toOpenChange<A>(
  mutation: Mutation<A>,
  row: LastChange
): Promise<OpenChange<A> | null> {
  const parsed = await parseStandardSchema(mutation.args, parsedJson(row.args));
  const atMs = Date.parse(row.created_at);
  return parsed.ok && Number.isFinite(atMs)
    ? { id: row.id, args: parsed.value, atMs }
    : null;
}

async function readLatestOpenChange<A>(
  tx: Pick<SqlClient, 'query'>,
  clientId: string,
  mutation: Mutation<A>
): Promise<OpenChange<A> | null> {
  const [last] = await tx.query(sql<LastChange>`
    SELECT id, name, args, created_at, waits_until FROM sync_engine_mutations
    WHERE client_id = ${clientId} AND deleted_at IS NULL
    ORDER BY seq DESC, id DESC LIMIT 1
  `);
  if (last?.name !== mutation.name || last.waits_until === null) return null;
  return toOpenChange(mutation, last);
}

async function readSkippableOpenChange<A>(
  tx: Pick<SqlClient, 'query'>,
  clientId: string,
  mutation: Mutation<A>
): Promise<OpenChange<A> | null> {
  const rows = await tx.query(sql<LastChange>`
    SELECT id, name, args, created_at, waits_until, optimistic_writes
    FROM sync_engine_mutations
    WHERE client_id = ${clientId} AND deleted_at IS NULL
    ORDER BY seq DESC, id DESC LIMIT ${MAX_SKIP_SCAN}
  `);
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (row === undefined || row.waits_until === null) return null;
    if (row.name !== mutation.name) continue;
    const open = await toOpenChange(mutation, row);
    if (open === null) return null;
    if (index === 0) return open;
    return {
      ...open,
      skipped: rows.slice(0, index).map(({ name, args }) => ({ name, args })),
      optimisticWrites: row.optimistic_writes === 1,
    };
  }
  return null;
}

export async function readOpenChange<A>(
  tx: Pick<SqlClient, 'query'>,
  clientId: string,
  mutation: Mutation<A>
): Promise<OpenChange<A> | null> {
  const takesIn = mutation.sharedLater?.takesIn;
  if (takesIn === undefined) return null;
  return takesIn.maySkip === undefined
    ? readLatestOpenChange(tx, clientId, mutation)
    : readSkippableOpenChange(tx, clientId, mutation);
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

export type JoinedChange<A> = {
  readonly id: string;
  readonly args: A;
  readonly replacedId?: string;
  readonly optimisticWrites?: boolean;
};

type TakesIn<A> = NonNullable<
  NonNullable<Mutation<A>['sharedLater']>['takesIn']
>;

function canSkipOpen<A>(
  takesIn: TakesIn<A>,
  open: OpenChange<A>,
  next: A
): boolean {
  if (open.skipped === undefined || open.skipped.length === 0) return true;
  const { maySkip } = takesIn;
  if (maySkip === undefined) return false;
  return open.skipped.every((earlier) => maySkip(earlier, open.args, next));
}

async function relocateOpenChange(
  ctx: MutationCtx,
  oldId: string,
  newId: string
): Promise<void> {
  assert.ok(oldId !== newId, 'a moved change gets a fresh identity');
  await Promise.all([
    ctx.tx.run(sql`
      DELETE FROM sync_engine_mutations
      WHERE sync_engine_mutations.id = ${oldId}
        AND sync_engine_mutations.waits_until IS NOT NULL
    `),
    ctx.tx.run(sql`
      UPDATE sync_engine_optimistic_peer_rows
      SET mutation_id = ${newId}
      WHERE mutation_id = ${oldId}
    `),
  ]);
}

export async function takeIn<A>(
  ctx: MutationCtx,
  mutation: Mutation<A>,
  open: OpenChange<A> | null,
  incoming: { readonly args: A; readonly mutationId?: string }
): Promise<JoinedChange<A> | null> {
  const takesIn = mutation.sharedLater?.takesIn;
  if (takesIn === undefined || open === null) return null;
  if (!canSkipOpen(takesIn, open, incoming.args)) return null;
  const elapsedMs = ctx.env.now().getTime() - open.atMs;
  const args = takesIn.join(open.args, incoming.args, elapsedMs);
  if (args === null) return null;
  const forgotten = await takesIn.forget(ctx, open.args, incoming.args);
  await Promise.all(
    releaseClaims(open.id, forgotten).map((release) => ctx.tx.run(release))
  );
  if (
    open.skipped !== undefined &&
    open.skipped.length > 0 &&
    incoming.mutationId !== undefined
  ) {
    await relocateOpenChange(ctx, open.id, incoming.mutationId);
    return {
      id: incoming.mutationId,
      args,
      replacedId: open.id,
      optimisticWrites: open.optimisticWrites === true,
    };
  }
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
