import { expect, test } from 'bun:test';
import {
  AdversarialWorld,
  payloadOf,
} from '@platform/room-formal-harness/adversarial-world';

test('nightly seed 1911233803: a restart that fails at boot reports the failure instead of leaving it unhandled', async () => {
  const world = await AdversarialWorld.open();
  world.connect('host');
  world.connect('alice');
  await world.send('host', world.freshId(), payloadOf('claim', 0));
  await world.send('host', world.freshId(), payloadOf('start', 0));
  await world.setAvailability(false);
  world.storage.armCommitFault('after');
  await world.restart();
  await world.advance(1);
  await world.advance(1);
  expect(world.errors).toContain('storage reply lost after commit');
  world.server.dispose();
});
