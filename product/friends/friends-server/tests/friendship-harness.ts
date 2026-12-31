import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import type {
  MutationDb,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import {
  createAppModeration,
  SHIPPED_TEAM_RULES,
} from '@product/moderation-shared/policy';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const clientConfigFixture = defineTable({
  domain: 'client_config',
  name: 'client_config',
  columns: { value: 'json' },
});

export async function openFriendsDb(): Promise<SqlClient> {
  const db = SqlClientImplBunSqlite.openMemory();
  await reconcileSqliteSchema(
    db,
    registerTables([
      ...FRIENDS_TABLES,
      ...PROFILE_TABLES,
      ...BILLING_TABLES,
      clientConfigFixture,
      ...OUTBOX_TABLES,
    ])
  );
  return db;
}

type ValidationResult = { readonly issues?: unknown; readonly value?: unknown };

export type RunnableMutation = {
  readonly args: {
    readonly '~standard': {
      validate(value: unknown): ValidationResult | Promise<ValidationResult>;
    };
  };
  run(
    ctx: { readonly tx: MutationDb; readonly env: MutationEnv },
    args: unknown
  ): Promise<void>;
};

const managedIdSequences = new WeakMap<SqlClient, { next: number }>();

function nextManagedId(db: SqlClient): string {
  const sequence = managedIdSequences.get(db) ?? { next: 0 };
  managedIdSequences.set(db, sequence);
  sequence.next += 1;
  return `managed-${sequence.next}`;
}

export function signedInEnv(
  db: SqlClient,
  actorId: string,
  nowMs: number
): MutationEnv {
  return {
    contentRules: createAppModeration(SHIPPED_TEAM_RULES),
    actorId,
    deviceId: `${actorId}-device`,
    accountId: actorId,
    isAnon: false,
    now: () => new Date(nowMs),
    createId: () => nextManagedId(db),
  };
}

export async function applyMutation(args: {
  readonly db: SqlClient;
  readonly mutation: RunnableMutation;
  readonly actorId: string;
  readonly nowMs: number;
  readonly input: unknown;
  readonly server?: boolean;
}): Promise<string> {
  const mutation = args.mutation;
  const env = {
    ...signedInEnv(args.db, args.actorId, args.nowMs),
    ...(args.server ? { serverNow: () => new Date(args.nowMs) } : {}),
  };
  const parsed = await mutation.args['~standard'].validate(args.input);
  if (parsed.issues !== undefined) {
    throw new Error(`invalid args: ${JSON.stringify(parsed.issues)}`);
  }
  const { tx } = wrapMutationDb(args.db, env);
  try {
    await mutation.run({ tx, env }, parsed.value);
    return 'ok';
  } catch (error) {
    if (error instanceof MutationError) return error.code;
    throw error;
  }
}

export type FriendsSnapshot = {
  readonly friendships: readonly string[];
  readonly requests: readonly string[];
  readonly blocks: readonly string[];
};

type FriendshipRow = {
  readonly id: string;
  readonly user_low: string;
  readonly user_high: string;
};

export async function readSnapshot(db: SqlClient): Promise<FriendsSnapshot> {
  const friendships = await db.query(sql<FriendshipRow>`
    SELECT id, user_low, user_high FROM friends_friendships
    WHERE deleted_at IS NULL
  `);
  for (const row of friendships) {
    if (!(row.user_low < row.user_high)) {
      throw new Error(`non-canonical pair ${row.user_low}/${row.user_high}`);
    }
    if (row.id !== `${row.user_low}:${row.user_high}`) {
      throw new Error(`friendship id ${row.id} is not its pair key`);
    }
  }
  const requests = await db.query(
    sql<{
      readonly id: string;
      readonly from_user_id: string;
      readonly to_user_id: string;
      readonly status: string;
    }>`SELECT id, from_user_id, to_user_id, status FROM friends_requests`
  );
  const blocks = await db.query(sql<{
    readonly blocker_id: string;
    readonly blocked_id: string;
  }>`
    SELECT blocker_id, blocked_id FROM friends_blocks WHERE deleted_at IS NULL
  `);
  return {
    friendships: friendships.map((r) => r.id).sort(),
    requests: requests
      .map((r) => `${r.id} ${r.from_user_id}>${r.to_user_id} ${r.status}`)
      .sort(),
    blocks: blocks.map((r) => `${r.blocker_id}>${r.blocked_id}`).sort(),
  };
}
