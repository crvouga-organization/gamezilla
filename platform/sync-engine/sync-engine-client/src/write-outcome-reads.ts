import type { Timers } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join, type Sql } from '@platform/sql-shared/sql';
import { operationOutcomeQuery } from '@platform/sync-engine-results-shared/operation-query';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import {
  mutationUploadQuery,
  uploadFromRow,
} from '@platform/sync-engine-snapshots-client/blob-progress';
import {
  listUnackedWriteRejections,
  type MutationFeedback,
  type MutationFeedbackScope,
  mutationSettlementQuery,
  mutationStatus,
  pendingMutationCount,
  settlementFromRow,
} from '@platform/sync-engine-snapshots-client/mutation-status';
import type { OperationObserverDeps } from '@platform/sync-engine-snapshots-client/operation-observer';
import { createOperationObserver } from '@platform/sync-engine-snapshots-client/operation-observer';
import type { QueryObservers } from '@platform/sync-engine-snapshots-client/query-observer';
import type { MutationRegistrySource } from './framework-options';
import type { SyncEngine, WatchSubscription } from './sync-engine-port';

function watchMutationFeedback(
  watch: SyncEngine['watch'],
  clientId: string,
  mutationName: string,
  scope: MutationFeedbackScope = {}
): WatchSubscription<readonly MutationFeedback[]> {
  for (const key of Object.keys(scope)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key))
      throw new Error('Mutation feedback scope must name an argument field');
  }
  const keys: readonly string[] = Object.keys(scope);
  return watch(sql<MutationFeedback>`
    WITH latest AS (
      SELECT id, client_id, deleted_at
      FROM sync_engine_mutations
      WHERE client_id = ${clientId} AND name = ${mutationName}
        AND ${
          keys.length === 0
            ? sql`1 = 1`
            : join(
                keys.map(
                  (key) =>
                    sql`json_extract(args, ${`$.${key}`}) = ${scope[key]}`
                ),
                ' AND '
              )
        }
      ORDER BY seq DESC, id DESC
      LIMIT 1
    )
    SELECT latest.id AS "mutationId",
      CASE WHEN latest.deleted_at IS NULL THEN 'pending'
        WHEN r.id IS NOT NULL THEN 'rejected' ELSE 'confirmed' END AS status,
      r.id AS "rejectionId", r.code, r.message
    FROM latest
    LEFT JOIN sync_engine_write_rejections AS r
      ON r.mutation_id = latest.id AND r.client_id = latest.client_id
      AND r.deleted_at IS NULL
    WHERE r.id IS NULL OR r.acknowledged = ${0}
  `);
}

export type WriteRefusal = {
  readonly mutationId: string;
  readonly mutationName: string | null;
  readonly code: string;
  readonly message: string;
  readonly meta: string | null;
};

type Watch = <T extends Record<string, unknown>>(
  query: Sql<T>
) => WatchSubscription<readonly T[]>;

function surfacedElsewhere(registry: MutationRegistry): readonly string[] {
  return Object.values(registry)
    .filter((m) => m.pendingUx === 'pending' || m.pendingUx === 'local')
    .map((m) => m.name)
    .sort();
}

function isNameList(
  value: MutationRegistry | readonly string[]
): value is readonly string[] {
  return Array.isArray(value);
}

function watchUnheardRefusals(
  watch: Watch,
  clientId: string,
  registry: MutationRegistry | readonly string[]
): WatchSubscription<readonly WriteRefusal[]> {
  const told: readonly string[] = isNameList(registry)
    ? [...registry].sort()
    : surfacedElsewhere(registry);
  const unheard =
    told.length === 0
      ? sql`1 = 1`
      : sql`(m.name IS NULL OR m.name NOT IN (${join(told.map((name) => sql`${name}`))}))`;
  return watch(sql<WriteRefusal>`
    SELECT r.mutation_id AS "mutationId", m.name AS "mutationName",
      r.code AS code, r.message AS message, r.meta AS meta
    FROM sync_engine_write_rejections AS r
    LEFT JOIN sync_engine_mutations AS m
      ON m.id = r.mutation_id AND m.client_id = r.client_id
    WHERE r.client_id = ${clientId}
      AND r.acknowledged = ${0}
      AND r.deleted_at IS NULL
      AND ${unheard}
    ORDER BY r.created_at ASC, r.mutation_id ASC
  `);
}

export type WriteOutcomeReads = Pick<
  SyncEngine,
  | 'mutationOutcome'
  | 'mutationFeedback'
  | 'listRejections'
  | 'unheardRefusals'
  | 'pendingMutationCount'
>;

export function writeOutcomeReads(args: {
  readonly db: SqlClient;
  readonly watch: Watch;
  readonly clientId: () => string;
  readonly registry: MutationRegistrySource;
  readonly surfacedMutationNames?: readonly string[] | undefined;
}): WriteOutcomeReads {
  const refusalFilter: MutationRegistry | readonly string[] =
    args.surfacedMutationNames !== undefined
      ? args.surfacedMutationNames
      : typeof args.registry === 'function'
        ? []
        : args.registry;
  return {
    mutationOutcome: (mutationId) => mutationStatus(args.db, mutationId),
    mutationFeedback: (mutationName, scope) =>
      watchMutationFeedback(args.watch, args.clientId(), mutationName, scope),
    listRejections: () => listUnackedWriteRejections(args.db, args.clientId()),
    unheardRefusals: () =>
      watchUnheardRefusals(args.watch, args.clientId(), refusalFilter),
    pendingMutationCount: () => pendingMutationCount(args.db, args.clientId()),
  };
}

type Source<T> = {
  readonly getSnapshot: () => T;
  readonly getHydrated: () => boolean;
  readonly subscribe: (listener: () => void) => () => void;
};

function mapped<S, T>(source: Source<S>, map: (value: S) => T): Source<T> {
  return {
    getSnapshot: () => map(source.getSnapshot()),
    getHydrated: () => source.getHydrated(),
    subscribe: (listener) => source.subscribe(listener),
  };
}

function paired<A, B, T>(
  first: Source<A>,
  second: Source<B>,
  map: (a: A, b: B) => T
): Source<T> {
  return {
    getSnapshot: () => map(first.getSnapshot(), second.getSnapshot()),
    getHydrated: () => first.getHydrated() && second.getHydrated(),
    subscribe: (listener) => {
      const stopFirst = first.subscribe(listener);
      const stopSecond = second.subscribe(listener);
      return () => {
        stopFirst();
        stopSecond();
      };
    },
  };
}

function operationSources(args: {
  readonly watch: Watch;
  readonly mutationFeedback: SyncEngine['mutationFeedback'];
  readonly outcomeScope: OperationObserverDeps['outcomeScope'];
}): Pick<
  OperationObserverDeps,
  'settlement' | 'latestMutationId' | 'outcomeScope'
> {
  return {
    settlement: (mutationId) =>
      paired(
        args.watch(mutationSettlementQuery(mutationId)),
        args.watch(mutationUploadQuery(mutationId)),
        (settlementRows, uploadRows) => {
          const verdict = settlementFromRow(settlementRows[0]).verdict;
          if (verdict.status !== 'pending') return verdict;
          const upload = uploadFromRow(uploadRows[0]);
          return upload === undefined
            ? verdict
            : { status: 'pending' as const, upload };
        }
      ),
    latestMutationId: (name, scope) =>
      mapped(
        args.mutationFeedback(name, scope),
        (rows) => rows[0]?.mutationId ?? null
      ),
    outcomeScope: args.outcomeScope,
  };
}

export function openOperationsOf(args: {
  readonly watch: Watch;
  readonly mutationFeedback: SyncEngine['mutationFeedback'];
  readonly observers: QueryObservers;
  readonly now: () => number;
  readonly timers: Timers;
}): SyncEngine['openOperation'] {
  return createOperationObserver({
    ...operationSources({
      watch: args.watch,
      mutationFeedback: args.mutationFeedback,
      outcomeScope: (mutationId) =>
        args.observers.open(operationOutcomeQuery, { mutationId }),
    }),
    now: args.now,
    timers: args.timers,
  }).open;
}
