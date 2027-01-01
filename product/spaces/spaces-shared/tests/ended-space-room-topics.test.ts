import { expect, test } from 'bun:test';
import { topicsFromHeldRows } from '@platform/sync-engine-shared/topic-map';
import { spaceByLink } from '@product/spaces-shared/space-queries';
import { SPACES_TOPIC_MAP } from '@product/spaces-shared/topic-map';

const CTX = {
  actorId: 'me',
  deviceId: 'phone',
  accountId: 'me',
  isAnon: false,
};

const spaces = [
  { id: 'live', ended_at: null },
  { id: 'over', ended_at: '2026-10-19T00:00:00.000Z' },
];

const memberships = [
  { id: 'm1', space_id: 'live', user_id: 'me' },
  { id: 'm2', space_id: 'over', user_id: 'me' },
  { id: 'm3', space_id: 'live', user_id: 'friend' },
];

test('a person subscribes to the rooms of live spaces only', () => {
  expect(
    topicsFromHeldRows({
      topicMap: SPACES_TOPIC_MAP,
      liveRowsByTable: { spaces_users: memberships },
      held: { spaces, spaces_users: memberships },
      entryTopics: [],
      ctx: CTX,
    })
  ).toEqual(['room:live']);
});

test('a membership whose space is not held yet still subscribes', () => {
  expect(
    topicsFromHeldRows({
      topicMap: SPACES_TOPIC_MAP,
      liveRowsByTable: { spaces_users: memberships },
      held: { spaces_users: memberships },
      entryTopics: [],
      ctx: CTX,
    })
  ).toEqual(['room:live', 'room:over']);
});

test('following a link adds the room only when the viewer joins, even on an open connection', () => {
  const { entryChannel } = spaceByLink;
  if (!entryChannel) throw new Error('Missing link channels');
  const entryTopics = entryChannel({ spaceId: 'live' }, CTX);
  const subscriptions = (seats: typeof memberships) => {
    const held = { spaces, spaces_users: seats };
    return topicsFromHeldRows({
      topicMap: SPACES_TOPIC_MAP,
      liveRowsByTable: held,
      held,
      entryTopics,
      ctx: CTX,
    });
  };
  const preview = subscriptions(memberships.filter((m) => m.user_id !== 'me'));
  expect(preview).toEqual(['user:me']);
  const joined = subscriptions(memberships);
  expect(joined).toContain('user:me');
  expect(joined.filter((topic) => !preview.includes(topic))).toEqual([
    'room:live',
  ]);
});
