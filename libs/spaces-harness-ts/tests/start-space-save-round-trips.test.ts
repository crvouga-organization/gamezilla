import { expect, test } from 'bun:test';
import { FRIENDS_TABLES } from '@libs/friends-shared-ts/tables';
import {
  FRIENDS_FOREIGN_TOPICS,
  FRIENDS_TOPIC_MAP,
} from '@libs/friends-shared-ts/topic-map';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { ensureProfileMutation } from '@libs/profile-shared-ts/ensure-profile-mutation';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import { PROFILE_TOPIC_MAP } from '@libs/profile-shared-ts/topic-map';
import { SPACE_TABLES } from '@libs/spaces-harness-ts/space-decision-world';
import { startSpaceMutation } from '@libs/spaces-shared-ts/start-space-mutation';
import {
  SPACES_FOREIGN_TOPICS,
  SPACES_TOPIC_MAP,
} from '@libs/spaces-shared-ts/topic-map';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import {
  attachPipelinedCommit,
  type SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { propagateRequestMeta } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';
import {
  defineTopicMap,
  resolveTopicsByRow,
} from '@pkgs/sync-engine-shared-ts/topic-map';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';

const NOW = Date.parse('2026-12-17T00:00:00.000Z');
const SPACE = 'f724f291-a735-477a-b014-e07c4d070f8c';
const ACTOR = 'bd77dc60-49af-491b-91d4-21e8856ca939';

function countRoundTrips(inner: SqlClient) {
  let inTransaction = 0;
  let answered = 0;
  let commitWave = 0;
  const statements: { readonly text: string; readonly wave: number }[] = [];
  const statement = async <T>(
    text: string,
    exec: () => Promise<T>
  ): Promise<T> => {
    if (inTransaction === 0) return exec();
    const roundTrip = answered + 1;
    statements.push({
      text: text.replace(/\s+/g, ' ').trim(),
      wave: roundTrip,
    });
    await new Promise((resolve) => setImmediate(resolve));
    try {
      return await exec();
    } finally {
      answered = Math.max(answered, roundTrip);
    }
  };
  const observe = (client: SqlClient): SqlClient =>
    propagateRequestMeta(client, {
      connect: () => client.connect(),
      disconnect: () => client.disconnect(),
      prepare: (q) => client.prepare(q),
      query: (q) => statement(q.sql, () => client.query(q)),
      run: (q) => statement(q.sql, () => client.run(q)),
      transaction: (body, mode) => client.transaction(body, mode),
    });
  const db: SqlClient = {
    ...observe(inner),
    transaction: (body, mode) =>
      inner.transaction(async (tx) => {
        inTransaction += 1;
        attachPipelinedCommit(tx, () => {
          commitWave = Math.max(answered + 1, statements.at(-1)?.wave ?? 0);
        });
        try {
          return await body(observe(tx));
        } finally {
          inTransaction -= 1;
        }
      }, mode),
  };
  return {
    db,
    roundTrips: () => answered,
    commitWave: () => commitWave,
    statements: () => statements,
  };
}

function connectedPubsub(): NonNullable<
  Parameters<typeof createSyncApp>[0]['pubsub']
> {
  return {
    publish: () => Promise.resolve(undefined),
    subscribe: () => () => undefined,
    status: () => 'connected',
    onStatus: () => () => undefined,
    close: () => undefined,
  };
}

function composedProfileEntry() {
  return {
    ...PROFILE_TOPIC_MAP.profile,
    topicsByRow: async (
      rows: readonly Record<string, unknown>[],
      ctx: Parameters<typeof SPACES_FOREIGN_TOPICS.profile.topicsByRow>[1],
      tx?: Parameters<typeof SPACES_FOREIGN_TOPICS.profile.topicsByRow>[2]
    ) => {
      const [base, spaceTopics, friendTopics] = await Promise.all([
        resolveTopicsByRow({
          entry: PROFILE_TOPIC_MAP.profile,
          rows,
          ctx,
          ...(tx === undefined ? {} : { db: tx }),
        }),
        SPACES_FOREIGN_TOPICS.profile.topicsByRow(rows, ctx, tx),
        FRIENDS_FOREIGN_TOPICS.profile.topicsByRow(rows, ctx, tx),
      ]);
      return rows.map((_, i) => [
        ...new Set([
          ...(base[i] ?? []),
          ...(spaceTopics[i] ?? []),
          ...(friendTopics[i] ?? []),
        ]),
      ]);
    },
  };
}

function postMutationsRequest(
  mutations: readonly {
    readonly id: string;
    readonly name: string;
    readonly args: Record<string, unknown>;
    readonly seq: number;
  }[]
): RequestInit {
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      mutations: mutations.map((m) => ({
        id: m.id,
        name: m.name,
        args: JSON.stringify(m.args),
        clientId: 'client',
        seq: m.seq,
        createdAt: new Date(NOW).toISOString(),
        originTraceparent: null,
      })),
    }),
  };
}

// regression: start-space-save-waits-on-independent-writes
test('saving a new space does not wait on each independent write in turn', async () => {
  const raw = await openConformanceDb(SPACE_TABLES);
  try {
    await reconcileSqliteSchema(raw, syncEngineServerSchema);
    await reconcileOutbox(raw);
    const { db, roundTrips } = countRoundTrips(raw);
    let ids = 0;
    const app = createSyncApp({
      resolveAuth: () =>
        Promise.resolve({
          actorId: ACTOR,
          deviceId: ACTOR,
          accountId: null,
          isAnon: true,
        }),
      getSql: () => db,
      queries: {},
      mutations: mutationRegistry([startSpaceMutation]),
      now: () => NOW,
      createId: () => `save-${++ids}`,
      nextCheckpoint: () => '1',
    });

    const response = await app.request('http://test/mutations', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        mutations: [
          {
            id: 'start',
            name: 'startSpace',
            args: JSON.stringify({ spaceId: SPACE }),
            clientId: 'client',
            seq: 1,
            createdAt: new Date(NOW).toISOString(),
            originTraceparent: null,
          },
        ],
      }),
    });

    expect(await response.json()).toMatchObject({
      verdicts: [{ mutationId: 'start', status: 'applied' }],
    });
    expect(
      await raw.query(sql<Record<string, unknown>>`
        SELECT
          (SELECT COUNT(*) FROM spaces WHERE id = ${SPACE}) AS spaces,
          (SELECT COUNT(*) FROM spaces_users WHERE space_id = ${SPACE}) AS seats,
          (SELECT COUNT(*) FROM spaces_open_sessions WHERE space_id = ${SPACE}) AS sessions
      `)
    ).toEqual([{ spaces: 1, seats: 1, sessions: 1 }]);
    expect(roundTrips()).toBeLessThanOrEqual(4);
  } finally {
    await raw.disconnect();
  }
});

function createSpacesSyncApp(args: {
  readonly db: SqlClient;
  readonly includeProfile?: boolean;
}) {
  let ids = 0;
  return createSyncApp({
    resolveAuth: async (_req, sqlClient) => {
      if (sqlClient !== undefined) {
        await sqlClient.query(sql<Record<string, unknown>>`SELECT 1`);
      }
      return {
        actorId: ACTOR,
        deviceId: ACTOR,
        accountId: null,
        isAnon: true,
      };
    },
    getSql: () => args.db,
    queries: {},
    mutations: mutationRegistry(
      args.includeProfile === true
        ? [startSpaceMutation, ensureProfileMutation]
        : [startSpaceMutation]
    ),
    contentRulesAt: () => ({ checkWrite: () => ({ allowed: true }) }),
    now: () => NOW,
    createId: () => `save-${++ids}`,
    pubsub: connectedPubsub(),
    rowImageFanout: true,
    topicMap: defineTopicMap({
      ...SPACES_TOPIC_MAP,
      ...FRIENDS_TOPIC_MAP,
      ...(args.includeProfile === true
        ? { ...PROFILE_TOPIC_MAP, profile: composedProfileEntry() }
        : {}),
    }),
    nextCheckpoint: () => '1',
  });
}

test('startSpace with pubsub and SPACES_TOPIC_MAP confirms in 3 waves without a post-write friends_friendships round trip', async () => {
  const raw = await openConformanceDb([...SPACE_TABLES, ...FRIENDS_TABLES]);
  try {
    await reconcileSqliteSchema(raw, syncEngineServerSchema);
    await reconcileOutbox(raw);
    const { db, roundTrips, commitWave, statements } = countRoundTrips(raw);
    const app = createSpacesSyncApp({ db });
    const response = await app.request(
      'http://test/mutations',
      postMutationsRequest([
        {
          id: 'start-pubsub',
          name: 'startSpace',
          args: { spaceId: SPACE },
          seq: 1,
        },
      ])
    );

    expect(await response.json()).toMatchObject({
      verdicts: [{ mutationId: 'start-pubsub', status: 'applied' }],
      topicPushSeqs: { [`room:${SPACE}`]: '1', [`user:${ACTOR}`]: '1' },
    });
    expect(roundTrips()).toBeLessThanOrEqual(3);
    expect(commitWave()).toBe(roundTrips());
    const friendReads = statements().filter((s) =>
      s.text.includes('FROM friends_friendships')
    );
    const spaceWrite = statements().find((s) =>
      s.text.startsWith('INSERT INTO spaces ')
    );
    expect(friendReads).toHaveLength(1);
    expect(friendReads[0]?.wave).toBeLessThan(spaceWrite?.wave ?? 0);
  } finally {
    await raw.disconnect();
  }
});

test('batched [startSpace, ensureProfile] prefetches profile topics and commits on the final write wave', async () => {
  const raw = await openConformanceDb([
    ...SPACE_TABLES,
    ...FRIENDS_TABLES,
    ...PROFILE_TABLES,
  ]);
  try {
    await reconcileSqliteSchema(raw, syncEngineServerSchema);
    await reconcileOutbox(raw);
    const { db, roundTrips, commitWave, statements } = countRoundTrips(raw);
    const app = createSpacesSyncApp({ db, includeProfile: true });
    const response = await app.request(
      'http://test/mutations',
      postMutationsRequest([
        {
          id: 'start-batch',
          name: 'startSpace',
          args: { spaceId: SPACE },
          seq: 1,
        },
        { id: 'profile-batch', name: 'ensureProfile', args: {}, seq: 2 },
      ])
    );

    expect(await response.json()).toMatchObject({
      verdicts: [
        { mutationId: 'start-batch', status: 'applied' },
        { mutationId: 'profile-batch', status: 'applied' },
      ],
      topicPushSeqs: { [`room:${SPACE}`]: '1', [`user:${ACTOR}`]: '1' },
    });
    expect(roundTrips()).toBeLessThanOrEqual(6);
    expect(commitWave()).toBe(roundTrips());
    const profileWrite = statements().find((s) =>
      s.text.startsWith('INSERT INTO profile ')
    );
    const postWriteReads = statements().filter(
      (s) => s.wave > (profileWrite?.wave ?? 0) && s.text.startsWith('SELECT ')
    );
    expect(postWriteReads).toEqual([]);
  } finally {
    await raw.disconnect();
  }
});
