import { expect, test } from 'bun:test';
import { NameAttr, RatingAttr } from '@platform/matchmaking-harness/attrs';
import {
  requestArrivesAgain,
  stop,
  wait,
} from '@platform/matchmaking-harness/matchmaking-actions';
import { lastBegin } from '@platform/matchmaking-harness/matchmaking-requests';
import {
  participantIds,
  statusOf,
} from '@platform/matchmaking-harness/observations';
import { expectStatus } from '@platform/matchmaking-harness/result-guards';
import {
  MATCHMAKING_TARGET,
  matchmakingSetup,
} from '@platform/matchmaking-harness/system';

test('two devices begin through the public port and retain one owned wait', async () => {
  await using s = await MATCHMAKING_TARGET.open(
    matchmakingSetup('owned-devices', { servers: 3 })
  );
  await s.apply(wait, {
    person: 'alice',
    ref: 'phone',
    via: 'server',
    server: 0,
    requestId: 'phone-1',
    rating: 1000,
    range: 50,
  });
  await s.apply(wait, {
    person: 'alice',
    ref: 'computer',
    via: 'server',
    server: 2,
    requestId: 'computer-1',
    rating: 1500,
    range: 50,
  });
  const ids = await s.read(participantIds);
  expect(ids['computer']).toBe(ids['phone']);
  expect(expectStatus(await s.read(statusOf, 'computer'))?.data).toEqual({
    ...NameAttr('alice'),
    ...RatingAttr(1000),
  });
});

test('an earlier begin replay keeps its stopped identity after a newer begin', async () => {
  await using s = await MATCHMAKING_TARGET.open(
    matchmakingSetup('owned-retry', { servers: 3 })
  );
  await s.apply(wait, {
    person: 'alice',
    ref: 'earlier',
    via: 'server',
    server: 0,
    requestId: 'begin-1',
    rating: 1000,
    range: 50,
  });
  await s.apply(stop, {
    person: 'alice',
    via: 'server',
    server: 1,
    whose: { of: 'alice', back: 0 },
  });
  await s.apply(wait, {
    person: 'alice',
    ref: 'newer',
    via: 'server',
    server: 2,
    requestId: 'begin-2',
    rating: 1500,
    range: 50,
  });
  await s.apply(requestArrivesAgain, 2, 1);
  const ids = await s.read(participantIds);
  expect((await s.read(lastBegin))?.participantId).toBe(ids['earlier']);
  expect(await s.read(statusOf, 'earlier')).toBeNull();
  expect(expectStatus(await s.read(statusOf, 'newer'))?.status).toBe('waiting');
});
