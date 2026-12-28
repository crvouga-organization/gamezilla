import type { DecisionPlan } from '@platform/test-runtime-shared/decisions';
import type { NetworkFaults } from '@platform/test-runtime-shared/network-state';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';

export const HARSH_NETWORK: NetworkFaults = {
  latencyMeanMs: 6,
  latencyJitterMs: 5,
  dropProbability: 0.2,
  duplicateProbability: 0.25,
  reorderWindowMs: 9,
  partitionProbability: 0.02,
  healProbability: 0.3,
};

const NODES = ['a', 'b', 'c'] as const;
const ROUNDS = 25;

export async function gossip(
  seed: number,
  faults: NetworkFaults,
  plan?: DecisionPlan,
  recovering = false
) {
  const session = await virtualTimeRuntime({ network: faults }).open(
    seed,
    plan
  );
  if (recovering) {
    session.startRecovery?.();
    session.network.restore(faults);
  }
  const heard: string[] = [];
  for (const node of NODES)
    session.network.register(node, (payload) => {
      heard.push(
        `${node}<${String(payload)}@${String(session.ports.clock.now())}`
      );
      const hops = Number(String(payload).split(':')[1]);
      if (hops < 3)
        session.network.send(
          node,
          NODES[(NODES.indexOf(node) + hops + 1) % NODES.length] ?? 'a',
          `${String(payload).split(':')[0] ?? ''}:${String(hops + 1)}`
        );
    });
  for (let round = 0; round < ROUNDS; round++) {
    for (const node of NODES)
      session.network.send(
        node,
        NODES[(NODES.indexOf(node) + 1) % NODES.length] ?? 'a',
        `${node}${String(round)}:0`
      );
    await session.advanceTime(4);
  }
  await session.advanceTime(500);
  const trace = session.trace?.records() ?? [];
  const log = session.decisions();
  await session.dispose();
  return { heard, trace, log };
}
