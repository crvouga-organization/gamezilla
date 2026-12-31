import { Database } from 'bun:sqlite';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import { exampleLocalSchema } from '@platform/sync-engine-harness/local-schema';
import { notesAllQuery } from '@platform/sync-engine-harness/queries';
import { NOTES_ALL_TOPIC } from '@platform/sync-engine-harness/topics';
import { warmEngine } from '@platform/sync-engine-harness/warm-engine';
import { recordPushApplied } from '@platform/sync-engine-shared/push-applied';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';

function pushPubSub(listeners: Map<Topic, (data: unknown) => void>): PubSub {
  return {
    publish: async () => undefined,
    subscribe: (topic, listener) => {
      listeners.set(topic, listener);
      return () => listeners.delete(topic);
    },
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
}

type EngineOptions = Parameters<typeof createLocalSyncEngine>[0];
type PostQueries = EngineOptions['postQueries'];
type Writes = Partial<
  Pick<EngineOptions, 'mutationRegistry' | 'postMutations'>
>;

async function createPushEngine(args: {
  readonly db: SqlClientImplBunSqlite;
  readonly time: ReturnType<typeof createHarnessClock>;
  readonly pubsub: PubSub;
  readonly postQueries: PostQueries;
  readonly writes: Writes;
}) {
  const { db, time, pubsub } = args;
  return createLocalSyncEngine({
    db,
    localSchema: exampleLocalSchema,
    mutationRegistry: args.writes.mutationRegistry ?? {},
    getMutationEnv: () => ({
      actorId: 'alice',
      accountId: 'alice',
      deviceId: 'phone',
      isAnon: false,
      now: () => new Date(time.clock.now()),
      createId: () => 'id',
    }),
    getClientId: () => 'phone',
    sessionQueries: [{ name: notesAllQuery.name, params: {} }],
    postQueries: args.postQueries,
    postMutations:
      args.writes.postMutations ??
      (async () => ({ ok: true, serverTimeMs: 0, verdicts: [], ackSeq: 0 })),
    isAuthRevoked: () => false,
    deleteDatabase: async () => undefined,
    now: time.clock.now,
    timers: time.timers,
    createId: () => 'id',
    reconcileIntervalMs: 0,
    push: {
      queryRegistry: { [notesAllQuery.name]: notesAllQuery },
      createPubSub: () => pubsub,
      getChannelsCtx: () => ({ actorId: 'alice' }),
      rowImageFanout: true,
    },
  });
}

export async function pushHost(writes: Writes = {}) {
  await warmEngine();
  const raw = new Database(':memory:');
  const db = new SqlClientImplBunSqlite(raw);
  const time = createHarnessClock();
  const listeners = new Map<Topic, (data: unknown) => void>();
  const pubsub = pushPubSub(listeners);
  let snapshots = 0;
  let answers: Promise<void> = Promise.resolve();
  let snapshot: QueryResponse = {
    status: 'ok',
    checkpoint: '1',
    hash: 'initial',
    tables: { notes: [], folders: [] },
  };
  const engine = await createPushEngine({
    db,
    time,
    pubsub,
    writes,
    postQueries: async (requests) => {
      snapshots += 1;
      await answers;
      return requests.map(() => snapshot);
    },
  });
  await engine.connect();
  await engine.refreshQueries();
  await engine.waitForFirstSync();
  await recordPushApplied(db, NOTES_ALL_TOPIC, '1', { now: time.clock.now });
  return {
    db,
    raw,
    time,
    engine,
    listeners,
    snapshots: () => snapshots,
    setSnapshot: (next: QueryResponse) => {
      snapshot = next;
    },
    holdAnswers: () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      answers = promise;
      return resolve;
    },
  };
}
