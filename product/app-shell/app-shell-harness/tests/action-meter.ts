import { assert } from '@platform/assert-shared/singleton';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { getSystemRegistry } from '@platform/test-runtime-shared/registry';
import { readStoredClientConfig } from '@product/app-config-shared/stored-client-config';
import {
  APP_COMPOSITION,
  APP_SYSTEM,
} from '@product/app-shell-harness/app-composition';
import { CHESS_HARNESS_GAME } from '@product/chess-root-harness/chess-harness-game';
import { registerHarnessGames } from '@product/game-session-harness/harness-game-of';
import type { ActionUsage } from '@product/infra-cost-shared/infra-cost-actions';
import { spawnActor } from '@product/test-world-harness/actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import type { ProductExtra } from '@product/test-world-harness/ports';

export type Costs = Pick<
  ActionUsage,
  'requests' | 'statements' | 'looks' | 'sentBytes'
> & { readonly onlineReports: number };

type Tally = { -readonly [part in keyof Costs]: number };

const NOTHING: Costs = {
  requests: 0,
  statements: 0,
  looks: 0,
  sentBytes: 0,
  onlineReports: 0,
};
const A_LOOK =
  /^\s*SELECT\s+id,\s*n\s+FROM\s+sync_engine_topic_seq\s+WHERE\s+id\s+IN/;
const MOMENT_MS = 1_000;
const VOICE_CLIPS = '/api/tts/audio/';
const ONLINE_REPORTS = '/api/observatory-live/';

export type MeteredApp = AsyncDisposable & {
  readonly s: OpenHarness;
  readonly pass: (ms: number) => Promise<void>;
  readonly take: () => Costs;
};

function count(tally: Tally, query: Sql<unknown>): void {
  tally[A_LOOK.test(query.sql) ? 'looks' : 'statements'] += 1;
}

function metered(
  client: SqlClient,
  tally: Tally,
  transaction: SqlClient['transaction']
): SqlClient {
  return {
    ...('dbScope' in client ? { dbScope: client.dbScope } : {}),
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    query: async (query) => {
      count(tally, query);
      const rows = await client.query(query);
      tally.sentBytes += JSON.stringify(rows).length;
      return rows;
    },
    run: (query) => {
      count(tally, query);
      return client.run(query);
    },
    prepare: (query) => client.prepare(query),
    transaction,
  };
}

function meteredTransaction(tx: SqlClient, tally: Tally): SqlClient {
  const client: SqlClient = metered(tx, tally, (work) =>
    tx.transaction(() => work(client))
  );
  return client;
}

function meteredDatabase(db: SqlClient, tally: Tally): SqlClient {
  return metered(db, tally, (work, mode) =>
    db.transaction((tx) => work(meteredTransaction(tx, tally)), mode)
  );
}

function isProductExtra(ports: unknown): ports is ProductExtra {
  return (
    typeof ports === 'object' &&
    ports !== null &&
    'sql' in ports &&
    'drainServerHttp' in ports
  );
}

function meteredRuntime(tally: Tally) {
  const inProcess = getSystemRegistry(APP_SYSTEM).runtimeEntries.find(
    ({ name }) => name === 'in-process'
  );
  if (inProcess === undefined) throw new Error('No in-process product runtime');
  return defineRuntime({
    name: 'metered-server',
    create: async () =>
      (await inProcess.create()).with(({ ports }) => {
        if (!isProductExtra(ports)) throw new Error('No product database');
        const sqlClient = meteredDatabase(ports.sql.sqlClient, tally);
        return { sql: { ...ports.sql, sqlClient } };
      }),
  });
}

registerHarnessGames(APP_COMPOSITION, [CHESS_HARNESS_GAME]);

export async function openMeteredApp(): Promise<MeteredApp> {
  await prefetchDeferred();
  const tally: Tally = { ...NOTHING };
  const s = await APP_SYSTEM.run({ seed: 1, runtime: meteredRuntime(tally) });
  await s.read(({ harness }) =>
    readStoredClientConfig(harness.serverSql.sqlClient)
  );
  await s.read(({ harness }) => {
    harness.loadBalancer.onRoute(({ path }) => {
      if (path.includes(ONLINE_REPORTS)) tally.onlineReports += 1;
      else if (!path.includes(VOICE_CLIPS)) tally.requests += 1;
    });
    return Promise.resolve(null);
  });
  return {
    s,
    pass: async (ms) => {
      assert.ok(ms % MOMENT_MS === 0, 'time passes in whole moments');
      const moments = ms / MOMENT_MS;
      for (let moment = 0; moment < moments; moment += 1) {
        await s.advanceTime(MOMENT_MS);
        await s.read(({ session }) => session.waitForIdle());
      }
    },
    take: () => {
      const costs = { ...tally };
      Object.assign(tally, NOTHING);
      return costs;
    },
    [Symbol.asyncDispose]: () => s[Symbol.asyncDispose](),
  };
}

export async function aMemberArrives(
  { s, pass }: MeteredApp,
  person: string
): Promise<void> {
  await s.apply(spawnActor, person);
  await s.apply(signInWithGoogle, person);
  await pass(5_000);
}

export const press = scenarioAction({
  name: 'press',
  act: async (s, person: string, control: string) =>
    (await actorUi(s, person)).get(control).tap(),
});
