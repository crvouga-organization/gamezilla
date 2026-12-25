import { expect, test } from 'bun:test';
import {
  blockPerson,
  openPersonFromSearch,
} from '@product/friends-harness/person-actions';
import {
  harassmentReportStored,
  localRows,
  noLocalReports,
  sharedBlockStored,
} from '@product/friends-harness/relationship-reads';
import { setupFriendsPair } from '@product/friends-harness/setup-friends-pair';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import { accountIdOf } from '@product/test-world-harness/identity';
import { openHarness } from './open-friends-harness';

const resizeProfile = scenarioAction({
  name: 'resizeProfile',
  act: async (s, width: number, height: number) => {
    const device = s.actors.get('alice');
    if (!device) throw new Error('Missing Alice’s device');
    await device.setViewport({ width, height });
    await s.session.waitForIdle();
  },
});

test.each([
  [390, 844],
  [1440, 900],
])(
  'reporting harassment at %i×%i syncs the block and keeps the reason on the server',
  async (width, height) => {
    await using s = await openHarness();
    await setupFriendsPair(s);
    const alice = await s.read(accountIdOf, 'alice');
    const bob = await s.read(accountIdOf, 'bob');
    if (!alice || !bob) throw new Error('Expected signed-in friends');
    await s.apply(openPersonFromSearch, 'alice', 'bob');
    await s.apply(resizeProfile, width, height);
    await s.apply(blockPerson, 'alice', 'bob', 'harassment');
    expect(await s.until((h) => sharedBlockStored(h, alice, bob))).toBe(true);
    expect(await s.read(harassmentReportStored, 'alice', 'bob')).toBe(true);
    await s.until(async (h) =>
      (await localRows(h, 'bob')).blocks.has(`${alice}>${bob}`)
    );
    expect(await s.read(noLocalReports, 'alice')).toBe(true);
    expect(await s.read(noLocalReports, 'bob')).toBe(true);
  },
  30000
);
