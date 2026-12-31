import { afterEach, expect, test } from 'bun:test';
import {
  DOORBELL_HUB_COUNT,
  doorbellHubName,
  doorbellTopic,
} from '@product/app-module-shared/doorbell';
import {
  homesOfFollowers,
  hubRouteOf,
  setTopicFollowers,
} from '@product/app-pubsub-server/hub-routes';

afterEach(() => setTopicFollowers(undefined));

test('every door routes into the bounded doorbell hub pool', () => {
  const doors = ['space:room-1', 'space:room-2'].map(doorbellTopic);
  expect(doors.map(hubRouteOf)).toEqual(
    doors.map((topic) => ({ hub: doorbellHubName(topic) }))
  );
  const many = Array.from({ length: 100 }, (_, i) =>
    hubRouteOf(doorbellTopic(`space:room-${String(i)}`))
  );
  const hubs = new Set(
    many.map((route) =>
      typeof route === 'object' && 'hub' in route ? route.hub : ''
    )
  );
  expect(hubs.size).toBeGreaterThan(1);
  expect(hubs.size).toBeLessThanOrEqual(DOORBELL_HUB_COUNT);
});

test('a person’s own news goes where that person is connected', () => {
  expect(hubRouteOf('user:one')).toEqual({ home: 'user:one' });
});

test('all other news goes to whoever follows it', () => {
  for (const topic of ['room:space', 'system:client_config'])
    expect(hubRouteOf(topic)).toBe('followers');
});

test('followers are found where they are connected', async () => {
  setTopicFollowers(async () => new Map([['room:space', ['one', 'two']]]));
  expect(await homesOfFollowers(['room:space', 'system:config'])).toEqual(
    new Map([['room:space', ['user:one', 'user:two']]])
  );
});

test('nobody is named while no feature can tell who follows', async () => {
  expect(await homesOfFollowers(['room:space'])).toEqual(new Map());
});
