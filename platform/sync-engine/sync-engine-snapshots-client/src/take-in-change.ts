import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join, type Sql } from '@platform/sql-shared/sql';
import type {
  ForgottenRows,
  Mutation,
  MutationCtx,
  WaitingChange,
} from '@platform/sync-engine-shared/mutations-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';

const MAX_SKIP_SCAN = 100;

export type OpenChange<A> = {
  readonly id: string;
  readonly args: A;
  readonly atMs: number;
  readonly skipped?: readonly WaitingChange[];
  readonly optimisticWrites?: boolean;
};

export type OpenQueue<A> = {
  readonly open: OpenChange<A> | null;
  readonly waiting: readonly WaitingChange[];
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

function toWaitingChange(row: LastChange): WaitingChange {
  return {
    id: row.id,
    name: row.name,
    args: row.args,
    createdAt: row.created_at,
  };
}

async function readLatestOpenChange<A>(
  tx: Pick<SqlClient, 'query'>,
  clientId: string,
  mutation: Mutation<A>
): Promise<OpenQueue<A>> {
  const [last] = await tx.query(sql<LastChange>`
    SELECT id, name, args, created_at, waits_until FROM sync_engine_mutations
    WHERE client_id = ${clientId} AND deleted_at IS NULL
    ORDER BY seq DESC, id DESC LIMIT 1
  `);
  if (last?.name !== mutation.name || last.waits_until === null) {
    return { open: null, waiting: [] };
  }
  return { open: await toOpenChange(mutation, last), waiting: [] };
}

async function readWaitingOpenQueue<A>(
  tx: Pick<SqlClient, 'query'>,
  clientId: string,
  mutation: Mutation<A>
): Promise<OpenQueue<A>> {
  const rows = await tx.query(sql<LastChange>`
    SELECT id, name, args, created_at, waits_until, optimistic_writes
    FROM sync_engine_mutations
    WHERE client_id = ${clientId} AND deleted_at IS NULL
    ORDER BY seq DESC, id DESC LIMIT ${MAX_SKIP_SCAN}
  `);
  const waiting: WaitingChange[] = [];
  let open: OpenChange<A> | null = null;
  const wantsOpen = mutation.sharedLater?.takesIn !== undefined;
  for (const row of rows) {
    if (row.waits_until === null) break;
    if (wantsOpen && open === null && row.name === mutation.name) {
      const parsed = await toOpenChange(mutation, row);
      if (parsed !== null) {
        open =
          waiting.length === 0
            ? parsed
            : {
                ...parsed,
                skipped: [...waiting],
                optimisticWrites: row.optimistic_writes === 1,
              };
      }
    }
    waiting.push(toWaitingChange(row));
  }
  return { open, waiting };
}

export async function readOpenChange<A>(
  tx: Pick<SqlClient, 'query'>,
  clientId: string,
  mutation: Mutation<A>
): Promise<OpenQueue<A>> {
  const sharedLater = mutation.sharedLater;
  if (sharedLater === undefined) return { open: null, waiting: [] };
  const { takesIn, absorbs } = sharedLater;
  if (takesIn === undefined && absorbs === undefined) {
    return { open: null, waiting: [] };
  }
  return takesIn?.maySkip === undefined && absorbs === undefined
    ? readLatestOpenChange(tx, clientId, mutation)
    : readWaitingOpenQueue(tx, clientId, mutation);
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

export type SharedLaterResult<A> = {
  readonly args: A;
  readonly joined: JoinedChange<A> | null;
};

type TakesIn<A> = NonNullable<
  NonNullable<Mutation<A>['sharedLater']>['takesIn']
>;

function canSkipOpen<A>(
  takesIn: TakesIn<A>,
  skipped: readonly WaitingChange[],
  open: OpenChange<A>,
  next: A
): boolean {
  if (skipped.length === 0) return true;
  const { maySkip } = takesIn;
  if (maySkip === undefined) return false;
  return skipped.every((earlier) => maySkip(earlier, open.args, next));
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

async function absorbWaiting<A>(
  ctx: MutationCtx,
  mutation: Mutation<A>,
  waiting: readonly WaitingChange[],
  incomingArgs: A
): Promise<{ readonly args: A; readonly absorbedIds: ReadonlySet<string> }> {
  const absorbs = mutation.sharedLater?.absorbs;
  if (absorbs === undefined || waiting.length === 0) {
    return { args: incomingArgs, absorbedIds: new Set() };
  }
  let current = incomingArgs;
  const absorbedIds = new Set<string>();
  for (const earlier of waiting) {
    const next = absorbs(earlier, current);
    if (next === null) continue;
    current = next;
    absorbedIds.add(earlier.id);
  }
  if (absorbedIds.size > 0) {
    const ids = [...absorbedIds].map((id) => sql`${id}`);
    await Promise.all([
      ctx.tx.run(sql`
        DELETE FROM sync_engine_mutations
        WHERE sync_engine_mutations.id IN (${join(ids)})
          AND sync_engine_mutations.waits_until IS NOT NULL
      `),
      ctx.tx.run(sql`
        DELETE FROM sync_engine_optimistic_peer_rows
        WHERE sync_engine_optimistic_peer_rows.mutation_id IN (${join(ids)})
      `),
    ]);
  }
  return { args: current, absorbedIds };
}

export async function takeIn<A>(
  ctx: MutationCtx,
  mutation: Mutation<A>,
  queue: OpenQueue<A>,
  incoming: { readonly args: A; readonly mutationId?: string }
): Promise<SharedLaterResult<A>> {
  const { args: absorbedArgs, absorbedIds } = await absorbWaiting(
    ctx,
    mutation,
    queue.waiting,
    incoming.args
  );
  const takesIn = mutation.sharedLater?.takesIn;
  const { open } = queue;
  if (takesIn === undefined || open === null) {
    return { args: absorbedArgs, joined: null };
  }
  const skipped = (open.skipped ?? []).filter(
    (row) => !absorbedIds.has(row.id)
  );
  if (!canSkipOpen(takesIn, skipped, open, absorbedArgs)) {
    return { args: absorbedArgs, joined: null };
  }
  const elapsedMs = ctx.env.now().getTime() - open.atMs;
  const args = takesIn.join(open.args, absorbedArgs, elapsedMs);
  if (args === null) return { args: absorbedArgs, joined: null };
  const forgotten = await takesIn.forget(ctx, open.args, absorbedArgs);
  await Promise.all(
    releaseClaims(open.id, forgotten).map((release) => ctx.tx.run(release))
  );
  if (skipped.length > 0 && incoming.mutationId !== undefined) {
    await relocateOpenChange(ctx, open.id, incoming.mutationId);
    return {
      args,
      joined: {
        id: incoming.mutationId,
        args,
        replacedId: open.id,
        optimisticWrites: open.optimisticWrites === true,
      },
    };
  }
  return { args, joined: { id: open.id, args } };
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
