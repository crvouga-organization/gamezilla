import { expect, test } from 'bun:test';
import { NameAttr, RatingAttr } from '@pkgs/matchmaking-root-harness-ts/attrs';
import {
  requestArrivesAgain,
  stop,
  wait,
} from '@pkgs/matchmaking-root-harness-ts/matchmaking-actions';
import {
  lastBegin,
  participantIds,
  statusOf,
} from '@pkgs/matchmaking-root-harness-ts/observations';
import { expectStatus } from '@pkgs/matchmaking-root-harness-ts/result-guards';
import {
  MATCHMAKING_TARGET,
  matchmakingSetup,
} from '@pkgs/matchmaking-root-harness-ts/system';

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
