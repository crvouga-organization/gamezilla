import { assert } from '@platform/assert-shared/singleton';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { bulk } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import {
  topicMapCtxFromEnv,
  topicsFromWriteCapture,
} from '@platform/sync-engine-shared/topic-map';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { deviceMutationEnv } from '@product/auth-shared/device-mutation-env';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import { PERMISSIONS_TOPIC_MAP } from '@product/permissions-shared/queries';
import {
  requireVirtualTime,
  sleepThroughTime,
} from '@product/test-world-harness/actions';
import {
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  actorLocalSql,
  playerIdOf,
} from '@product/test-world-harness/identity';
import type { TurnHarnessGame } from './harness-game';
import { turnHarnessGameOf } from './harness-game-of';
import { openPuzzleLink, puzzleLinkTo } from './puzzle-link';
import { knownPuzzlesOf, theKnownPuzzle } from './puzzle-moves';
import { readPuzzleOnBoard, readPuzzleProbe } from './puzzle-probe';
import { openPuzzleFeed } from './puzzle-screen';

const PUZZLE_START_QUOTA = ACTION.puzzleRatedSolve;

const DAY_MS = 86_400_000;
const WAIT_MS = 20_000;
const POLL_MS = 100;
const SCREEN_FOLLOWS_WITHIN_MS = 1_000;

export type PuzzleStartLedgerRow = {
  readonly id: string;
  readonly owner_id: string;
  readonly idempotency_key: string;
  readonly consumed_at: string;
};

function localSql(s: ProductHarness, actorId: string): SqlTx {
  const db = actorLocalSql(s, actorId);
  if (db === null) throw new Error(`${actorId} has no device database`);
  return db;
}

export function readLocalPuzzleStartLedger(
  s: ProductHarness,
  actorId: string
): Promise<PuzzleStartLedgerRow[]> {
  return localSql(s, actorId).query(sql<PuzzleStartLedgerRow>`
    SELECT id, owner_id, idempotency_key, consumed_at
    FROM permissions_quota_ledger
    WHERE quota = ${PUZZLE_START_QUOTA} AND deleted_at IS NULL
    ORDER BY consumed_at ASC, id ASC
  `);
}

export function readLocalPuzzleRatings(
  s: ProductHarness,
  actorId: string
): Promise<{ readonly puzzle_id: string }[]> {
  return localSql(s, actorId).query(sql<{ readonly puzzle_id: string }>`
    SELECT puzzle_id FROM chess_puzzle_rating_events
    WHERE deleted_at IS NULL
    ORDER BY id ASC
  `);
}

function unnamedKnownPuzzleId(game: TurnHarnessGame): string | null {
  const named = theKnownPuzzle(game).record.id;
  return (
    knownPuzzlesOf(game).find((fixture) => fixture.record.id !== named)?.record
      .id ?? null
  );
}

export const startUnnamedPuzzle = scenarioAction({
  name: 'startUnnamedPuzzle',
  act: async (
    s,
    actorId: string,
    gameId: string,
    allowance: 'limited' | 'unlimited' = 'limited'
  ) => {
    const puzzleId = unnamedKnownPuzzleId(turnHarnessGameOf(s, gameId));
    if (puzzleId === null) {
      await Promise.resolve(openPuzzleFeed.act(s, actorId, gameId));
      return;
    }
    await Promise.resolve(
      openPuzzleLink.act(s, actorId, puzzleLinkTo(puzzleId))
    );
    await pollUntil(
      s,
      async () =>
        (await readPuzzleOnBoard(s, actorId)) === puzzleId &&
        (await readPuzzleProbe(s, actorId))?.interactive === true &&
        (allowance === 'unlimited' ||
          (await readLocalPuzzleStartLedger(s, actorId)).length > 0)
          ? true
          : null,
      {
        maxMs: WAIT_MS,
        stepMs: POLL_MS,
        description:
          allowance === 'limited'
            ? `${puzzleId} on the board, its start charged`
            : `${puzzleId} on the board`,
      }
    );
  },
});

export const useUpPuzzleStartsToday = scenarioAction({
  name: 'useUpPuzzleStartsToday',
  act: async (s, actorId: string, allowance: number) => {
    const device = localSql(s, actorId);
    const existing = await readLocalPuzzleStartLedger(s, actorId);
    const ownerId = existing[0]?.owner_id ?? (await playerIdOf(s, actorId));
    if (ownerId === null) {
      throw new Error(`${actorId} has no player identity`);
    }
    const first = existing[0] ?? {
      id: 'quota-anchor',
      owner_id: ownerId,
      idempotency_key: `${PUZZLE_START_QUOTA}:anchor`,
      consumed_at: new Date(s.harness.clock.now()).toISOString(),
    };
    const count = Math.max(0, allowance - existing.length);
    const env = deviceMutationEnv(
      first.owner_id,
      await s.harness.client(actorId)
    );
    const server = s.harness.serverSql.sqlClient;
    const capture = await server.transaction(async (tx) => {
      const wrapped = wrapMutationDb(tx, env);
      await writeEarlierStarts(wrapped.tx, first, count);
      return wrapped.getCapture();
    });
    await writeEarlierStarts(device, first, count);
    const pubsub = s.harness.server.events;
    if (pubsub === null) throw new Error('Puzzle quota fixture needs pubsub');
    await notifyChannels({
      pubsub,
      sql: s.harness.serverSql.sqlClient,
      topics: await topicsFromWriteCapture({
        topicMap: PERMISSIONS_TOPIC_MAP,
        capture,
        ctx: topicMapCtxFromEnv(env),
      }),
      tables: capture.tables,
      now: s.harness.clock.now,
      label: 'puzzle-quota-fixture',
    });
  },
});

async function writeEarlierStarts(
  db: SqlTx,
  first: PuzzleStartLedgerRow,
  requested: number
): Promise<void> {
  const count = Math.max(0, requested);
  assert.nonNegativeInteger(
    count,
    'earlier puzzle start count must be non-negative'
  );
  const rows = Array.from({ length: count }, (_, i) => [
    `quota-fixture-${String(i)}`,
    first.owner_id,
    PUZZLE_START_QUOTA,
    `${PUZZLE_START_QUOTA}:fixture-${String(i)}`,
    1,
    first.consumed_at,
    'fixture',
    first.consumed_at,
    first.consumed_at,
    null,
  ]);
  await runSqlChunks(rows, 50, async (chunk) => {
    await db.run(sql`
      INSERT INTO permissions_quota_ledger (
        id, owner_id, quota, idempotency_key, amount, consumed_at,
        policy_version, created_at, updated_at, deleted_at
      ) VALUES ${bulk(chunk.map((row) => [row[0], row[1], row[2], row[3], row[4], row[5], row[6], row[7], row[8], row[9]]))}
    `);
  });
}

function readMsUntilNextUtcDay(s: ProductHarness): number {
  const now = s.harness.clock.now();
  return DAY_MS - (now % DAY_MS);
}

export const sleepUntilNextUtcDay = scenarioAction({
  name: 'sleepUntilNextUtcDay',
  act: async (s) => {
    requireVirtualTime(s);
    await s.session.advanceTime(0);
    await sleepThroughTime(s, readMsUntilNextUtcDay(s));
    await s.session.advanceTime(SCREEN_FOLLOWS_WITHIN_MS);
  },
});

export const PUZZLE_ALLOWANCE_ACTIONS = [sleepUntilNextUtcDay];
