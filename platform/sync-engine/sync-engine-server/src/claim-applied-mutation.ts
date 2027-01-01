import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import { managedInsertColumns } from '@platform/sync-engine-shared/managed-columns';
import { mutationAppliedId } from '@platform/sync-engine-shared/tables';
import {
  isSettledMutation,
  knownBucketsFromSql,
  knownKeyLikePattern,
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

function resolvedAccountId(
  explicit: string | null | undefined,
  auth: ReplayMutationDeps['auth']
): string | null {
  if (explicit !== undefined) return explicit;
  return auth instanceof Promise ? null : auth.accountId;
}

async function hasKnownMutationInMonths(
  db: Pick<SqlClient, 'query'>,
  mutation: Pick<MutationRow, 'id' | 'clientId'> & {
    readonly accountId?: string | null;
  },
  nowMs: number
): Promise<boolean> {
  const knownFrom = knownBucketsFromSql(
    mutation.clientId,
    mutation.accountId,
    nowMs
  );
  const rows = await db.query(sql<{ keys: string }>`
    SELECT k.keys
      FROM ${knownFrom}
     WHERE k.keys LIKE ${knownKeyLikePattern(mutation.id)}
  `);
  const key = sha256Hex(mutation.id).slice(0, KEY_LENGTH);
  return rows.some(({ keys }) => holdsAlignedKey(keys, key));
}

export async function claimAppliedInTxn(args: {
  readonly txc: Pick<SqlClient, 'query' | 'run'>;
  readonly deps: Pick<ReplayMutationDeps, 'now' | 'createId' | 'auth'>;
  readonly m: MutationRow;
  readonly clientId: string;
  readonly accountId?: string | null;
  readonly status?: 'applied' | 'rejected';
}): Promise<boolean> {
  const { now, createId } = args.deps;
  const nowMs = now();
  const id = mutationAppliedId(args.m.id);
  const applied = managedInsertColumns(createId, now, id);
  const keptFrom = receiptKeptFrom(args.m.createdAt, nowMs);
  const status = args.status === 'rejected' ? sql`'rejected'` : sql`'applied'`;
  const accountId = resolvedAccountId(args.accountId, args.deps.auth);
  const knownFrom = knownBucketsFromSql(args.clientId, accountId, nowMs);
  const keyLike = knownKeyLikePattern(args.m.id);
  const claimed = await args.txc.query(sql<{ ok: number }>`
    INSERT INTO sync_engine_mutations_applied (
      id, mutation_id, client_id, account_id, queue_id, seq, status,
      created_at, updated_at, deleted_at
    )
    SELECT
      ${applied.id}, ${args.m.id}, ${args.clientId}, ${accountId},
      ${args.m.queueId ?? null}, ${args.m.seq},
      ${status}, ${applied.created_at}, ${keptFrom}, NULL
    WHERE NOT EXISTS (
      SELECT 1
        FROM ${knownFrom}
       WHERE k.keys LIKE ${keyLike}
    )
    ON CONFLICT (id) DO NOTHING
    RETURNING 1 AS ok
  `);
  if (claimed.length > 0) return true;
  if (
    await isSettledMutation(
      args.txc,
      { id: args.m.id, clientId: args.clientId, accountId },
      nowMs
    )
  ) {
    return false;
  }
  const fallback = await args.txc.query(sql<{ ok: number }>`
    INSERT INTO sync_engine_mutations_applied (
      id, mutation_id, client_id, account_id, queue_id, seq, status,
      created_at, updated_at, deleted_at
    )
    VALUES (
      ${applied.id}, ${args.m.id}, ${args.clientId}, ${accountId},
      ${args.m.queueId ?? null}, ${args.m.seq},
      ${status}, ${applied.created_at}, ${keptFrom}, NULL
    )
    ON CONFLICT (id) DO NOTHING
    RETURNING 1 AS ok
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
  const identity = settledAuth ?? args.hintAuth;
  const claimVerified = (auth: ReplayAuth) =>
    claimAppliedInTxn({
      txc: args.txc,
      deps: { ...args.deps, auth },
      m: args.m,
      clientId: auth.deviceId,
      accountId: auth.accountId,
    });
  if (identity === undefined) return claimVerified;
  const claimClientId = identity.deviceId;
  const claimAccountId = identity.accountId;
  const claimP = claimAppliedInTxn({
    txc: args.txc,
    deps: args.deps,
    m: args.m,
    clientId: claimClientId,
    accountId: claimAccountId,
  });
  void claimP.catch(() => undefined);
  return async (auth) => {
    const claimed = await claimP;
    if (claimClientId === auth.deviceId && claimAccountId === auth.accountId)
      return claimed;
    if (!claimed) return claimVerified(auth);
    const alreadyKnown = await hasKnownMutationInMonths(
      args.txc,
      { id: args.m.id, clientId: auth.deviceId, accountId: auth.accountId },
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
        SET client_id = ${auth.deviceId}, account_id = ${auth.accountId}
        WHERE id = ${mutationAppliedId(args.m.id)}
      `);
    return true;
  };
}
