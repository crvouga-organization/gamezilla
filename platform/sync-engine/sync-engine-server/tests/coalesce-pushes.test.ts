import { expect, test } from 'bun:test';
import type {
  PubSub,
  PubSubBatchMessage,
} from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import { mergePushMessages } from '@platform/sync-engine-server/coalesce-pushes';
import {
  publishPushMessages,
  withCoalescedPushes,
} from '@platform/sync-engine-server/notify-channels';
import type { PushMessage } from '@platform/sync-engine-shared/v2';

function recordingPubSub() {
  const singles: PubSubBatchMessage[] = [];
  const batches: (readonly PubSubBatchMessage[])[] = [];
  const pubsub: PubSub = {
    async publish(topic, data) {
      singles.push({ topic, data });
    },
    async publishBatch(messages) {
      batches.push(messages);
    },
    subscribe: () => () => {},
    status: () => 'connected',
    onStatus: () => () => {},
    close: () => {},
  };
  return { pubsub, singles, batches };
}

test('mergePushMessages coalesces contiguous pushes, unions tables, and keeps latest row images', () => {
  const merged = mergePushMessages(
    {
      pushSeq: '8',
      tables: ['chess_opponent_searches'],
      rows: {
        chess_opponent_searches: [{ id: 'bob', standing: 'waiting' }],
      },
      checkpoint: '100',
    },
    {
      pushSeq: '9',
      tables: ['chess_multiplayer_players', 'chess_opponent_searches'],
      rows: {
        chess_multiplayer_players: [{ id: 'bob', game_id: 'match-1' }],
        chess_opponent_searches: [{ id: 'bob', standing: 'matched' }],
      },
      checkpoint: '200',
    }
  );
  expect(merged).toEqual({
    pushSeq: '9',
    coversFromPushSeq: '8',
    tables: ['chess_multiplayer_players', 'chess_opponent_searches'],
    rows: {
      chess_multiplayer_players: [{ id: 'bob', game_id: 'match-1' }],
      chess_opponent_searches: [{ id: 'bob', standing: 'matched' }],
    },
    checkpoint: '200',
  });
});

test('mergePushMessages drops coversFromPushSeq and rows on a non-contiguous gap', () => {
  const merged = mergePushMessages(
    {
      pushSeq: '8',
      tables: ['chess_opponent_searches'],
      rows: { chess_opponent_searches: [{ id: 'bob', standing: 'waiting' }] },
      checkpoint: '100',
    },
    {
      pushSeq: '10',
      tables: ['chess_multiplayer_games'],
      rows: { chess_multiplayer_games: [{ id: 'match-1' }] },
      checkpoint: '200',
    }
  );
  expect(merged).toEqual({
    pushSeq: '10',
    tables: ['chess_multiplayer_games', 'chess_opponent_searches'],
    checkpoint: '200',
  });
});

test('mergePushMessages omits rows for any table that had an un-imaged change', () => {
  const merged = mergePushMessages(
    {
      pushSeq: '8',
      tables: ['chess_opponent_searches'],
      rows: { chess_opponent_searches: [{ id: 'bob', standing: 'waiting' }] },
    },
    {
      pushSeq: '9',
      tables: ['chess_multiplayer_games', 'chess_opponent_searches'],
      rows: { chess_opponent_searches: [{ id: 'bob', standing: 'matched' }] },
    }
  );
  expect(merged).toEqual({
    pushSeq: '9',
    coversFromPushSeq: '8',
    tables: ['chess_multiplayer_games', 'chess_opponent_searches'],
    rows: { chess_opponent_searches: [{ id: 'bob', standing: 'matched' }] },
  });
});

test('withCoalescedPushes sends one batch per distinct topic and filters outbox tablesByTopic', async () => {
  const { pubsub, singles, batches } = recordingPubSub();
  await withCoalescedPushes(pubsub, async () => {
    await publishPushMessages({
      pubsub,
      pushSeqs: new Map<Topic, string>([['user:bob', '8']]),
      tablesByTopic: new Map<Topic, ReadonlySet<string>>([
        ['user:bob', new Set(['chess_opponent_searches'])],
      ]),
      rowsByTopic: new Map([
        [
          'user:bob' as Topic,
          { chess_opponent_searches: [{ id: 'bob', standing: 'waiting' }] },
        ],
      ]),
      checkpoint: '100',
      label: 'beginOpponentSearch',
    });
    await publishPushMessages({
      pubsub,
      pushSeqs: new Map<Topic, string>([
        ['user:alice', '9'],
        ['user:bob', '9'],
      ]),
      tables: [
        'chess_multiplayer_games',
        'chess_opponent_searches',
        'outbox_deliveries',
        'outbox_events',
      ],
      tablesByTopic: new Map<Topic, ReadonlySet<string>>([
        [
          'user:alice',
          new Set(['chess_multiplayer_games', 'chess_opponent_searches']),
        ],
        [
          'user:bob',
          new Set(['chess_multiplayer_games', 'chess_opponent_searches']),
        ],
      ]),
      checkpoint: '200',
      label: 'outbox-drain',
    });
  });

  expect(singles).toEqual([]);
  expect(batches).toHaveLength(1);
  const sent = new Map(
    (batches[0] ?? []).map(({ topic, data }) => [topic, data as PushMessage])
  );
  expect(sent.size).toBe(2);
  expect(sent.get('user:alice')).toEqual({
    pushSeq: '9',
    tables: ['chess_multiplayer_games', 'chess_opponent_searches'],
    checkpoint: '200',
  });
  expect(sent.get('user:bob')).toEqual({
    pushSeq: '9',
    coversFromPushSeq: '8',
    tables: ['chess_multiplayer_games', 'chess_opponent_searches'],
    checkpoint: '200',
  });
});

test('withCoalescedPushes flushes committed mutation pushes even if post-commit work throws', async () => {
  const { pubsub, singles, batches } = recordingPubSub();
  await expect(
    withCoalescedPushes(pubsub, async () => {
      await publishPushMessages({
        pubsub,
        pushSeqs: new Map<Topic, string>([['user:alice', '8']]),
        tables: ['chess_opponent_searches'],
      });
      throw new Error('outbox failure');
    })
  ).rejects.toThrow('outbox failure');
  expect(batches).toEqual([]);
  expect(singles).toEqual([
    {
      topic: 'user:alice',
      data: { pushSeq: '8', tables: ['chess_opponent_searches'] },
    },
  ]);
});
