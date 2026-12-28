import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import { roomVirtual } from '@platform/room-harness/boot';
import { RELIABLE_NETWORK } from '@platform/test-runtime-shared/network-state';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { orderedNetwork } from '@product/light-cycles-harness/light-cycles-ordered-network';
import fc from 'fast-check';

type Link = {
  readonly session: Session;
  readonly network: ReturnType<typeof orderedNetwork>;
  readonly received: Map<string, number[]>;
  readonly tapped: number[];
};

function numberPayload(payload: unknown): number {
  if (typeof payload !== 'number')
    throw new Error('an ordered link test carries numeric payloads');
  return payload;
}

async function withLinks(seed: number, check: (links: Link) => Promise<void>) {
  const session = await roomVirtual().open(seed);
  try {
    const tapped: number[] = [];
    const network = orderedNetwork(session, (_from, _to, payload) =>
      tapped.push(numberPayload(payload))
    );
    const received = new Map<string, number[]>();
    for (const id of ['a', 'b']) {
      received.set(id, []);
      network.register(id, (payload) => {
        present(received.get(id), 'received.get(id)').push(
          numberPayload(payload)
        );
      });
    }
    await check({ session, network, received, tapped });
  } finally {
    await session.dispose();
  }
}

async function sendBursts(
  link: Link,
  plan: {
    readonly latency: number;
    readonly jitter: number;
    readonly gaps: readonly number[];
  }
) {
  link.network.setFaults(
    { latencyMeanMs: plan.latency, latencyJitterMs: plan.jitter },
    'to-a'
  );
  const scheduler = link.session.scheduler.underlying;
  for (const [index, gap] of plan.gaps.entries()) {
    link.network.send('server', 'a', index, { key: 'to-a' });
    link.network.send('server', 'b', index, { key: 'to-b' });
    await scheduler.runFor(gap);
  }
  await scheduler.runFor(plan.latency + plan.jitter + 1);
}

test('every frame on a connection arrives once and in order, whatever its latency and jitter', async () => {
  await assertProperty(
    'ordered links',
    fc.asyncProperty(
      fc.integer({ min: 1, max: 1_000_000 }),
      fc.record({
        latency: fc.integer({ min: 0, max: 150 }),
        jitter: fc.integer({ min: 0, max: 80 }),
        gaps: fc.array(fc.integer({ min: 0, max: 30 }), {
          minLength: 1,
          maxLength: 40,
        }),
      }),
      (seed, plan) =>
        withLinks(seed, async (link) => {
          await sendBursts(link, plan);
          const seen = {
            a: present(link.received.get('a'), "link.received.get('a')"),
            b: present(link.received.get('b'), "link.received.get('b')"),
            tapped: link.tapped.length,
            queued: link.network.queued(),
          };
          const sent = [...plan.gaps.keys()];
          expect(seen).toEqual({
            a: sent,
            b: sent,
            tapped: 2 * sent.length,
            queued: 0,
          });
        })
    )
  );
});

test('a held flow waits, an interrupted connection loses what was in flight, and unordered faults are refused', async () => {
  await withLinks(5, async (link) => {
    const scheduler = link.session.scheduler.underlying;
    link.network.hold('to-a');
    link.network.send('server', 'a', 1, { key: 'to-a' });
    await scheduler.runFor(50);
    const whileHeld = [
      ...present(link.received.get('a'), "link.received.get('a')"),
    ];
    link.network.release('to-a');
    await scheduler.runFor(0);
    link.network.setFaults({ latencyMeanMs: 20 }, 'to-b');
    link.network.send('server', 'b', 2, { key: 'to-b' });
    link.network.partition('server', 'b');
    await scheduler.runFor(50);
    const seen = {
      whileHeld,
      a: present(link.received.get('a'), "link.received.get('a')"),
      b: present(link.received.get('b'), "link.received.get('b')"),
      inFlight: link.network.inFlight(),
    };
    expect(seen).toEqual({ whileHeld: [], a: [1], b: [], inFlight: 0 });

    for (const fault of [
      { dropProbability: 0.1 },
      { duplicateProbability: 0.1 },
      { reorderWindowMs: 20 },
    ])
      expect(() => link.network.setFaults(fault)).toThrow(
        'an ordered connection'
      );
  });
});

test('a restored connection carries every frame again, the held ones first', async () => {
  await withLinks(11, async ({ session, network, received }) => {
    const healthy = { ...RELIABLE_NETWORK, latencyMeanMs: 5 };
    network.partition('server', 'b');
    network.hold('to-a');
    network.send('server', 'a', 1, { key: 'to-a' });
    network.setFaults({ latencyMeanMs: 90 }, 'to-a');
    network.restore(healthy);
    network.send('server', 'a', 2, { key: 'to-a' });
    network.send('server', 'b', 3, { key: 'to-b' });
    await session.scheduler.underlying.runFor(5);
    expect(received).toEqual(
      new Map([
        ['a', [1, 2]],
        ['b', [3]],
      ])
    );
    expect(network.faults('to-a')).toEqual(healthy);
  });
});
