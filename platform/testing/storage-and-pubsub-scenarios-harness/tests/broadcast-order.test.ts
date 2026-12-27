import { expect, test } from 'bun:test';
import { createHubPublisher } from '@platform/pubsub-websocket-server/hub-publisher';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { startBroadcast } from '../src/broadcast-world';
import { personAt } from '../src/invited-people';

test('a stalled listener hears accepted publications in the same topic order as a live listener', async () => {
  const session = await virtualTimeRuntime().open(11);
  try {
    const world = await startBroadcast(session, {});
    const live: unknown[] = [];
    const stalled: unknown[] = [];
    personAt(world, 0).pubsub.subscribe('lobby', (data) => live.push(data));
    personAt(world, 1).pubsub.subscribe('lobby', (data) => stalled.push(data));
    await session.waitForIdle();
    const release = world.hub.hold(1, 1_000);
    const server = createHubPublisher(world.hub.namespaceFor(() => () => {}));
    session.onDispose(() => server.close());
    await Promise.all([
      server.publish('lobby', 'first'),
      session.waitForIdle(),
    ]);
    expect(live).toEqual(['first']);
    await Promise.all([
      server.publishBatch?.([
        { topic: 'lobby', data: 'second' },
        { topic: 'room:red', data: 'another topic' },
        { topic: 'lobby', data: 'third' },
      ]),
      session.waitForIdle(),
    ]);
    const peer = personAt(world, 2).pubsub;
    await peer.publish('lobby', 'fourth');
    await peer.publish('lobby', 'fifth');
    await session.waitForIdle();
    const expected = ['first', 'second', 'third', 'fourth', 'fifth'];
    expect(live).toEqual(expected);
    expect(stalled).toEqual([]);
    release();
    await session.waitForIdle();
    expect(stalled).toEqual(expected);
  } finally {
    await session.dispose();
  }
});
