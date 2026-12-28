import { expect, test } from 'bun:test';
import {
  createColdRuntimeBridge,
  watchPress,
} from '@apps/stack/cold-runtime-bridge';

async function drain(): Promise<void> {
  for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
}

function firstVisit(beginFocus?: () => (() => void) | undefined) {
  const loaded = Promise.withResolvers<string>();
  const prepared = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<void>();
  const page = new EventTarget();
  const queue: (() => void)[] = [];
  const later = (run: () => void): void => void queue.push(run);
  const press = watchPress(page, later);
  const log: string[] = [];
  let loads = 0;
  const bridge = createColdRuntimeBridge<string, string>({
    load: () => {
      loads += 1;
      return loaded.promise;
    },
    prepare: () => prepared.promise,
    finishLoading: () => finished.promise,
    beginIntent: (intent) => () => void log.push(`tap ${intent}`),
    beginFocus,
    pressReleased: press.released,
    show: (runtime) => void log.push(`show ${runtime}`),
    shown: (acted) => void log.push(acted ? 'acted' : 'untouched'),
    later,
    onError: (error) => void log.push(String(error)),
  });
  return {
    bridge,
    log,
    loads: () => loads,
    fire: (type: string) => page.dispatchEvent(new Event(type)),
    load: async () => {
      loaded.resolve('app');
      await drain();
    },
    prepare: async () => {
      prepared.resolve();
      await drain();
    },
    finishLoading: async () => {
      finished.resolve();
      await drain();
    },
    turn: async () => {
      for (const run of queue.splice(0)) run();
      await drain();
    },
  };
}

test('an untouched visit gets the app only once all of it has loaded', async () => {
  const visit = firstVisit();
  visit.bridge.prepareAhead();
  visit.bridge.prepareAhead();
  await visit.load();
  await visit.prepare();
  expect(visit.log).toEqual([]);
  await visit.finishLoading();
  await visit.turn();
  expect(visit.loads()).toBe(1);
  expect(visit.log).toEqual(['show app', 'untouched']);
});

test('the last focused control transfers after replacement without activating anything', async () => {
  const restored: string[] = [];
  let focused = 'Active';
  const visit = firstVisit(() => {
    const captured = focused;
    return () => void restored.push(captured);
  });
  visit.bridge.prepareAhead();
  await visit.load();
  await visit.prepare();
  focused = 'New space';
  await visit.finishLoading();
  expect(visit.log).toEqual(['show app', 'untouched']);
  expect(restored).toEqual([]);
  focused = 'body';
  await visit.turn();
  await visit.turn();
  expect(restored).toEqual(['New space']);
});

test('disposing the application cancels the queued focus transfer', async () => {
  let resumed = false;
  const visit = firstVisit(() => () => {
    resumed = true;
  });
  visit.bridge.prepareAhead();
  await visit.load();
  await visit.prepare();
  await visit.finishLoading();
  visit.bridge.dispose();
  await visit.turn();
  expect(resumed).toBe(false);
});

test('a tap does not wait for the rest of an app that is loading ahead', async () => {
  const visit = firstVisit();
  visit.bridge.prepareAhead();
  await visit.load();
  await visit.prepare();
  visit.bridge.setIntent('start-space');
  await drain();
  await visit.turn();
  expect(visit.log).toEqual(['show app', 'acted', 'tap start-space']);
});

// regression: first-tap-lost-while-the-app-is-prepared
test('a tap made while the app is being prepared is carried out once it shows', async () => {
  const visit = firstVisit();
  visit.bridge.prepareAhead();
  await visit.load();
  visit.bridge.setIntent('start-space');
  await visit.prepare();
  await visit.turn();
  expect(visit.log).toEqual(['show app', 'acted', 'tap start-space']);
});

test('only the last Spaces filter selected before the app is ready is replayed', async () => {
  const visit = firstVisit(() => {
    throw new Error('An explicit selection owns the handoff');
  });
  visit.bridge.prepareAhead();
  await visit.load();
  visit.bridge.setIntent('discover');
  visit.bridge.setIntent('stopped');
  await visit.prepare();
  await visit.turn();
  await visit.turn();
  expect(visit.log).toEqual(['show app', 'acted', 'tap stopped']);
});

// regression: first-tap-lost-while-the-app-is-prepared
test('the opening screen stays until a finger that is down has lifted and clicked', async () => {
  const visit = firstVisit();
  visit.bridge.activate();
  await visit.load();
  visit.fire('pointerdown');
  await visit.prepare();
  expect(visit.log).toEqual([]);
  visit.fire('pointerup');
  await drain();
  expect(visit.log).toEqual([]);
  visit.bridge.setIntent('start-space');
  await visit.turn();
  await visit.turn();
  expect(visit.log).toEqual(['show app', 'acted', 'tap start-space']);
});

test('a visitor who leaves while the app loads never sees it', async () => {
  const visit = firstVisit();
  visit.bridge.activate();
  visit.bridge.dispose();
  await visit.load();
  await visit.prepare();
  await visit.turn();
  expect(visit.log).toEqual([]);
});

function failsOnce() {
  let attempts = 0;
  const first = Promise.withResolvers<string>();
  const log: string[] = [];
  const bridge = createColdRuntimeBridge<string, string>({
    load: () => {
      attempts += 1;
      return attempts === 1 ? first.promise : Promise.resolve('app');
    },
    prepare: () => Promise.resolve(),
    finishLoading: () => Promise.resolve(),
    beginIntent: (intent) => () => void log.push(`tap ${intent}`),
    pressReleased: () => Promise.resolve(),
    show: () => void log.push('show'),
    shown: () => undefined,
    later: (run) => run(),
    onError: () => void log.push('failed'),
  });
  return {
    bridge,
    log,
    fail: async () => {
      first.reject(new Error('offline'));
      await drain();
    },
  };
}

// regression: loading-ahead-replaces-a-working-screen-with-an-error
test('when loading ahead fails the opening screen stays, and the next tap loads again', async () => {
  const visit = failsOnce();
  visit.bridge.prepareAhead();
  await visit.fail();
  expect(visit.log).toEqual([]);
  visit.bridge.setIntent('start-space');
  await drain();
  expect(visit.log).toEqual(['show', 'tap start-space']);
});

// regression: loading-ahead-replaces-a-working-screen-with-an-error
test('a tap made while loading ahead fails is tried once more, not lost', async () => {
  const visit = failsOnce();
  visit.bridge.prepareAhead();
  visit.bridge.setIntent('start-space');
  await visit.fail();
  expect(visit.log).toEqual(['show', 'tap start-space']);
});

test('after a load the visitor asked for fails, the next tap tries again', async () => {
  const visit = failsOnce();
  visit.bridge.activate();
  await visit.fail();
  expect(visit.log).toEqual(['failed']);
  visit.bridge.setIntent('start-space');
  await drain();
  expect(visit.log).toEqual(['failed', 'show', 'tap start-space']);
});
