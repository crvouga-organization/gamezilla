import { expect, test } from 'bun:test';
import { RatingAttr } from '@pkgs/matchmaking-root-harness-ts/attrs';
import {
  pairUp,
  wait,
} from '@pkgs/matchmaking-root-harness-ts/matchmaking-actions';
import { statusOf } from '@pkgs/matchmaking-root-harness-ts/observations';
import { expectStatus } from '@pkgs/matchmaking-root-harness-ts/result-guards';
import {
  MATCHMAKING_TARGET,
  matchmakingSetup,
} from '@pkgs/matchmaking-root-harness-ts/system';

test('an earlier incompatible choice cannot hide a complete group', async () => {
  await using s = await MATCHMAKING_TARGET.open(
    matchmakingSetup('complete-group', { servers: 3 })
  );
  const people = [
    { person: 'bob', rating: 1050, range: 200 },
    { person: 'alice', rating: 1000, range: 50 },
    { person: 'carol', rating: 1100, range: 200 },
    { person: 'dave', rating: 1150, range: 200 },
  ];
  for (const person of people) {
    await s.apply(wait, { ...person, via: 'server', groupSize: 3 });
    await s.advanceTime(1);
  }
  await s.apply(pairUp, 2);
  const bob = expectStatus(await s.read(statusOf, 'bob'));
  const carol = expectStatus(await s.read(statusOf, 'carol'));
  const dave = expectStatus(await s.read(statusOf, 'dave'));
  expect(bob?.status).toBe('matched');
  expect(carol?.status).toBe('matched');
  expect(dave?.status).toBe('matched');
  if (
    bob?.status !== 'matched' ||
    carol?.status !== 'matched' ||
    dave?.status !== 'matched'
  )
    return;
  expect(new Set([bob.matchId, carol.matchId, dave.matchId]).size).toBe(1);
  expect(bob.peers).toHaveLength(2);
  expect(expectStatus(await s.read(statusOf, 'alice'))?.status).toBe('waiting');
});

test('a per-person range is not pruned by the host default radius', async () => {
  await using s = await MATCHMAKING_TARGET.open(
    matchmakingSetup('formula-radius', {
      servers: 3,
      schema: { primaryNumericKey: RatingAttr.key },
    })
  );
  for (const person of [
    { name: 'alice', rating: 1000 },
    { name: 'bob', rating: 1199 },
  ]) {
    await s.apply(wait, {
      person: person.name,
      via: 'server',
      rating: person.rating,
      range: 200,
    });
  }
  await s.apply(pairUp, 1);
  expect(expectStatus(await s.read(statusOf, 'alice'))?.status).toBe('matched');
  expect(expectStatus(await s.read(statusOf, 'bob'))?.status).toBe('matched');
});
