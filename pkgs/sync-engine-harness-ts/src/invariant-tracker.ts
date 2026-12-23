import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

import {
  compareCheckpoint,
  isLegacyWallClockCheckpoint,
} from '@pkgs/sync-engine-shared-ts/push-applied';
import type { TigerInvariant } from '@pkgs/sync-engine-shared-ts/tiger-invariants';

export type InvariantViolation = {
  readonly invariant: TigerInvariant | 'convergence';
  readonly detail: string;
};

export type Listener = {
  readonly engine: object;
  readonly joined: number;
  readonly topics: readonly string[];
};

type Mark = { readonly storage: number; readonly reached: string };

type DbTracker = {
  readonly pushSeqByTopic: Map<string, Mark>;
  readonly checkpointByScope: Map<string, Mark>;
  listeners: readonly Listener[];
};

const trackers = new WeakMap<object, DbTracker>();

function trackerFor(db: object): DbTracker {
  const existing = trackers.get(db);
  if (existing !== undefined) return existing;
  const created: DbTracker = {
    pushSeqByTopic: new Map(),
    checkpointByScope: new Map(),
    listeners: [],
  };
  trackers.set(db, created);
  return created;
}

function mayHaveDropped(
  topic: string,
  { engine, joined, topics }: Listener,
  before: readonly Listener[]
): boolean {
  const known = before.find(
    (other) => other.engine === engine && other.joined === joined
  );
  if (known === undefined) return true;
  return !topics.includes(topic) && known.topics.join() !== topics.join();
}

export function noteListeners(
  owner: SqlClient,
  listeners: readonly Listener[]
): void {
  const state = trackerFor(owner);
  for (const topic of [...state.pushSeqByTopic.keys()]) {
    const dropped = listeners.some((listener) =>
      mayHaveDropped(topic, listener, state.listeners)
    );
    if (dropped) state.pushSeqByTopic.delete(topic);
  }
  state.listeners = listeners;
}

function checkMonotonicAdvance(args: {
  readonly map: Map<string, Mark>;
  readonly key: string;
  readonly next: Mark;
  readonly invariant: TigerInvariant;
  readonly label: string;
}): InvariantViolation | null {
  const { map, key, next } = args;
  const prev = map.get(key);
  if (
    prev !== undefined &&
    prev.storage === next.storage &&
    compareCheckpoint(next.reached, prev.reached) < 0
  ) {
    return {
      invariant: args.invariant,
      detail: `${args.label}=${key} regressed ${next.reached} < ${prev.reached}`,
    };
  }
  map.set(key, next);
  return null;
}

export async function checkPushSeqMonotonicPerTopic(
  db: SqlClient,
  owner: SqlClient = db
): Promise<InvariantViolation | null> {
  const state = trackerFor(owner);
  const rows = await db.query(sql<{
    topic: string;
    last_push_seq: string;
    storage: number;
  }>`
    SELECT applied.topic, applied.last_push_seq, layout.schema_version AS storage
    FROM sync_engine_push_applied AS applied
    CROSS JOIN pragma_schema_version AS layout
    WHERE applied.deleted_at IS NULL
  `);
  for (const row of rows) {
    if (isLegacyWallClockCheckpoint(row.last_push_seq)) {
      return {
        invariant: 'push-seq-monotonic-per-topic',
        detail: `legacy push seq topic=${row.topic}`,
      };
    }
    if (!/^\d+$/.test(row.last_push_seq)) {
      return {
        invariant: 'push-seq-monotonic-per-topic',
        detail: `invalid push seq topic=${row.topic}`,
      };
    }
    const regressed = checkMonotonicAdvance({
      map: state.pushSeqByTopic,
      key: row.topic,
      next: { storage: row.storage, reached: row.last_push_seq },
      invariant: 'push-seq-monotonic-per-topic',
      label: 'topic',
    });
    if (regressed !== null) return regressed;
  }
  return null;
}

export async function checkCheckpointMonotonicPerScope(
  db: SqlClient,
  owner: SqlClient = db
): Promise<InvariantViolation | null> {
  const state = trackerFor(owner);
  const rows = await db.query(sql<{
    scope_hash: string;
    last_checkpoint: string | null;
    storage: number;
  }>`
    SELECT scope.scope_hash, scope.last_checkpoint, layout.schema_version AS storage
    FROM sync_engine_scope_meta AS scope
    CROSS JOIN pragma_schema_version AS layout
    WHERE scope.deleted_at IS NULL
  `);
  for (const row of rows) {
    const checkpoint = row.last_checkpoint;
    if (checkpoint === null || checkpoint.length === 0) continue;
    const regressed = checkMonotonicAdvance({
      map: state.checkpointByScope,
      key: row.scope_hash,
      next: { storage: row.storage, reached: checkpoint },
      invariant: 'checkpoint-monotonic-per-scope',
      label: 'scope',
    });
    if (regressed !== null) return regressed;
  }
  return null;
}

export async function checkOptimisticMarkersHealed(
  db: SqlClient
): Promise<InvariantViolation | null> {
  const rows = await db.query(sql<{ c: number | string }>`
    SELECT COUNT(*) AS c FROM sync_engine_optimistic_peer_rows
    WHERE deleted_at IS NULL
  `);
  const count = Number(rows[0]?.c ?? 0);
  if (count === 0) return null;
  return {
    invariant: 'optimistic-markers-healed-after-converge',
    detail: `${count} optimistic peer marker(s) remain`,
  };
}

export async function checkHealedQueueDrained(
  db: SqlClient
): Promise<InvariantViolation | null> {
  const rows = await db.query(sql<{ c: number | string }>`
    SELECT COUNT(*) AS c FROM sync_engine_mutations
    WHERE deleted_at IS NULL
  `);
  const count = Number(rows[0]?.c ?? 0);
  if (count === 0) return null;
  return {
    invariant: 'healed-queue-drained',
    detail: `${count} pending mutation(s) remain`,
  };
}
