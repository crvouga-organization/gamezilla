import { expect } from 'bun:test';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createEmulatesPostgresSqlClient } from '@platform/sql-client-postgres-server/impl-emulates-postgres';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { implementMutation } from '@platform/sync-engine-server/implement-mutation';
import {
  forgetSettledReceipts,
  RECEIPT_KEPT_MS,
} from '@platform/sync-engine-server/known-mutations';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import {
  contractBatchKey,
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
  WITHDRAWAL_PATH,
} from '@platform/sync-engine-shared/v2';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { confirmAccountDeletionMutation } from '@product/account-privacy-shared/confirm-account-deletion-mutation';
import { requestPersonalDataExportMutation } from '@product/account-privacy-shared/request-personal-data-export-mutation';
import { reconcileDeclaredPostgresSchemas } from '@product/app-shell-server/reconcile-declared-schemas';
import { loadBootGamePlugins } from '@product/app-shell-shared/boot-game-plugins';
import { startCheckout } from '@product/billing-shared/billing-operations';
import { acceptFriendRequestMutation } from '@product/friends-shared/accept-friend-request-mutation';
import { blockUserMutation } from '@product/friends-shared/block-user-mutation';
import { sendFriendRequestMutation } from '@product/friends-shared/send-friend-request-mutation';
import { unblockUserMutation } from '@product/friends-shared/unblock-user-mutation';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import { takeMultiplayerDeviceControlMutation } from '@product/game-matchmaking-shared/multiplayer-device-control';
import {
  declineMultiplayerRematchMutation,
  offerMultiplayerRematchMutation,
} from '@product/game-matchmaking-shared/multiplayer-rematch';
import { preparedOpponentSearchMutation } from '@product/game-matchmaking-shared/prepared-opponent-search';
import { resignMultiplayerMutation } from '@product/game-matchmaking-shared/quit-match-mutations';
import {
  stopFindingOpponentMutation,
  takeControlAndStopOpponentSearchMutation,
  withdrawPreparedOpponentSearchMutation,
} from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import { appendPuzzleInteractionMutation } from '@product/game-puzzle-shared/append-puzzle-interaction-mutation';
import { ratePuzzleAttemptMutation } from '@product/game-puzzle-shared/rate-puzzle-attempt-mutation';
import {
  completeGameLesson,
  resetGameLessonProgress,
} from '@product/game-session-app-module-shared/lesson-completions';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import { consumeQuotaMutation } from '@product/permissions-shared/consume-quota-mutation';
import { addSpaceUserMutation } from '@product/spaces-shared/add-space-user-mutation';
import { joinSpaceMutation } from '@product/spaces-shared/join-space-mutation';
import { leaveSpaceMutation } from '@product/spaces-shared/leave-space-mutation';

const START = Date.parse('2026-12-01T12:00:00.000Z');
export const DAY_MS = 86_400_000;
const CLOCK_SLACK_MS = 5 * 60_000;
export const ALICE = 'alice';
export const BOB = 'bob';
export const CLIENT_ID = 'phone-alice';
export const PUZZLE_ID = 'chess/p1';
export const PUZZLE_FEN = '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1';
export const PUZZLE_MOVES = 'e1e8';

const MUTATIONS = mutationRegistry([
  consumeQuotaMutation,
  appendPuzzleInteractionMutation,
  ratePuzzleAttemptMutation,
  findOpponentMutation,
  preparedOpponentSearchMutation,
  stopFindingOpponentMutation,
  takeControlAndStopOpponentSearchMutation,
  withdrawPreparedOpponentSearchMutation,
  offerMultiplayerRematchMutation,
  declineMultiplayerRematchMutation,
  resignMultiplayerMutation,
  takeMultiplayerDeviceControlMutation,
  blockUserMutation,
  unblockUserMutation,
  acceptFriendRequestMutation,
  sendFriendRequestMutation,
  confirmAccountDeletionMutation,
  requestPersonalDataExportMutation,
  addSpaceUserMutation,
  joinSpaceMutation,
  leaveSpaceMutation,
  completeGameLesson,
  resetGameLessonProgress,
  startCheckout,
]);

type Verdict = {
  readonly mutationId: string;
  readonly status: string;
  readonly code?: string;
};

type ReplayHarness = {
  db: SqlClient;
  nowMs: number;
  actorId: string;
  secondDevice: boolean;
  ids: number;
  app: ReturnType<typeof createSyncApp>;
  turnGames: Awaited<ReturnType<typeof loadBootGamePlugins>>['turnGames'];
};

const RESET_STATEMENTS = [
  sql`DELETE FROM sync_engine_mutations_applied`,
  sql`DELETE FROM sync_engine_known_mutations`,
  sql`DELETE FROM sync_engine_write_rejections`,
  sql`DELETE FROM sync_engine_observability_events`,
  sql`DELETE FROM sync_engine_operations`,
  sql`DELETE FROM sync_engine_operation_steps`,
  sql`DELETE FROM outbox_events`,
  sql`DELETE FROM permissions_quota_ledger`,
  sql`DELETE FROM chess_puzzle_rating_events`,
  sql`DELETE FROM chess_puzzle_profiles`,
  sql`DELETE FROM chess_puzzle_interactions`,
  sql`DELETE FROM chess_puzzles`,
  sql`DELETE FROM matchmaking_requests`,
  sql`DELETE FROM matchmaking_matched`,
  sql`DELETE FROM matchmaking_waiting`,
  sql`DELETE FROM matchmaking_owners`,
  sql`DELETE FROM chess_opponent_searches`,
  sql`DELETE FROM chess_multiplayer_commands`,
  sql`DELETE FROM chess_multiplayer_players`,
  sql`DELETE FROM chess_multiplayer_games`,
  sql`DELETE FROM chess_multiplayer_ratings`,
  sql`DELETE FROM chess_multiplayer_device_control`,
  sql`DELETE FROM friends_reports`,
  sql`DELETE FROM friends_blocks`,
  sql`DELETE FROM friends_friendships`,
  sql`DELETE FROM friends_requests`,
  sql`DELETE FROM profile`,
  sql`DELETE FROM profile_deletion_receipts`,
  sql`DELETE FROM profile_account_privacy`,
  sql`DELETE FROM spaces_open_sessions`,
  sql`DELETE FROM spaces_users`,
  sql`DELETE FROM spaces`,
  sql`DELETE FROM game_lesson_completions`,
  sql`DELETE FROM auth_devices`,
  sql`DELETE FROM auth_users`,
] as const;

function parseVerdict(body: unknown): Verdict {
  if (
    typeof body !== 'object' ||
    body === null ||
    !('verdicts' in body) ||
    !Array.isArray(body.verdicts) ||
    body.verdicts.length !== 1
  ) {
    throw new Error(`Unexpected response body: ${JSON.stringify(body)}`);
  }
  return parseEntry(body.verdicts[0]);
}

function parseEntry(entry: unknown): Verdict {
  if (
    typeof entry !== 'object' ||
    entry === null ||
    !('mutationId' in entry) ||
    !('status' in entry) ||
    typeof entry.mutationId !== 'string' ||
    typeof entry.status !== 'string'
  ) {
    throw new Error(`Unexpected verdict: ${JSON.stringify(entry)}`);
  }
  return {
    mutationId: entry.mutationId,
    status: entry.status,
    ...('code' in entry && typeof entry.code === 'string'
      ? { code: entry.code }
      : {}),
  };
}

async function replayDatabase() {
  const dbScope = appPostgresDbScope();
  const { sqlClient: db } = createEmulatesPostgresSqlClient({
    seed: 11,
    dbScope,
  });
  const ports = createHarnessAdapters({ seed: 11, startMs: START });
  await reconcileDeclaredPostgresSchemas({
    sqlClient: db,
    dbScope,
    logger: createNoopLogger(),
    clock: ports.clock,
    skipAdvisoryLock: true,
    skipIndexReconcile: true,
  });
  return db;
}

export async function openReplayHarness() {
  const db = await replayDatabase();
  const loaded = await loadBootGamePlugins();
  const state: ReplayHarness = {
    db,
    nowMs: START,
    actorId: ALICE,
    secondDevice: false,
    ids: 0,
    turnGames: loaded.turnGames,
    app: createSyncApp({
      resolveAuth: async () => ({
        actorId: state.actorId,
        deviceId: state.secondDevice
          ? `other-${state.actorId}`
          : `dev-${state.actorId}`,
        accountId: state.actorId,
        isAnon: false,
      }),
      getSql: () => db,
      queries: {},
      mutations: MUTATIONS,
      executors: {
        startCheckout: implementMutation(startCheckout, {
          execute: async () => ({ provider: 'stub' }),
        }),
      },
      turnGames: loaded.turnGames,
      now: () => state.nowMs,
      createId: () => `gen-${++state.ids}`,
    }),
  };
  return {
    state,
    send: (args: {
      readonly id: string;
      readonly name: string;
      readonly payload: Readonly<Record<string, unknown>>;
      readonly actorId?: string;
      readonly createdAtMs?: number;
      readonly clientId?: string;
      readonly seq?: number;
      readonly independent?: true;
    }) => sendMutation(state, args),
    pruneReceipts: (waitMs = RECEIPT_KEPT_MS + 1) =>
      pruneAllReceipts(state, waitMs),
    replayForged: (args: {
      readonly id: string;
      readonly name: string;
      readonly payload: Readonly<Record<string, unknown>>;
      readonly actorId?: string;
      readonly clientId?: string;
    }) => replayWithForgedCreatedAt(state, args),
    countRows: (table: CountableTable) => countTableRows(state.db, table),
    reset: () => resetHarness(state),
  };
}

async function sendMutation(
  state: ReplayHarness,
  args: {
    readonly id: string;
    readonly name: string;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly actorId?: string;
    readonly createdAtMs?: number;
    readonly clientId?: string;
    readonly seq?: number;
    readonly independent?: true;
  }
): Promise<Verdict> {
  state.actorId = args.actorId ?? ALICE;
  const independent = args.independent === true;
  const path = independent ? WITHDRAWAL_PATH : '/mutations';
  const response = await state.app.request(`http://example.test${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      [contractBatchKey('mutations', [args])]: [
        {
          id: args.id,
          ...(independent ? { queueId: args.id } : {}),
          name: args.name,
          args: JSON.stringify(args.payload),
          clientId: args.clientId ?? CLIENT_ID,
          seq: args.seq ?? 1,
          createdAt: new Date(args.createdAtMs ?? state.nowMs).toISOString(),
          originTraceparent: null,
        },
      ],
    }),
  });
  expect(response.status).toBe(200);
  return parseVerdict(await response.json());
}

async function pruneAllReceipts(
  state: ReplayHarness,
  waitMs: number
): Promise<void> {
  state.nowMs += waitMs;
  for (let i = 0; i < 4; i += 1) {
    const removed = await forgetSettledReceipts(state.db, {
      nowMs: state.nowMs,
      limit: 50,
    });
    if (removed < 50) break;
  }
  const receipts = await state.db.query(
    sql<{ id: string }>`SELECT id FROM sync_engine_mutations_applied`
  );
  expect(receipts).toEqual([]);
}

async function replayWithForgedCreatedAt(
  state: ReplayHarness,
  args: {
    readonly id: string;
    readonly name: string;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly actorId?: string;
    readonly clientId?: string;
  }
): Promise<void> {
  try {
    for (const secondDevice of [true, false]) {
      state.secondDevice = secondDevice;
      for (const offsetMs of [0, CLOCK_SLACK_MS]) {
        const verdict = await sendMutation(state, {
          ...args,
          createdAtMs: state.nowMs + offsetMs,
        });
        expect(verdict.status).toBe('applied');
      }
    }
  } finally {
    state.secondDevice = false;
  }
}

const rowCounts = {
  permissions_quota_ledger: sql<{
    n: string;
  }>`SELECT COUNT(*)::text AS n FROM permissions_quota_ledger`,
  outbox_events: sql<{
    n: string;
  }>`SELECT COUNT(*)::text AS n FROM outbox_events`,
  chess_puzzle_rating_events: sql<{
    n: string;
  }>`SELECT COUNT(*)::text AS n FROM chess_puzzle_rating_events`,
  matchmaking_waiting: sql<{
    n: string;
  }>`SELECT COUNT(*)::text AS n FROM matchmaking_waiting`,
  friends_friendships: sql<{
    n: string;
  }>`SELECT COUNT(*)::text AS n FROM friends_friendships`,
  friends_requests: sql<{
    n: string;
  }>`SELECT COUNT(*)::text AS n FROM friends_requests`,
  sync_engine_operations: sql<{
    n: string;
  }>`SELECT COUNT(*)::text AS n FROM sync_engine_operations`,
};
type CountableTable = keyof typeof rowCounts;

async function countTableRows(
  db: SqlClient,
  table: CountableTable
): Promise<number> {
  const [row] = await db.query(rowCounts[table]);
  return Number(row?.n ?? 0);
}

async function resetHarness(state: ReplayHarness): Promise<void> {
  for (const statement of RESET_STATEMENTS) {
    await state.db.run(statement);
  }
  state.nowMs = START;
  state.actorId = ALICE;
  state.ids = 0;
  const now = new Date(state.nowMs).toISOString();
  for (const id of [ALICE, BOB]) {
    await state.db.run(sql`
      INSERT INTO auth_users (id, is_anon, created_at, updated_at)
      VALUES (${id}, ${false}, ${now}, ${now})
    `);
    await state.db.run(sql`
      INSERT INTO auth_devices (id, user_id, created_at, updated_at)
      VALUES (${`dev-${id}`}, ${id}, ${now}, ${now})
    `);
    await state.db.run(sql`
      INSERT INTO profile (id, username, username_norm, created_at, updated_at)
      VALUES (${id}, ${id}, ${id}, ${now}, ${now})
    `);
  }
}
