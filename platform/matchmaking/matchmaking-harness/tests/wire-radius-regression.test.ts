import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { httpStatus } from '@platform/matchmaking-harness/http';
import {
  pairUp,
  wait,
} from '@platform/matchmaking-harness/matchmaking-actions';
import { lastHttp } from '@platform/matchmaking-harness/observations';
import {
  expectHttp,
  isJoinResult,
  isStatusResult,
} from '@platform/matchmaking-harness/result-guards';
import {
  MATCHMAKING_TARGET,
  matchmakingSetup,
} from '@platform/matchmaking-harness/system';

test('Alice accepts five points over HTTP while Bob fifty points away accepts two hundred', async () => {
  await using s = await MATCHMAKING_TARGET.open(
    matchmakingSetup('wire-radius', { servers: 3 })
  );
  await s.apply(wait, {
    person: 'alice',
    via: 'http',
    requestId: 'alice-1',
    rating: 1000,
    range: 5,
  });
  const alice = expectHttp(await s.read(lastHttp), isJoinResult).body;
  await s.apply(wait, {
    person: 'bob',
    via: 'http',
    requestId: 'bob-1',
    rating: 1050,
    range: 200,
  });
  await s.apply(pairUp, 0);
  await s.apply(
    httpStatus,
    'alice',
    present(alice.participantId, 'Alice joined')
  );
  const view = expectHttp(await s.read(lastHttp), isStatusResult);
  expect(view.status).toBe(200);
  expect(view.body.status).toBe('waiting');
});
