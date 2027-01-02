import { assert } from '@platform/assert-shared/singleton';
import { boundedAttemptsAsync } from '@platform/async-shared/bounded-iteration';
import type { Clock } from '@platform/clock-shared/types';
import { createLogger } from '@platform/logger-shared/logger';
import { REQUESTS_KEPT_MS } from '@platform/matchmaking-sql-shared/earlier-searches';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { pruneSettledOutbox } from '@platform/outbox-shared/prune-settled';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { PRUNE_BLOB_BATCH } from '@platform/sync-engine-results-shared/storage-limits';
import {
  forgetOldestMonths,
  forgetSettledReceipts,
} from '@platform/sync-engine-server/known-mutations';
import { createObjectStoreBlobStore } from '@platform/sync-engine-server/object-store-blob-store';
import { pruneBlobs } from '@platform/sync-engine-server/prune-blobs';
import { pruneObservabilityEvents } from '@platform/sync-engine-server/prune-observability-events';
import { USED_ALLOWANCE_KEPT_MS } from '@product/permissions-shared/ledger-time';
import {
  type EphemeralPartitionTableName,
  maintainEphemeralPartitionsForMinute,
} from './ephemeral-partitions';
import { isMissingTable } from './missing-table';
import { ROOM_TICKET_LIFETIME_MS } from './room-ticket';

const MINUTE_MS = 60_000;
export const PRUNE_EVERY_MINUTES = 10;
const BOOKKEEPING_AT_MINUTE = 0;
const ROOM_TICKETS_AT_MINUTE = 2;
const SAVED_CHANGES_AT_MINUTE = 5;
const EXPIRY_AT_MINUTE = 7;
const EXPORT_RETENTION_MS = 7 * 86_400_000;
const PRUNE_BATCH = 25;
const PRUNE_BATCHES_PER_ROUND = 4_000;

type HistoryArgs = {
  readonly db: SqlClient;
  readonly clock: Pick<Clock, 'now'>;
  readonly reconcileSinceMs: number;
  readonly shouldYield: () => boolean;
  readonly objectStore?: ObjectStore;
};

type History = {
  readonly name: string;
  readonly atMinute: number;
  readonly partitionTable?: EphemeralPartitionTableName;
  readonly prune: (nowMs: number, limit: number) => Promise<number>;
};

export async function retirePlayerReports(db: SqlClient, nowMs: number) {
  const cutoff = new Date(nowMs - 7 * 86400000).toISOString();
  const expired = sql`friends_reports.created_at <= ${cutoff} AND (friends_reports.reviewed_at IS NULL OR friends_reports.reviewed_at <= ${cutoff})`;
  try {
    await db.run(sql`DELETE FROM friends_reports WHERE friends_reports.id IN
 (SELECT friends_reports.id FROM friends_reports WHERE ${expired} ORDER BY friends_reports.created_at,friends_reports.id LIMIT 200)
 AND ${expired}`);
  } catch (error: unknown) {
    if (!isMissingTable(error)) throw error;
  }
}

async function pruneUsedAllowances(
  db: Pick<SqlClient, 'query'>,
  nowMs: number,
  limit: number
): Promise<number> {
  assert.positiveInteger(limit, 'allowance prune limit must be positive');
  const cutoff = new Date(nowMs - USED_ALLOWANCE_KEPT_MS).toISOString();
  const pruned = await db.query(sql<{ id: string }>`
    DELETE FROM permissions_quota_ledger
     WHERE permissions_quota_ledger.id IN (
       SELECT l.id
         FROM permissions_quota_ledger AS l
        WHERE l.consumed_at <= ${cutoff}
        ORDER BY l.consumed_at, l.id
        LIMIT ${limit}
     )
    RETURNING permissions_quota_ledger.id
  `);
  return pruned.length;
}

export async function pruneExpiredSearchPreparations(
  db: Pick<SqlClient, 'query'>,
  nowMs: number,
  limit: number
): Promise<number> {
  assert.positiveInteger(
    limit,
    'search preparation prune limit must be positive'
  );
  const cutoff = new Date(nowMs - REQUESTS_KEPT_MS).toISOString();
  const pruned = await db.query(sql<{ ok: number }>`
    DELETE FROM matchmaking_requests
     WHERE matchmaking_requests.id IN (
       SELECT r.id
         FROM matchmaking_requests AS r
        WHERE r.kind = 'prepare' AND r.created_at < ${cutoff}
        ORDER BY r.created_at, r.owner_id, r.request_id
        LIMIT ${limit}
     )
    RETURNING 1 AS ok
  `);
  return pruned.length;
}

export async function pruneExpiredSearchWithdrawals(
  db: Pick<SqlClient, 'query'>,
  nowMs: number,
  withdrawalLimit: number
): Promise<number> {
  assert.positiveInteger(
    withdrawalLimit,
    'withdrawal prune limit must be positive'
  );
  const cutoff = new Date(nowMs - REQUESTS_KEPT_MS).toISOString();
  const tombstone = JSON.stringify({
    outcome: 'unavailable',
    participantId: null,
  });
  const pruned = await db.query(sql<{ kind: string }>`
    DELETE FROM matchmaking_requests
     WHERE matchmaking_requests.id IN (
       WITH expired AS (
         SELECT w.id, w.owner_id, w.created_at, w.result
           FROM matchmaking_requests AS w
          WHERE w.kind = 'withdraw' AND w.created_at < ${cutoff}
          ORDER BY w.created_at, w.owner_id, w.request_id
          LIMIT ${withdrawalLimit}
       )
       SELECT e.id FROM expired AS e
       UNION ALL
       SELECT b.id FROM expired AS e
         LEFT JOIN matchmaking_requests AS b
           ON b.id = json_extract(CAST(e.result AS text), '$.searchId')
          AND b.owner_id = e.owner_id AND b.created_at = e.created_at
          AND b.kind = 'begin' AND b.result = ${tombstone}
     )
    RETURNING matchmaking_requests.kind
  `);
  return pruned.filter(({ kind }) => kind === 'withdraw').length;
}

export async function pruneExpiredExports(
  db: Pick<SqlClient, 'query'>,
  nowMs: number,
  limit: number
): Promise<number> {
  assert.positiveInteger(limit, 'export prune limit must be positive');
  const cutoff = new Date(nowMs - EXPORT_RETENTION_MS).toISOString();
  const pruned = await db.query(sql<{ id: string }>`
    UPDATE profile_account_privacy
       SET export_status = ${'Expired'},
           export_detail = ${null},
           export_summary = ${null}
     WHERE profile_account_privacy.id IN (
       SELECT p.id
         FROM profile_account_privacy AS p
        WHERE p.export_status = ${'Ready'}
          AND p.ready_at <= ${cutoff}
        ORDER BY p.ready_at, p.id
        LIMIT ${limit}
     )
       AND profile_account_privacy.export_status = ${'Ready'}
       AND profile_account_privacy.ready_at <= ${cutoff}
    RETURNING profile_account_privacy.id
  `);
  return pruned.length;
}

export async function pruneExpiredIssuedRoomTickets(
  db: Pick<SqlClient, 'query'>,
  nowMs: number,
  limit: number
): Promise<number> {
  assert.positiveInteger(
    limit,
    'issued room ticket prune limit must be positive'
  );
  const cutoff = new Date(nowMs - ROOM_TICKET_LIFETIME_MS).toISOString();
  const pruned = await db.query(sql<{ id: string }>`
    DELETE FROM auth_issued_room_tickets
     WHERE auth_issued_room_tickets.id IN (
       SELECT t.id
         FROM auth_issued_room_tickets AS t
        WHERE t.expires_at <= ${cutoff}
        ORDER BY t.expires_at, t.id
        LIMIT ${limit}
     )
       AND auth_issued_room_tickets.expires_at <= ${cutoff}
    RETURNING auth_issued_room_tickets.id
  `);
  return pruned.length;
}

export async function pruneExpiredConsumedRoomTickets(
  db: Pick<SqlClient, 'query'>,
  nowMs: number,
  limit: number
): Promise<number> {
  assert.positiveInteger(
    limit,
    'consumed room ticket prune limit must be positive'
  );
  const cutoff = new Date(nowMs - ROOM_TICKET_LIFETIME_MS).toISOString();
  const pruned = await db.query(sql<{ id: string }>`
    DELETE FROM auth_consumed_room_tickets
     WHERE auth_consumed_room_tickets.id IN (
       SELECT t.id
         FROM auth_consumed_room_tickets AS t
        WHERE t.expires_at <= ${cutoff}
        ORDER BY t.expires_at, t.id
        LIMIT ${limit}
     )
       AND auth_consumed_room_tickets.expires_at <= ${cutoff}
    RETURNING auth_consumed_room_tickets.id
  `);
  return pruned.length;
}

async function pruneStoredBlobs(
  db: SqlClient,
  objectStore: ObjectStore,
  nowMs: number,
  limit: number
): Promise<number> {
  const pruned = await pruneBlobs({
    db,
    store: createObjectStoreBlobStore(objectStore),
    now: () => nowMs,
  });
  return pruned === PRUNE_BLOB_BATCH ? limit : pruned;
}

function expiryHistories(
  db: SqlClient,
  objectStore: ObjectStore | undefined
): History[] {
  return [
    {
      name: 'issued room tickets',
      atMinute: ROOM_TICKETS_AT_MINUTE,
      partitionTable: 'auth_issued_room_tickets',
      prune: (nowMs, limit) => pruneExpiredIssuedRoomTickets(db, nowMs, limit),
    },
    {
      name: 'consumed room tickets',
      atMinute: ROOM_TICKETS_AT_MINUTE,
      partitionTable: 'auth_consumed_room_tickets',
      prune: (nowMs, limit) =>
        pruneExpiredConsumedRoomTickets(db, nowMs, limit),
    },
    ...(objectStore === undefined
      ? []
      : [
          {
            name: 'stored blobs',
            atMinute: EXPIRY_AT_MINUTE,
            prune: (nowMs: number, limit: number) =>
              pruneStoredBlobs(db, objectStore, nowMs, limit),
          },
        ]),
    {
      name: 'expired personal data exports',
      atMinute: EXPIRY_AT_MINUTE,
      prune: (nowMs, limit) => pruneExpiredExports(db, nowMs, limit),
    },
    {
      name: 'search preparations',
      atMinute: EXPIRY_AT_MINUTE,
      prune: (nowMs, limit) => pruneExpiredSearchPreparations(db, nowMs, limit),
    },
    {
      name: 'search withdrawals',
      atMinute: EXPIRY_AT_MINUTE,
      prune: async (nowMs, limit) => {
        const pairs = Math.floor(limit / 2);
        const count = await pruneExpiredSearchWithdrawals(db, nowMs, pairs);
        return count === pairs ? limit : count;
      },
    },
  ];
}

function historiesOf({
  db,
  reconcileSinceMs,
  objectStore,
}: HistoryArgs): History[] {
  return [
    {
      name: 'player reports',
      atMinute: BOOKKEEPING_AT_MINUTE,
      prune: async (nowMs) => {
        await retirePlayerReports(db, nowMs);
        return 0;
      },
    },
    {
      name: 'delivered work',
      atMinute: BOOKKEEPING_AT_MINUTE,
      partitionTable: 'outbox_events',
      prune: (nowMs, limit) =>
        pruneSettledOutbox(db, {
          nowMs,
          reconciledMs: reconcileSinceMs,
          limit,
        }),
    },
    {
      name: 'investigation trail',
      atMinute: BOOKKEEPING_AT_MINUTE,
      partitionTable: 'sync_engine_observability_events',
      prune: (nowMs, limit) => pruneObservabilityEvents(db, { nowMs, limit }),
    },
    {
      name: 'receipts of saved changes',
      atMinute: SAVED_CHANGES_AT_MINUTE,
      prune: (nowMs, limit) => forgetSettledReceipts(db, { nowMs, limit }),
    },
    {
      name: 'marks of saved changes',
      atMinute: SAVED_CHANGES_AT_MINUTE,
      partitionTable: 'sync_engine_known_mutations',
      prune: (nowMs, limit) => forgetOldestMonths(db, { nowMs, limit }),
    },
    {
      name: 'used allowances',
      atMinute: SAVED_CHANGES_AT_MINUTE,
      prune: (nowMs, limit) => pruneUsedAllowances(db, nowMs, limit),
    },
    ...expiryHistories(db, objectStore),
  ];
}

export class HistoryPruner {
  private readonly startedMs: number;
  private readonly minute: number;
  private readonly waiting: History[];
  private readonly batches = new Map<string, number>();
  private partitionsMaintained = false;

  constructor(private readonly args: HistoryArgs) {
    this.startedMs = args.clock.now();
    assert.number(this.startedMs, 'pruning starts at a known time');
    this.minute = Math.floor(this.startedMs / MINUTE_MS) % PRUNE_EVERY_MINUTES;
    this.waiting = historiesOf(args).filter(
      ({ atMinute }) => atMinute === this.minute
    );
  }

  async workUntil(untilMs: number): Promise<void> {
    assert.number(untilMs, 'pruning needs a time to stop at');
    if (this.waiting.length === 0) return;
    if (this.args.clock.now() >= untilMs || this.args.shouldYield()) return;
    await this.maintainPartitionsOnce();
    const batchesLeft = this.waiting.length * PRUNE_BATCHES_PER_ROUND;
    await boundedAttemptsAsync(batchesLeft + 1, async () => {
      if (this.args.clock.now() >= untilMs || this.args.shouldYield())
        return true;
      const history = this.waiting.shift();
      if (history === undefined) return true;
      if (await this.hasMoreAfterBatch(history)) this.waiting.push(history);
      return undefined;
    });
  }

  private async maintainPartitionsOnce(): Promise<void> {
    if (this.partitionsMaintained) return;
    assert.inRange(
      this.minute,
      0,
      PRUNE_EVERY_MINUTES - 1,
      'partition maintenance minute must lie within the pruning cycle'
    );
    this.partitionsMaintained = true;
    if (!this.waiting.some((history) => history.partitionTable !== undefined)) {
      return;
    }
    const logger = createLogger({
      name: 'history-retention',
      now: this.args.clock.now,
    });
    try {
      const { partitionedTables } = await maintainEphemeralPartitionsForMinute({
        db: this.args.db,
        minute: this.minute,
        nowMs: this.startedMs,
        reconcileSinceMs: this.args.reconcileSinceMs,
        logger,
      });
      if (partitionedTables.size === 0) return;
      for (let i = this.waiting.length - 1; i >= 0; i -= 1) {
        const table = this.waiting[i]?.partitionTable;
        if (table !== undefined && partitionedTables.has(table)) {
          this.waiting.splice(i, 1);
        }
      }
    } catch (error: unknown) {
      if (!isMissingTable(error)) {
        logger.error('monthly partition maintenance failed', {
          minute: this.minute,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  private async hasMoreAfterBatch(history: History): Promise<boolean> {
    const batch = (this.batches.get(history.name) ?? 0) + 1;
    assert.ok(
      batch <= PRUNE_BATCHES_PER_ROUND,
      'a round prunes a bounded number of batches'
    );
    this.batches.set(history.name, batch);
    try {
      const pruned = await history.prune(this.startedMs, PRUNE_BATCH);
      return pruned === PRUNE_BATCH && batch < PRUNE_BATCHES_PER_ROUND;
    } catch (error: unknown) {
      if (!isMissingTable(error))
        createLogger({
          name: 'history-retention',
          now: this.args.clock.now,
        }).error('expired history could not be pruned', {
          history: history.name,
          error: error instanceof Error ? error.message : String(error),
        });
      return false;
    }
  }
}
