import '@product/test-world-harness/preload';
import { expect, test } from 'bun:test';
import { startSpace } from '@product/spaces-harness/space-actions';
import { openSpaceLinkOnDevice } from '@product/spaces-harness/space-link';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, pollUntil } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { openHarness } from '@product/test-world-harness/open-harness';
import { spacesSystem } from './spaces-system';

const FIRST_MEETING = '/api/identity/anon/ensure';

async function startSpaceOf(s: ProductHarness, host: string): Promise<string> {
  await Promise.resolve(startSpace.act(s, host));
  const link = await readSpaceLink(s, host);
  if (!link) throw new Error(`${host} has no link to the space they started`);
  return link;
}

async function untilInvited(s: ProductHarness, guest: string): Promise<number> {
  const from = s.harness.clock.now();
  const join = (await actorUi(s, guest)).get(Handles.spaceJoin);
  await pollUntil(s, async () => ((await join.isVisible()) ? true : null), {
    maxMs: 30_000,
    description: `the invitation for ${guest}`,
  });
  return s.harness.clock.now() - from;
}

// regression: newcomer-lists-wait-for-a-save
test('a newcomer sees the invitation within seconds, although the server failed when it first met them', async () => {
  await using s = await openHarness(spacesSystem, { mode: 'fast' });
  const seen = await s.read(async (world) => {
    const link = await startSpaceOf(world, 'alice');
    const { requests } = world.harness.loadBalancer;
    let failures = 0;
    requests.set('bob', 'POST', FIRST_MEETING, {
      outcome: 'fail',
      applied: () => {
        failures += 1;
      },
    });
    await openSpaceLinkOnDevice(world, 'bob', link);
    requests.set('bob', 'POST', FIRST_MEETING, null);
    return { failures, waitedMs: await untilInvited(world, 'bob') };
  });
  expect(seen.failures).toBeGreaterThan(0);
  expect(seen.waitedMs).toBeLessThanOrEqual(5_000);
}, 60_000);
