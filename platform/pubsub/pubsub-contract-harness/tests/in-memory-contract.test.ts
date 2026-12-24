import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { runPubSubContractTests } from '@platform/pubsub-contract-harness/contract';
import {
  createInMemoryBus,
  createInMemoryPubSub,
  InMemoryPubSub,
} from '@platform/pubsub-shared/in-memory';

const logger = createNoopLogger();

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 32; i += 1) await Promise.resolve();
}

const PUMP_STEP_LIMIT = 100_000;

function selfAdvancingHarnessClock(): { clock: Clock; timers: Timers } {
  const harness = createHarnessClock();
  let pumping = false;
  const pump = async (): Promise<void> => {
    if (pumping) return;
    pumping = true;
    try {
      for (let step = 0; step < PUMP_STEP_LIMIT; step += 1) {
        await flushMicrotasks();
        const due = harness.clock.nextDueAt();
        if (due === null) return;
        harness.clock.set(Math.max(due, harness.clock.now()));
      }
      throw new Error('harness clock pump did not quiesce');
    } finally {
      pumping = false;
    }
  };
  return {
    clock: harness.clock,
    timers: {
      ...harness.timers,
      setTimeout: (fn, ms) => {
        const handle = harness.timers.setTimeout(fn, ms);
        void pump();
        return handle;
      },
    },
  };
}

runPubSubContractTests(
  'in-memory',
  async () => {
    const bus = createInMemoryBus();
    return {
      make: async () => createInMemoryPubSub({ bus, logger }),
      injectMalformedInbound: async (subscriber, topic) => {
        if (!(subscriber instanceof InMemoryPubSub)) {
          throw new Error('expected InMemoryPubSub');
        }
        subscriber.deliverRawForTest(topic, 'not-json{{{');
      },
      ...selfAdvancingHarnessClock(),
      teardown: async () => undefined,
    };
  },
  { supportsDisruptTransport: false }
);
