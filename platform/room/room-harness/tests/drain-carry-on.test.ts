import { expect, test } from 'bun:test';
import { roomVirtual } from '@platform/room-harness/boot';
import { NEARBY } from '@platform/room-harness/connection-faults';
import { wrapRoomNetwork } from '@platform/room-harness/network';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import type { NetworkFaults } from '@platform/test-runtime-shared/network-state';
import { SerialQueue } from '../src/serial-queue';
import type { RoomHarnessClientSlot } from '../src/wait-for-idle';
import { drainRoomHarness } from '../src/wait-for-idle';

const EMPTY_CLIENTS: ReadonlyMap<
  string,
  RoomHarnessClientSlot<RoomState, RoomCommandPayload, RoomEvent>
> = new Map();

function createQueueSendingOnFlush(
  triggerAtFlush: number,
  onTrigger: () => void
): SerialQueue {
  const queue = new SerialQueue();
  let flushes = 0;
  return Object.assign(queue, {
    flush: async () => {
      flushes += 1;
      if (flushes === triggerAtFlush) onTrigger();
      await SerialQueue.prototype.flush.call(queue);
    },
  });
}

function fixedLatency(ms: number): NetworkFaults {
  return {
    latencyMeanMs: ms,
    latencyJitterMs: 0,
    dropProbability: 0,
    duplicateProbability: 0,
    reorderWindowMs: 0,
    partitionProbability: 0,
    healProbability: 0,
  };
}

async function openHarness(seed: bigint, healthy: NetworkFaults) {
  const session = await roomVirtual().open(seed);
  const network = wrapRoomNetwork({
    kernel: session.network,
    scheduler: session.scheduler.underlying,
    delivery: 'socket',
    healthy,
  });
  network.registerClient('alice', () => undefined);
  return { session, network };
}

test('drainRoomHarness carries on when traffic starts during the second idle flush at carryOnAfterMs=0', async () => {
  const { session, network } = await openHarness(1n, NEARBY);
  try {
    const start = session.ports.clock.now();
    const serverQueue = createQueueSendingOnFlush(3, () => {
      network.sendToClient('alice', { kind: 'late' });
    });

    await drainRoomHarness({
      seed: 1n,
      now: () => session.ports.clock.now(),
      network,
      scheduler: session.scheduler.underlying,
      serverQueue,
      clients: EMPTY_CLIENTS,
      carryOnAfterMs: 0,
    });

    expect(session.ports.clock.now()).toBe(start);
    expect(network.netPendingCount()).toBe(1);
  } finally {
    await session.dispose();
  }
});

test('drainRoomHarness carries on at the final round when traffic starts during the second idle flush with positive carryOnAfterMs', async () => {
  const { session, network } = await openHarness(2n, fixedLatency(2));
  try {
    network.sendToClient('alice', { kind: 'initial' });
    const start = session.ports.clock.now();
    const serverQueue = createQueueSendingOnFlush(7, () => {
      network.sendToClient('alice', { kind: 'late' });
    });

    await drainRoomHarness({
      seed: 2n,
      now: () => session.ports.clock.now(),
      network,
      scheduler: session.scheduler.underlying,
      serverQueue,
      clients: EMPTY_CLIENTS,
      carryOnAfterMs: 2,
    });

    expect(session.ports.clock.now()).toBe(start + 2);
    expect(network.netPendingCount()).toBe(1);
  } finally {
    await session.dispose();
  }
});

test('drainRoomHarness still throws drain timeout when carryOnAfterMs is unset and traffic stays in flight', async () => {
  const { session, network } = await openHarness(3n, fixedLatency(1_000));
  try {
    network.sendToClient('alice', { kind: 'slow' });

    await expect(
      drainRoomHarness({
        seed: 3n,
        now: () => session.ports.clock.now(),
        network,
        scheduler: session.scheduler.underlying,
        serverQueue: new SerialQueue(),
        clients: EMPTY_CLIENTS,
      })
    ).rejects.toThrow('drain timeout');
  } finally {
    await session.dispose();
  }
});
