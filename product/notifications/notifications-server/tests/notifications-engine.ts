import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { mutationExecutorRegistry } from '@platform/sync-engine-results-shared/mutation-executor';
import {
  type OperationOutcome,
  operationWireSchema,
  outcomeFromWire,
  validateSync,
} from '@platform/sync-engine-results-shared/operation-outcome';
import { operationOutcomeQuery } from '@platform/sync-engine-results-shared/operation-query';
import { withFrameworkQueries } from '@platform/sync-engine-results-shared/with-framework-queries';
import { withFrameworkRunners } from '@platform/sync-engine-server/operation-query-runner';
import { createOperationWorker } from '@platform/sync-engine-server/operation-worker';
import { processMutationsBatch } from '@platform/sync-engine-server/process-mutations-batch';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import type { ServerMutation } from '@platform/sync-engine-shared/mutations-types';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { createNotificationsServer } from '@product/notifications-server/sub-server';
import { NOTIFICATIONS_SUB } from '@product/notifications-shared/sub';
import { openNotificationsDb } from './notifications-db';

const NOW_MS = 1_800_000_000_000;

type Submitted = {
  readonly mutationId: string;
  readonly applied: boolean;
  readonly refused: { readonly code: string; readonly message: string } | null;
};

type SubmitOptions = {
  readonly actorId?: string;
  readonly mutationId?: string;
};

export type NotificationsEngine = {
  readonly db: SqlClient;
  readonly clock: { readonly now: () => number };
  readonly submit: (
    def: { readonly name: string },
    args: unknown,
    options?: SubmitOptions
  ) => Promise<Submitted>;
  readonly settle: () => Promise<void>;
  readonly outcomeOf: <A, R>(
    def: ServerMutation<string, A, R>,
    mutationId: string,
    actorId?: string
  ) => Promise<OperationOutcome<R>>;
  readonly advance: (ms: number) => void;
  readonly dispose: () => Promise<void>;
};

type Identity = {
  readonly actorId: string;
  readonly deviceId: string;
  readonly accountId: string;
  readonly isAnon: false;
};

function identityOf(actorId: string): Identity {
  return { actorId, deviceId: 'device-1', accountId: actorId, isAnon: false };
}

type Time = ReturnType<typeof createHarnessClock>;

async function engineWorld(db: SqlClient, time: Time) {
  const ports = createHarnessAdapters({ seed: 7 });
  const executors = mutationExecutorRegistry(
    createNotificationsServer(null).mutationExecutors ?? []
  );
  const mutations = mutationRegistry(await NOTIFICATIONS_SUB.mutations());
  const worker = createOperationWorker({
    db,
    mutations,
    executors,
    now: time.clock.now,
    createId: ports.createId,
    timers: time.timers,
    workerId: 'notifications-test-worker',
  });
  return { ports, executors, mutations, worker };
}

type World = Awaited<ReturnType<typeof engineWorld>>;

function submitterOf(
  db: SqlClient,
  time: Time,
  world: World
): NotificationsEngine['submit'] {
  let sequence = 0;
  return async (def, args, options) => {
    sequence += 1;
    const mutationId = options?.mutationId ?? `op-${String(sequence)}`;
    const result = await db.transaction((tx) =>
      processMutationsBatch({
        transaction: tx,
        registry: world.mutations,
        executors: world.executors,
        auth: identityOf(options?.actorId ?? 'alice'),
        mutations: [
          {
            id: mutationId,
            name: def.name,
            args: JSON.stringify(args),
            clientId: 'device-1',
            seq: sequence,
            createdAt: new Date(time.clock.now()).toISOString(),
            originTraceparent: null,
          },
        ],
        now: time.clock.now,
        createId: world.ports.createId,
      })
    );
    const verdict = result.verdicts[0];
    return {
      mutationId,
      applied: verdict?.status === 'applied',
      refused:
        verdict?.status === 'rejected'
          ? { code: verdict.code, message: verdict.message }
          : null,
    };
  };
}

function outcomeReaderOf(
  db: SqlClient,
  time: Time
): NotificationsEngine['outcomeOf'] {
  return async (def, mutationId, actorId = 'alice') => {
    const response = await runQuery(
      {
        db,
        registry: withFrameworkQueries({}),
        runners: withFrameworkRunners({}),
        auth: {
          ...identityOf(actorId),
          now: () => new Date(time.clock.now()),
        },
        nextCheckpoint: () => '1',
      },
      { name: operationOutcomeQuery.name, params: { mutationId } }
    );
    if (response.status !== 'ok' || !('result' in response))
      throw new Error(`no operation ${mutationId}`);
    const wire = validateSync(operationWireSchema, response.result.value);
    if (!wire.ok) throw new Error(`operation ${mutationId} is malformed`);
    return outcomeFromWire(wire.value, def.result, time.clock.now());
  };
}

export async function openNotificationsEngine(): Promise<NotificationsEngine> {
  const db = await openNotificationsDb();
  const time = createHarnessClock({ startMs: NOW_MS });
  const world = await engineWorld(db, time);
  const settle = async (): Promise<void> => {
    for (let round = 0; round < 20; round += 1)
      if ((await world.worker.runDue()).processed === 0) return;
  };
  return {
    db,
    clock: time.clock,
    submit: submitterOf(db, time, world),
    settle,
    outcomeOf: outcomeReaderOf(db, time),
    advance: (ms) => time.clock.advance(ms),
    dispose: () => db.disconnect(),
  };
}
