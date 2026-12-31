import { expect, test } from 'bun:test';
import {
  createActivityWatch,
  newestToTell,
  spaceFeedItemIsMine,
} from '@product/spaces-client/use-space-activity-pill';
import type {
  SpaceFeedEvent,
  SpaceFeedItem,
} from '@product/spaces-shared/space-feed';

function item(
  seq: number,
  event: SpaceFeedEvent,
  actorId: string | null = null
): SpaceFeedItem {
  return { id: `${seq}:0`, seq, at: seq * 1000, actorId, event };
}

const joined = (seq: number, personId: string) =>
  item(seq, { kind: 'joined', personId });
const aliceJoined = (seq: number) => joined(seq, 'alice');
const bobJoined = (seq: number) => joined(seq, 'bob');

test('what was in the feed when the space synced is history, never told', () => {
  const watch = createActivityWatch();
  expect(
    watch({ items: [bobJoined(1)], synced: true, me: 'alice' })
  ).toBeNull();
  expect(
    watch({ items: [bobJoined(1)], synced: true, me: 'alice' })
  ).toBeNull();
});

test('nothing is told, and nothing is history, until the space has synced', () => {
  const watch = createActivityWatch();
  expect(
    watch({ items: [bobJoined(1)], synced: false, me: 'alice' })
  ).toBeNull();
  expect(
    watch({ items: [bobJoined(1)], synced: true, me: 'alice' })
  ).toBeNull();
  const carol = item(2, { kind: 'joined', personId: 'carol' });
  expect(
    watch({ items: [bobJoined(1), carol], synced: true, me: 'alice' })
  ).toBe(carol);
});

test('an important thing after syncing is told once', () => {
  const watch = createActivityWatch();
  watch({ items: [], synced: true, me: 'alice' });
  const bob = bobJoined(2);
  const items = [aliceJoined(1), bob];
  expect(watch({ items, synced: true, me: 'alice' })).toBe(bob);
  expect(watch({ items, synced: true, me: 'alice' })).toBeNull();
});

// regression: guest-told-what-happened-before-joining
test('what happened before the viewer joined is history, though it arrives after', () => {
  const me = 'bob';
  const started = item(4, { kind: 'game-started' });
  const history = [aliceJoined(1), started, bobJoined(8)];
  const watch = createActivityWatch();
  expect(watch({ items: [], synced: true, me })).toBeNull();
  expect(watch({ items: history, synced: true, me })).toBeNull();
  const carol = joined(9, 'carol');
  expect(watch({ items: [...history, carol], synced: true, me })).toBe(carol);
});

test('history that arrives before the viewer’s own arrival is not told either', () => {
  const me = 'bob';
  const history = [aliceJoined(1), item(4, { kind: 'game-started' })];
  const watch = createActivityWatch();
  watch({ items: [], synced: true, me });
  expect(watch({ items: history, synced: true, me })).toBeNull();
  const arrived = [...history, bobJoined(8)];
  expect(watch({ items: arrived, synced: true, me })).toBeNull();
  const left = item(9, { kind: 'left', personId: 'alice' });
  expect(watch({ items: [...arrived, left], synced: true, me })).toBe(left);
});

test('moves and a name change are in the feed but are not told', () => {
  const watch = createActivityWatch();
  watch({ items: [aliceJoined(1)], synced: true, me: 'alice' });
  expect(
    watch({
      items: [
        aliceJoined(1),
        item(2, { kind: 'game-move', personId: 'bob', move: 'e4', moves: 1 }),
        item(3, { kind: 'renamed', title: 'Friday' }, 'bob'),
        item(4, { kind: 'away', personId: 'bob' }),
      ],
      synced: true,
      me: 'alice',
    })
  ).toBeNull();
});

test('several at once are told by the newest important one', () => {
  const items = [
    item(1, { kind: 'game-started' }),
    item(2, { kind: 'game-move', personId: 'bob', move: 'e4', moves: 1 }),
    item(3, { kind: 'left', personId: 'carol' }),
    item(4, { kind: 'away', personId: 'dan' }),
  ];
  expect(newestToTell(items, 0, 'alice')).toBe(items[2] ?? null);
  expect(newestToTell(items, 3, 'alice')).toBeNull();
});

test('what the viewer did themself is not told to them', () => {
  const me = 'alice';
  expect(
    spaceFeedItemIsMine(item(1, { kind: 'joined', personId: me }), me)
  ).toBe(true);
  expect(
    spaceFeedItemIsMine(
      item(1, { kind: 'removed', personId: 'bob', byId: me }, me),
      me
    )
  ).toBe(true);
  expect(spaceFeedItemIsMine(item(1, { kind: 'game-started' }, me), me)).toBe(
    true
  );
  expect(
    spaceFeedItemIsMine(item(1, { kind: 'joined', personId: 'bob' }), me)
  ).toBe(false);
  expect(spaceFeedItemIsMine(item(1, { kind: 'ended' }), '')).toBe(false);
  expect(
    newestToTell([item(1, { kind: 'joined', personId: me })], 0, me)
  ).toBeNull();
});
