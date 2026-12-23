import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { httpStatus } from '@pkgs/matchmaking-root-harness-ts/http';
import {
  pairUp,
  wait,
} from '@pkgs/matchmaking-root-harness-ts/matchmaking-actions';
import { lastHttp } from '@pkgs/matchmaking-root-harness-ts/observations';
import {
  expectHttp,
  isJoinResult,
  isStatusResult,
} from '@pkgs/matchmaking-root-harness-ts/result-guards';
import {
  MATCHMAKING_TARGET,
  matchmakingSetup,
} from '@pkgs/matchmaking-root-harness-ts/system';

// regression: matchmaking-incomplete-wait-blocks-pairing
test('a wait missing its rating cannot block two compatible people', async () => {
  await using s = await MATCHMAKING_TARGET.open(
    matchmakingSetup('incomplete-wait', { servers: 1 })
  );
  const people = [
    { person: 'carol', rating: null },
    { person: 'alice', rating: 1000 },
    { person: 'bob', rating: 1050 },
  ];
  const ids = new Map<string, string>();
  for (const { person, rating } of people) {
    await s.apply(wait, {
      person,
      via: 'http',
      requestId: `${person}-1`,
      rating,
      range: 200,
    });
    const joined = expectHttp(await s.read(lastHttp), isJoinResult).body;
    ids.set(person, present(joined.participantId, 'joined.participantId'));
    await s.advanceTime(1);
  }
  await s.apply(pairUp, 0);
  const statusFor = async (person: string): Promise<string | undefined> => {
    await s.apply(httpStatus, person, present(ids.get(person), 'joined wait'));
    return expectHttp(await s.read(lastHttp), isStatusResult).body.status;
  };
  expect(await statusFor('alice')).toBe('matched');
  expect(await statusFor('bob')).toBe('matched');
  expect(await statusFor('carol')).toBe('waiting');
});
