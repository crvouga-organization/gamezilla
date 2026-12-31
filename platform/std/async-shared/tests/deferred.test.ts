import { afterEach, describe, expect, test } from 'bun:test';
import {
  type Delivery,
  deferredModule,
  deliverPartsThrough,
  expectSoon,
  partsUnderWay,
  prefetchDeferred,
} from '@platform/async-shared/deferred';
import {
  askAgainLater,
  setDeferredReachable,
  setDeferredRetryPause,
} from '@platform/async-shared/retry-pause';

describe('deferredModule', () => {
  test('loads once, then answers from what it loaded', async () => {
    let loads = 0;
    const words = deferredModule(async () => {
      loads++;
      return { list: 'AA' };
    });
    expect(words.peek()).toBeUndefined();
    const [first, second] = await Promise.all([words.load(), words.load()]);
    expect(first).toBe(second);
    expect(await words.load()).toBe(first);
    expect(words.peek()).toBe(first);
    expect(loads).toBe(1);
  });

  test('a failed load is retried by the next caller', async () => {
    let attempts = 0;
    const flaky = deferredModule(async () => {
      attempts++;
      if (attempts === 1) throw new Error('offline');
      return 'loaded';
    });
    await expect(flaky.load()).rejects.toThrow('offline');
    expect(flaky.peek()).toBeUndefined();
    expect(await flaky.load()).toBe('loaded');
    expect(attempts).toBe(2);
  });
});

// regression: one-lost-download-ends-on-the-crash-screen
describe('a download the network lost', () => {
  const lost = () =>
    new TypeError('Failed to fetch dynamically imported module: /screen.js');
  const failing = (failures: number, error: () => Error) => {
    const pauses: number[] = [];
    setDeferredRetryPause(async (ms) => {
      pauses.push(ms);
    });
    let attempts = 0;
    const screen = deferredModule(async () => {
      attempts++;
      if (attempts <= failures) throw error();
      return 'screen';
    });
    return { screen, pauses, attempts: () => attempts };
  };
  afterEach(() => setDeferredRetryPause(undefined));

  test('is asked for again before anyone hears of it', async () => {
    const { screen, pauses } = failing(2, lost);
    expect(await screen.load()).toBe('screen');
    expect(pauses).toEqual([250, 1_000]);
  });

  test('fails after the third attempt, and the next caller starts over', async () => {
    const { screen, attempts } = failing(3, lost);
    await expect(screen.load()).rejects.toThrow('Failed to fetch');
    expect(attempts()).toBe(3);
    expect(await screen.load()).toBe('screen');
  });

  test('is not multiplied by a loader around the loader', async () => {
    const { screen, attempts, pauses } = failing(99, lost);
    const route = deferredModule(() => screen.load());
    await expect(route.load()).rejects.toThrow('Failed to fetch');
    expect(attempts()).toBe(3);
    expect(pauses).toEqual([250, 1_000]);
  });

  test('is not confused with a module that is broken', async () => {
    const { screen, attempts } = failing(1, () => new Error('broken module'));
    await expect(screen.load()).rejects.toThrow('broken module');
    expect(attempts()).toBe(1);
  });
});

const turns = async (count = 12): Promise<void> => {
  for (let turn = 0; turn < count; turn++) await Promise.resolve();
};

function controlledPauses() {
  const pauses: number[] = [];
  let end: (() => void) | undefined;
  setDeferredRetryPause((ms) => {
    pauses.push(ms);
    return new Promise((resolve) => {
      end = resolve;
    });
  });
  return {
    pauses,
    pass: async () => {
      end?.();
      await turns();
    },
  };
}

function unreachable(signals: AbortSignal[]) {
  return (signal: AbortSignal): Promise<void> => {
    const { promise, reject } = Promise.withResolvers<void>();
    signals.push(signal);
    signal.addEventListener('abort', () => reject(signal.reason));
    return promise;
  };
}

// regression: lost-parts-are-never-asked-for-again
describe('a part the app is waiting for', () => {
  afterEach(() => {
    setDeferredRetryPause(undefined);
    setDeferredReachable(undefined);
  });

  test('is asked for again after ever longer pauses, up to five minutes', async () => {
    const { pauses, pass } = controlledPauses();
    let asked = 0;
    const stop = askAgainLater(async () => {
      asked++;
    });
    expect(asked).toBe(0);
    for (let round = 0; round < 7; round++) await pass();
    stop();
    expect(asked).toBe(7);
    expect(pauses).toEqual([
      10_000, 20_000, 40_000, 80_000, 160_000, 300_000, 300_000, 300_000,
    ]);
  });

  test('is not asked for while the server cannot be reached', async () => {
    const { pass } = controlledPauses();
    let connect: (() => void) | undefined;
    setDeferredReachable(
      () =>
        new Promise((resolve) => {
          connect = resolve;
        })
    );
    let asked = 0;
    const stop = askAgainLater(async () => {
      asked++;
    });
    await pass();
    expect(asked).toBe(0);
    connect?.();
    await turns();
    expect(asked).toBe(1);
    stop();
  });
});

describe('a part nobody waits for any more', () => {
  afterEach(() => {
    setDeferredRetryPause(undefined);
    setDeferredReachable(undefined);
  });

  test('is not asked for', async () => {
    const { pauses, pass } = controlledPauses();
    let asked = 0;
    const stop = askAgainLater(async () => {
      asked++;
    });
    stop();
    await pass();
    expect(asked).toBe(0);
    expect(pauses).toEqual([10_000]);
  });

  test('stops waiting for the server', async () => {
    const { pass } = controlledPauses();
    const signals: AbortSignal[] = [];
    setDeferredReachable(unreachable(signals));
    let asked = 0;
    const stop = askAgainLater(async () => {
      asked++;
    });
    await pass();
    expect(signals.map((signal) => signal.aborted)).toEqual([false]);
    stop();
    await turns();
    expect(signals.map((signal) => signal.aborted)).toEqual([true]);
    expect(asked).toBe(0);
  });
});

async function loadNested(): Promise<string> {
  return 'nested';
}

describe('prefetchDeferred', () => {
  test('starts every declared load and settles past a failure', async () => {
    const started: string[] = [];
    const ok = deferredModule(async () => {
      started.push('ok');
      return 'ok';
    });
    const broken = deferredModule(async () => {
      started.push('broken');
      throw new Error('offline');
    });
    await prefetchDeferred();
    expect(started).toEqual(['ok', 'broken']);
    expect(ok.peek()).toBe('ok');
    expect(broken.peek()).toBeUndefined();
  });

  test('also loads what a loading module declares', async () => {
    const outer = deferredModule(async () => deferredModule(loadNested));
    await prefetchDeferred();
    expect(outer.peek()?.peek()).toBe('nested');
  });

  test('loads a module declared before it only once', async () => {
    let loads = 0;
    const once = deferredModule(async () => ++loads);
    expect(await once.load()).toBe(1);
    await prefetchDeferred();
    await prefetchDeferred();
    expect(loads).toBe(1);
  });
});

async function untilLoaded(): Promise<void> {
  for (let turn = 0; turn < 64 && partsUnderWay().loading > 0; turn++)
    await Promise.resolve();
}

describe('partsUnderWay', () => {
  test('counts what was asked for, until it is here or cannot be loaded', async () => {
    const parts = Promise.withResolvers<string>();
    const slow = deferredModule(() => parts.promise);
    const broken = deferredModule(async () => {
      throw new Error('offline');
    });
    const unasked = deferredModule(async () => 'unasked');
    expect(partsUnderWay()).toEqual({ loading: 0, onTheWay: 0 });
    const asked = [slow.load(), broken.load().catch(() => 'failed')];
    expect(partsUnderWay()).toEqual({ loading: 2, onTheWay: 0 });
    for (let turn = 0; turn < 16; turn++) await Promise.resolve();
    expect(partsUnderWay()).toEqual({ loading: 1, onTheWay: 0 });
    parts.resolve('slow');
    await untilLoaded();
    expect(slow.peek()).toBe('slow');
    expect(unasked.peek()).toBeUndefined();
    expect(await Promise.all(asked)).toEqual(['slow', 'failed']);
  });
});

describe('a part that will probably be needed soon', () => {
  test('is asked for, and nobody hears that it could not be downloaded', async () => {
    let asked = 0;
    const words = deferredModule(async () => {
      asked += 1;
      if (asked === 1)
        throw new TypeError('Failed to fetch dynamically imported module: x');
      return 'AA';
    });
    expectSoon(words.load);
    await untilLoaded();
    expect(words.peek()).toBeUndefined();
    expectSoon(words.load);
    await untilLoaded();
    expect(words.peek()).toBe('AA');
  });
});

const direct: Delivery = { bring: (fetchPart) => fetchPart() };

describe('a delivery in place of the network', () => {
  test('starts without any part, and leaves the others as they were', async () => {
    let loads = 0;
    const words = deferredModule(async () => {
      loads += 1;
      return `edition ${String(loads)}`;
    });
    await words.load();
    const back = deliverPartsThrough(direct);
    expect(words.peek()).toBeUndefined();
    expect(await words.load()).toBe('edition 2');
    expect(words.peek()).toBe('edition 2');
    back();
    expect(words.peek()).toBe('edition 1');
    expect(loads).toBe(2);
  });

  test('decides when a part arrives, and whether it does', async () => {
    const words = deferredModule(async () => 'AA');
    let works = false;
    const back = deliverPartsThrough({
      bring: async (fetchPart) => {
        if (!works) throw new Error('offline');
        return fetchPart();
      },
    });
    await expect(words.load()).rejects.toThrow('offline');
    expect(words.peek()).toBeUndefined();
    works = true;
    expect(await words.load()).toBe('AA');
    back();
  });
});

describe('the parts under way', () => {
  test('are known, and those of an ended delivery are forgotten', async () => {
    const inner = deferredModule(async () => 'inner');
    const outer = deferredModule(async () => {
      await Promise.resolve();
      return `outer with ${await inner.load()}`;
    });
    const onItsWay: (() => void)[] = [];
    const back = deliverPartsThrough({
      bring: async (fetchPart) => {
        await new Promise<void>((resolve) => onItsWay.push(resolve));
        return fetchPart();
      },
    });
    const both = outer.load();
    expect(partsUnderWay()).toEqual({ loading: 0, onTheWay: 1 });
    onItsWay.shift()?.();
    for (let turn = 0; turn < 16; turn++) await Promise.resolve();
    expect(partsUnderWay()).toEqual({ loading: 1, onTheWay: 1 });
    onItsWay.shift()?.();
    expect(await both).toBe('outer with inner');
    expect(partsUnderWay()).toEqual({ loading: 0, onTheWay: 0 });
    void inner.load();
    const last = deferredModule(async () => 'never comes');
    void last.load();
    expect(partsUnderWay().onTheWay).toBe(1);
    back();
    expect(partsUnderWay()).toEqual({ loading: 0, onTheWay: 0 });
  });

  test('are not waited for once their delivery ended', async () => {
    const stuck = deferredModule(() => new Promise<string>(() => undefined));
    const back = deliverPartsThrough(direct);
    void stuck.load();
    expect(partsUnderWay()).toEqual({ loading: 1, onTheWay: 0 });
    back();
    expect(partsUnderWay()).toEqual({ loading: 0, onTheWay: 0 });
    const backAgain = deliverPartsThrough(direct);
    expect(partsUnderWay()).toEqual({ loading: 0, onTheWay: 0 });
    backAgain();
  });
});
