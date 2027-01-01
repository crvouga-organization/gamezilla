import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { publishPushMessages } from '@platform/sync-engine-server/notify-channels';
import { prepareMutationPush } from '@platform/sync-engine-server/prepare-mutation-push';
import { readChangeNumbers } from '@platform/sync-engine-server/topic-positions';
import {
  ownerChangeIds,
  ownerTopic,
} from '@platform/sync-engine-shared/owner-changes';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import { takeMultiplayerDeviceControlMutation } from '@product/game-matchmaking-shared/multiplayer-device-control';
import { preparedOpponentSearchMutation } from '@product/game-matchmaking-shared/prepared-opponent-search';
import { MULTIPLAYER_TOPIC_MAP } from '@product/match-projection-shared/topic-map';
import { startSpaceMutation } from '@product/spaces-shared/start-space-mutation';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import {
  activate,
  openSearch,
  prepare,
} from './prepared-opponent-search-fixture';

const CONTROL = 'chess_multiplayer_device_control';
const SEARCH = 'chess_opponent_searches';
type Fixture = Awaited<ReturnType<typeof openSearch>>;

async function ready({ db }: Fixture) {
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  await reconcileSqliteSchema(db, registerTables(SPACES_TABLES));
}

function pushFor(
  { db, env }: Fixture,
  capture: WriteCaptureSnapshot,
  rowImageFanout = true
) {
  return prepareMutationPush({
    db,
    auth: env,
    captures: [capture],
    topicMap: MULTIPLAYER_TOPIC_MAP,
    rowImageFanout,
    now: () => env.serverNow().getTime(),
  });
}

async function delivered(
  push: Awaited<ReturnType<typeof prepareMutationPush>>
) {
  const messages = new Map<string, unknown>();
  await publishPushMessages({
    ...push,
    pubsub: {
      async publish(topic, data) {
        messages.set(topic, data);
      },
      subscribe: () => () => {},
      status: () => 'connected',
      onStatus: () => () => {},
      close() {},
    },
  });
  return messages;
}

test('the first control claim delivers the waiting search and a private control notice together', async () => {
  await using f = await openSearch();
  const { db, env } = f;
  await ready(f);
  await f.run(preparedOpponentSearchMutation, prepare);
  const capture = await db.transaction(async (raw) => {
    const { tx, getCapture } = wrapMutationDb(raw, env);
    await preparedOpponentSearchMutation.run({ tx, env }, activate);
    return getCapture();
  });
  expect(capture.images[CONTROL]).toHaveLength(1);
  expect(capture.images[SEARCH]).toMatchObject([{ standing: 'waiting' }]);
  const push = await pushFor(f, capture);
  const owner = ownerTopic(env.actorId);
  expect(push.tablesByTopic?.get(owner)).toEqual(new Set([CONTROL, SEARCH]));
  expect(await delivered(push)).toEqual(
    new Map([
      [
        owner,
        {
          pushSeq: '1',
          tables: [CONTROL, SEARCH],
          rows: { [SEARCH]: capture.images[SEARCH] },
        },
      ],
    ])
  );
  const ids = ownerChangeIds(owner, new Set([CONTROL]));
  expect(await readChangeNumbers(db, ids)).toEqual(new Map([[ids[0], '1']]));
  const takeover = await db.transaction(async (raw) => {
    const { tx, getCapture } = wrapMutationDb(raw, env);
    await takeMultiplayerDeviceControlMutation.run(
      { tx, env },
      { clientId: 'laptop', token: 'different' }
    );
    return getCapture();
  });
  const next = await pushFor(f, takeover);
  expect(await delivered(next)).toEqual(
    new Map([[owner, { pushSeq: '2', tables: [CONTROL] }]])
  );
  expect(await readChangeNumbers(db, ids)).toEqual(new Map([[ids[0], '2']]));
});

test.each(['chess_multiplayer_hands', 'chess_multiplayer_setups'])(
  '%s still requires a private refresh while peer and room keep only their public board',
  async (table) => {
    await using f = await openSearch();
    await ready(f);
    await f.run(startSpaceMutation, { spaceId: 'studio' });
    const ownerId = f.env.actorId;
    const owner = ownerTopic(ownerId);
    const game = { id: 'one', white_id: ownerId, black_id: 'bob', revision: 3 };
    const images = {
      chess_multiplayer_games: [game],
      [CONTROL]: [
        {
          id: ownerId,
          owner_id: ownerId,
          token_hash: 'proof',
          client_id: 'laptop',
        },
      ],
      [table]: [{ id: 'mine', owner_id: ownerId, secret: 'private' }],
    };
    const push = await pushFor(f, {
      tables: Object.keys(images),
      ids: {},
      images,
    });
    expect(push.rowsByTopic?.has(owner)).toBe(false);
    expect(push.tablesByTopic?.get(owner)).toEqual(
      new Set(Object.keys(images))
    );
    const publicBoard = { chess_multiplayer_games: [game] };
    expect(push.rowsByTopic).toEqual(
      new Map([
        ['user:bob', publicBoard],
        ['room:studio', publicBoard],
      ])
    );
    for (const topic of ['user:bob', 'room:studio'] as const)
      expect(push.tablesByTopic?.get(topic)).toEqual(
        new Set(['chess_multiplayer_games'])
      );
  }
);

test('an epoch-only change keeps the search visible in the owner and room scopes', async () => {
  await using f = await openSearch();
  await ready(f);
  await f.run(startSpaceMutation, { spaceId: 'studio' });
  const owner = ownerTopic(f.env.actorId);
  const rows = {
    [SEARCH]: [{ id: 'search', owner_id: f.env.actorId, standing: 'ended' }],
  };
  const capture = { tables: [CONTROL, SEARCH], ids: {}, images: rows };
  const push = await pushFor(f, capture);
  expect(await delivered(push)).toEqual(
    new Map([
      [owner, { pushSeq: '1', tables: [CONTROL, SEARCH], rows }],
      ['room:studio', { pushSeq: '1', tables: [SEARCH], rows }],
    ])
  );
});

test('control notices follow the row owner even without row delivery', async () => {
  await using f = await openSearch();
  await ready(f);
  const capture = {
    tables: [CONTROL],
    ids: {},
    images: {
      [CONTROL]: [{ id: 'bob', owner_id: 'bob', token_hash: 'proof' }],
    },
  };
  for (const fanout of [true, false]) {
    const push = await pushFor(f, capture, fanout);
    expect(push.rowsByTopic).toBeUndefined();
    expect(await delivered(push)).toEqual(
      new Map([
        ['user:bob', { pushSeq: fanout ? '1' : '2', tables: [CONTROL] }],
      ])
    );
  }
});
