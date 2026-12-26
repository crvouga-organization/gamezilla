import { AsyncLocalStorage } from 'node:async_hooks';
import { FixedStepSimulation } from '@libs/game-simulation-shared-ts/simulation-engine';

export type SubscriptionLedger = { active: number };

function counted(
  ledger: SubscriptionLedger,
  unsubscribe: () => unknown
): () => void {
  ledger.active += 1;
  let open = true;
  return () => {
    if (open) {
      open = false;
      ledger.active -= 1;
    }
    unsubscribe();
  };
}

function unsubscriberOf(value: unknown): () => unknown {
  if (typeof value !== 'function')
    throw new TypeError('a subscription must return its unsubscribe function');
  return () => Reflect.apply(value, undefined, []);
}

function once(run: () => void): () => void {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    run();
  };
}

const SUBSCRIBERS = new Set<PropertyKey>(['watch', 'on', 'onError']);
export function countingRoom<R extends object>(
  room: R,
  ledger: SubscriptionLedger
): R {
  return new Proxy(room, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (
        typeof value === 'object' &&
        value !== null &&
        (key === 'state' || key === 'status' || key === 'live')
      )
        return countingRoom(value, ledger);
      if (typeof value !== 'function') return value;
      const bound: (...args: unknown[]) => unknown = value.bind(target);
      if (!SUBSCRIBERS.has(key)) return bound;
      return (...args: unknown[]) =>
        counted(ledger, unsubscriberOf(bound(...args)));
    },
  });
}

const activeTickLedger = new AsyncLocalStorage<SubscriptionLedger>();

const installTickCounting = once(() => {
  const subscribe = FixedStepSimulation.prototype.subscribeTicks;
  FixedStepSimulation.prototype.subscribeTicks = function (
    this: FixedStepSimulation<unknown, unknown>,
    listener
  ) {
    const ledger = activeTickLedger.getStore();
    const unsubscribe = subscribe.call(this, listener);
    return ledger === undefined ? unsubscribe : counted(ledger, unsubscribe);
  };
});

export function withTickSubscriptionLedger<T>(
  ledger: SubscriptionLedger,
  run: () => T
): T {
  installTickCounting();
  return activeTickLedger.run(ledger, run);
}
