import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import { managedInsertColumns } from '@platform/sync-engine-shared/managed-columns';
import { mutationAppliedId } from '@platform/sync-engine-shared/tables';
import {
  isSettledMutation,
  knownKeyLikePattern,
  knownRowIds,
  receiptKeptFrom,
} from './known-mutations';
import type {
  MutationRow,
  ReplayAuth,
  ReplayMutationDeps,
} from './replay-mutation';

const KEY_LENGTH = 12;

function holdsAlignedKey(keys: string, key: string): boolean {
  assert.equals(keys.length % KEY_LENGTH, 0, 'known changes are whole keys');
  const known = keys.length / KEY_LENGTH;
  for (let index = 0; index < known; index += 1) {
    if (keys.startsWith(key, index * KEY_LENGTH)) return true;
  }
  return false;
}

async function hasKnownMutationInMonths(
  db: Pick<SqlClient, 'query'>,
  mutation: Pick<MutationRow, 'id' | 'clientId'>,
  nowMs: number
): Promise<boolean> {
  const months: readonly string[] = knownRowIds(mutation.clientId, nowMs);
  const rows = await db.query(sql<{ keys: string }>`
    SELECT keys
      FROM sync_engine_known_mutations
     WHERE id IN (${join(months)})
  `);
  const key = sha256Hex(mutation.id).slice(0, KEY_LENGTH);
  return rows.some(({ keys }) => holdsAlignedKey(keys, key));
}

export async function claimAppliedInTxn(args: {
  readonly txc: Pick<SqlClient, 'query' | 'run'>;
  readonly deps: Pick<ReplayMutationDeps, 'now' | 'createId' | 'auth'>;
  readonly m: MutationRow;
  readonly clientId: string;
  readonly status?: 'applied' | 'rejected';
}): Promise<boolean> {
  const nowMs = args.deps.now();
  const applied = managedInsertColumns(
    args.deps.createId,
    args.deps.now,
    mutationAppliedId(args.m.id)
  );
  const keptFrom = receiptKeptFrom(args.m.createdAt, nowMs);
  const status = args.status === 'rejected' ? sql`'rejected'` : sql`'applied'`;
  const months: readonly string[] = knownRowIds(args.clientId, nowMs);
  const keyLike = knownKeyLikePattern(args.m.id);
  const claimed = await args.txc.query(sql<{ id: string }>`
    INSERT INTO sync_engine_mutations_applied (
      id, mutation_id, client_id, queue_id, seq, status,
      created_at, updated_at, deleted_at
    )
    SELECT
      ${applied.id}, ${args.m.id}, ${args.clientId},
      ${args.m.queueId ?? null}, ${args.m.seq},
      ${status}, ${applied.created_at}, ${keptFrom}, NULL
    WHERE NOT EXISTS (
      SELECT 1
        FROM sync_engine_known_mutations
       WHERE id IN (${join(months)})
         AND keys LIKE ${keyLike}
    )
    ON CONFLICT (id) DO NOTHING
    RETURNING id
  `);
  if (claimed.length > 0) return true;
  if (
    await isSettledMutation(
      args.txc,
      { id: args.m.id, clientId: args.clientId },
      nowMs
    )
  ) {
    return false;
  }
  const fallback = await args.txc.query(sql<{ id: string }>`
    INSERT INTO sync_engine_mutations_applied (
      id, mutation_id, client_id, queue_id, seq, status,
      created_at, updated_at, deleted_at
    )
    VALUES (
      ${applied.id}, ${args.m.id}, ${args.clientId},
      ${args.m.queueId ?? null}, ${args.m.seq},
      ${status}, ${applied.created_at}, ${keptFrom}, NULL
    )
    ON CONFLICT (id) DO NOTHING
    RETURNING id
  `);
  return fallback.length > 0;
}

export function startClaimInTxn(args: {
  readonly txc: Pick<SqlClient, 'query' | 'run'>;
  readonly deps: ReplayMutationDeps;
  readonly m: MutationRow;
  readonly hintAuth: ReplayAuth | undefined;
}): (auth: ReplayAuth) => Promise<boolean> {
  const settledAuth =
    args.deps.auth instanceof Promise ? undefined : args.deps.auth;
  const claimClientId =
    settledAuth?.deviceId ?? args.hintAuth?.deviceId ?? args.m.clientId;
  const claimP = claimAppliedInTxn({
    txc: args.txc,
    deps: args.deps,
    m: args.m,
    clientId: claimClientId,
  });
  void claimP.catch(() => undefined);
  return async (auth) => {
    const claimed = await claimP;
    if (claimClientId === auth.deviceId) return claimed;
    if (!claimed) {
      return claimAppliedInTxn({
        txc: args.txc,
        deps: { ...args.deps, auth },
        m: args.m,
        clientId: auth.deviceId,
      });
    }
    const alreadyKnown = await hasKnownMutationInMonths(
      args.txc,
      { id: args.m.id, clientId: auth.deviceId },
      args.deps.now()
    );
    if (alreadyKnown) {
      await args.txc.run(sql`
        DELETE FROM sync_engine_mutations_applied
        WHERE sync_engine_mutations_applied.id = ${mutationAppliedId(args.m.id)}
      `);
      return false;
    }
    await args.txc.run(sql`
      UPDATE sync_engine_mutations_applied
      SET client_id = ${auth.deviceId}
      WHERE id = ${mutationAppliedId(args.m.id)}
    `);
    return true;
  };
}
