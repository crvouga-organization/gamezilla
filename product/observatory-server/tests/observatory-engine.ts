import { CLIENT_CONFIG_TABLES } from '@product/app-config-shared/tables';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { liveSessionRunner } from '@product/observatory-server/live-session-runner';
import { onlineNowRunner } from '@product/observatory-server/online-now-runner';
import type { SyntheticPopulationPort } from '@product/observatory-server/ports';
import { UserObservatory } from '@product/observatory-server/user-observatory';
import { watchLiveSessionExecutor } from '@product/observatory-server/watch-live-executor';
import { liveSession } from '@product/observatory-shared/live-session-query';
import { watchLiveSession } from '@product/observatory-shared/observatory-operations';
import { onlineNow } from '@product/observatory-shared/online-now-query';
import { OBSERVATORY_SUB } from '@product/observatory-shared/sub';
import { OBSERVATORY_TABLES } from '@product/observatory-shared/tables';
import { authorizeAppMutation } from '@product/permissions-shared/authorize-app-mutation';
import {
  type AppPermission,
  ROLE,
} from '@product/permissions-shared/permission-catalog';
import {
  DEFAULT_PERMISSION_POLICY,
  permissionPolicyForAdmins,
} from '@product/permissions-shared/permission-policy';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { mutationExecutorRegistry } from '@platform/sync-engine-results-shared/mutation-executor';
import type { OperationOutcome } from '@platform/sync-engine-results-shared/operation-outcome';
import {
  operationWireSchema,
  outcomeFromWire,
  validateSync,
} from '@platform/sync-engine-results-shared/operation-outcome';
import { operationOutcomeQuery } from '@platform/sync-engine-results-shared/operation-query';
import { resultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { withFrameworkQueries } from '@platform/sync-engine-results-shared/with-framework-queries';
import { withFrameworkRunners } from '@platform/sync-engine-server/operation-query-runner';
import { createOperationWorker } from '@platform/sync-engine-server/operation-worker';
import { processMutationsBatch } from '@platform/sync-engine-server/process-mutations-batch';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';

const NOW_MS = Date.UTC(2026, 0, 1);
export const OPERATOR = 'operator-1';

export type Caller = 'granted' | 'denied' | 'anonymous';

function policyFor(
  permissions: readonly AppPermission[] | undefined,
  caller: Caller
) {
  if (permissions === undefined)
    return permissionPolicyForAdmins(caller === 'granted' ? [OPERATOR] : []);
  return {
    ...DEFAULT_PERMISSION_POLICY,
    roles: {
      ...DEFAULT_PERMISSION_POLICY.roles,
      [ROLE.admin]: {
        when: { accountId: [OPERATOR] },
        permissions: [...permissions],
      },
    },
  };
}

async function openDb(policy: unknown): Promise<SqlClient> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([
      ...CLIENT_CONFIG_TABLES,
      ...BILLING_TABLES,
      ...OBSERVATORY_TABLES,
      ...PROFILE_TABLES,
    ])
  );
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  const at = new Date(NOW_MS).toISOString();
  await db.run(sql`INSERT INTO client_config (id, value, created_at, updated_at)
    VALUES ('permission_policy', ${JSON.stringify(policy)}, ${at}, ${at})`);
  return db;
}

function authOf(caller: Caller) {
  const accountId = caller === 'anonymous' ? null : OPERATOR;
  return {
    actorId: accountId ?? 'anon-device',
    deviceId: 'operator-device',
    accountId,
    isAnon: accountId === null,
  };
}

type EngineParts = {
  readonly db: SqlClient;
  readonly time: ReturnType<typeof createHarnessClock>;
  readonly ports: ReturnType<typeof createHarnessAdapters>;
  readonly auth: ReturnType<typeof authOf>;
  readonly mutations: ReturnType<typeof mutationRegistry>;
  readonly executors: ReturnType<typeof mutationExecutorRegistry>;
};

function submitterOf(parts: EngineParts) {
  const { db, time, ports, auth, mutations, executors } = parts;
  let sequence = 0;
  return async (sessionId: string) => {
    sequence += 1;
    const mutationId = `watch-${String(sequence)}`;
    const result = await db.transaction((tx) =>
      processMutationsBatch({
        transaction: tx,
        registry: mutations,
        executors,
        authorize: authorizeAppMutation,
        auth,
        mutations: [
          {
            id: mutationId,
            name: watchLiveSession.name,
            args: JSON.stringify({ sessionId }),
            clientId: 'operator-device',
            seq: sequence,
            createdAt: new Date(time.clock.now()).toISOString(),
            originTraceparent: null,
          },
        ],
        now: time.clock.now,
        createId: ports.createId,
      })
    );
    const verdict = result.verdicts[0];
    return {
      mutationId,
      refused:
        verdict?.status === 'rejected'
          ? { code: verdict.code, message: verdict.message }
          : null,
    };
  };
}

function queryDepsOf(parts: EngineParts) {
  return {
    db: parts.db,
    auth: {
      ...parts.auth,
      now: () => new Date(parts.time.clock.now()),
    },
    nextCheckpoint: () => '1',
  };
}

function askerOf(parts: EngineParts, factory: () => SyntheticPopulationPort) {
  const registry = queryRegistry([onlineNow, liveSession]);
  const runners = resultRunnerRegistry([
    onlineNowRunner(factory),
    liveSessionRunner(factory),
  ]);
  return (name: string, params: unknown) =>
    runQuery({ ...queryDepsOf(parts), registry, runners }, { name, params });
}

function outcomeReaderOf(parts: EngineParts) {
  return async (
    mutationId: string
  ): Promise<OperationOutcome<{ online: boolean }>> => {
    const response = await runQuery(
      {
        ...queryDepsOf(parts),
        registry: withFrameworkQueries({}),
        runners: withFrameworkRunners({}),
      },
      { name: operationOutcomeQuery.name, params: { mutationId } }
    );
    if (response.status !== 'ok' || !('result' in response))
      throw new Error(`no operation ${mutationId}`);
    const wire = validateSync(operationWireSchema, response.result.value);
    if (!wire.ok) throw new Error(`malformed operation ${mutationId}`);
    return outcomeFromWire(
      wire.value,
      watchLiveSession.result,
      parts.time.clock.now()
    );
  };
}

export function okValue(response: {
  readonly status: string;
  readonly result?: { readonly value: unknown };
}): unknown {
  if (response.status !== 'ok' || response.result === undefined)
    throw new Error(`the query answered ${response.status}`);
  return response.result.value;
}

export type Engine = Awaited<ReturnType<typeof openObservatoryEngine>>;

type EngineOptions = Parameters<typeof openObservatoryEngine>[0];

export function engineSlot() {
  const opened: Engine[] = [];
  return {
    open: async (options: EngineOptions) => {
      const engine = await openObservatoryEngine(options);
      opened.push(engine);
      return engine;
    },
    current: (): Engine => {
      const engine = opened.at(-1);
      if (engine === undefined) throw new Error('no engine is open');
      return engine;
    },
    disposeAll: async () => {
      for (const engine of opened.splice(0)) await engine.dispose();
    },
  };
}

export async function openObservatoryEngine(options: {
  readonly caller: Caller;
  readonly population: SyntheticPopulationPort;
  readonly permissions?: readonly AppPermission[];
}) {
  const time = createHarnessClock({ startMs: NOW_MS });
  const ports = createHarnessAdapters({ seed: 31 });
  const db = await openDb(policyFor(options.permissions, options.caller));
  const factory = () => options.population;
  const executors = mutationExecutorRegistry([
    watchLiveSessionExecutor(factory),
  ]);
  const parts: EngineParts = {
    db,
    time,
    ports,
    auth: authOf(options.caller),
    mutations: mutationRegistry(await OBSERVATORY_SUB.mutations()),
    executors,
  };
  const worker = createOperationWorker({
    db,
    mutations: parts.mutations,
    executors,
    now: time.clock.now,
    createId: ports.createId,
    timers: time.timers,
    workerId: 'observatory-test-worker',
    authorize: authorizeAppMutation,
  });
  const live = new UserObservatory(db, {
    clock: time.clock,
    createId: ports.createId,
    population: options.population,
    presenceChanged: async () => undefined,
    frameChanged: async () => undefined,
  });
  return {
    db,
    live,
    clock: time.clock,
    submit: submitterOf(parts),
    ask: askerOf(parts, factory),
    outcomeOf: outcomeReaderOf(parts),
    settle: async () => {
      for (let round = 0; round < 20; round += 1)
        if ((await worker.runDue()).processed === 0) return;
    },
    dispose: () => db.disconnect(),
  };
}
