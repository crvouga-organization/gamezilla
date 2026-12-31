import { Database } from 'bun:sqlite';
import { beforeAll, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import { createMutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { exampleLocalSchema } from '@platform/sync-engine-harness/local-schema';
import { serverRejectNote } from '@platform/sync-engine-harness/mutations';
import { notesAllQuery } from '@platform/sync-engine-harness/queries';
import { warmEngine } from '@platform/sync-engine-harness/warm-engine';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';

beforeAll(warmEngine);

const DEVICE = 'laptop';
const mutations = mutationRegistry([serverRejectNote]);
const queries = queryRegistry([notesAllQuery]);

function world() {
  const time = createHarnessClock({ startMs: 1_700_000_000_000 });
  const { createId } = createHarnessIds(7);
  const file = new Database(':memory:');
  const refused: string[] = [];
  const network = { answers: Promise.resolve() };
  const env = {
    actorId: 'alice',
    deviceId: DEVICE,
    accountId: 'alice',
    isAnon: false,
    now: () => new Date(time.clock.now()),
    createId,
  };
  return {
    time,
    env,
    file,
    refused,
    network,
    lifecycle: createControllableLifecycle({ foreground: true }),
    openDatabase: () => new SqlClientImplBunSqlite(file),
  };
}

type World = ReturnType<typeof world>;

function openApp(
  { time, env, refused, network, lifecycle }: World,
  db: SqlClient
) {
  return createLocalSyncEngine({
    db,
    localSchema: exampleLocalSchema,
    mutationRegistry: mutations,
    getMutationEnv: () => env,
    getClientId: () => DEVICE,
    sessionQueries: [{ name: notesAllQuery.name, params: {} }],
    postQueries: async (asked) =>
      asked.map(({ lastHash }) =>
        lastHash === undefined
          ? {
              status: 'ok' as const,
              checkpoint: '1',
              hash: 'no notes',
              tables: { folders: [], notes: [] },
            }
          : { status: 'not_modified' as const }
      ),
    postMutations: async (sent) => {
      await network.answers;
      refused.push(...sent.map(({ name }) => name));
      return {
        ok: true,
        serverTimeMs: time.clock.now(),
        ackSeq: sent.at(-1)?.seq ?? 0,
        verdicts: sent.map(({ id }) => ({
          mutationId: id,
          status: 'rejected' as const,
          code: 'FORBIDDEN',
          message: 'Server rejects this mutation',
        })),
      };
    },
    isAuthRevoked: () => false,
    deleteDatabase: async () => undefined,
    now: time.clock.now,
    timers: time.timers,
    createId: env.createId,
    lifecycle: lifecycle.lifecycle,
    push: {
      queryRegistry: queries,
      createPubSub: () => ({
        publish: async () => undefined,
        subscribe: () => () => undefined,
        status: () => 'connected',
        onStatus: () => () => undefined,
        close: () => undefined,
      }),
      getChannelsCtx: () => ({ actorId: env.actorId }),
    },
  });
}

async function save({ env }: World, db: SqlClient): Promise<void> {
  await createMutationClient({
    db,
    registry: mutations,
    env,
    ids: { clientId: DEVICE },
    connectivity: { isOnline: () => true },
    createId: env.createId,
  }).mutate(serverRejectNote, { id: 'groceries', body: 'milk' });
}

async function shown(db: SqlClient): Promise<readonly string[]> {
  const notes = await db.query(
    sql<{ body: string }>`SELECT body FROM notes WHERE deleted_at IS NULL`
  );
  return notes.map(({ body }) => body);
}

async function pass(
  { time }: World,
  steps: number,
  stepMs: number
): Promise<void> {
  for (let step = 0; step < steps; step += 1) {
    time.clock.advance(stepMs);
    for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
  }
}

const aSecond = (surroundings: World) => pass(surroundings, 20, 50);

const tenMinutes = (surroundings: World) => pass(surroundings, 600, 1_000);

// regression: refusal-of-another-tab-stays-shown
test('a change another tab saved leaves the screen once the server refuses it', async () => {
  const surroundings = world();
  const [open, closed] = [
    surroundings.openDatabase(),
    surroundings.openDatabase(),
  ];
  const engine = await openApp(surroundings, open);
  try {
    await engine.connect();
    await engine.waitForFirstSync();
    await engine.refreshQueries();
    await save(surroundings, closed);
    expect(await shown(open)).toEqual(['milk']);
    await aSecond(surroundings);
    expect(surroundings.refused).toEqual([serverRejectNote.name]);
    expect(await shown(open)).toEqual([]);
  } finally {
    await engine.disconnect();
    surroundings.file.close();
  }
});

// regression: refusal-heard-while-hidden-stays-shown
test('a change refused while the app was hidden has left the screen a second after coming back', async () => {
  const surroundings = world();
  const { lifecycle, network, refused } = surroundings;
  const engine = await openApp(surroundings, surroundings.openDatabase());
  try {
    await engine.connect();
    await engine.waitForFirstSync();
    await tenMinutes(surroundings);
    const { promise, resolve } = Promise.withResolvers<void>();
    network.answers = promise;
    await save(surroundings, engine.db);
    await aSecond(surroundings);
    lifecycle.setForeground(false);
    resolve();
    await aSecond(surroundings);
    expect(refused).toEqual([serverRejectNote.name]);
    lifecycle.setForeground(true);
    await aSecond(surroundings);
    expect(await shown(engine.db)).toEqual([]);
  } finally {
    await engine.disconnect();
    surroundings.file.close();
  }
});
