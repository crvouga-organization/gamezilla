import { expect, test } from 'bun:test';
import { ModeAttr, RegionAttr } from '@platform/matchmaking-harness/attrs';
import {
  pairUp,
  wait,
} from '@platform/matchmaking-harness/matchmaking-actions';
import { statusOf } from '@platform/matchmaking-harness/observations';
import { expectStatus } from '@platform/matchmaking-harness/result-guards';
import {
  MATCHMAKING_TARGET,
  matchmakingSetup,
} from '@platform/matchmaking-harness/system';

// regression: matchmaking-pool-signature-collision
test('pools whose values contain the old separator stay distinct', async () => {
  await using s = await MATCHMAKING_TARGET.open(
    matchmakingSetup('pool-signature-collision', {
      servers: 1,
      schema: { partitionKeys: [RegionAttr.key, ModeAttr.key] },
    })
  );
  const people = [
    { person: 'alice', region: 'a\u001fb', mode: '' },
    { person: 'bob', region: 'a', mode: 'b\u001f' },
  ];
  for (const { person, region, mode } of people) {
    await s.apply(wait, {
      person,
      via: 'server',
      rating: 1000,
      range: 200,
      region,
      mode,
    });
  }
  await s.apply(pairUp, 0);
  expect(expectStatus(await s.read(statusOf, 'alice'))?.status).toBe('waiting');
  expect(expectStatus(await s.read(statusOf, 'bob'))?.status).toBe('waiting');
});
