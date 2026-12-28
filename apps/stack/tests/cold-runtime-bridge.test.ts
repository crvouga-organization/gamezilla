import { expect, test } from 'bun:test';
import { createColdRuntimeBridge } from '@apps/stack/cold-runtime-bridge';
import { watchPress } from '@apps/stack/press-watch';

async function drain(): Promise<void> {
  for (let turn = 0; turn < 16; turn += 1) await Promise.resolve();
}

function firstVisit(
  beginFocus?: () => (() => void) | undefined,
  complete: Promise<void> = Promise.resolve()
) {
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
    actWhileAppearing: (intent) => {
      if (intent === 'discover' || intent === 'stopped') return false;
      log.push(`${intent} as the app appears`);
      return true;
    },
    beginIntent: (intent) => () => void log.push(`tap ${intent}`),
    beginFocus,
    pressReleased: press.released,
    show: (runtime) => {
      log.push(`show ${runtime}`);
      return complete;
    },
    shown: (acted) => void log.push(acted ? 'acted' : 'untouched'),
    leave: () => void log.push('first screen leaves'),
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

async function appearingApp(beginFocus?: () => (() => void) | undefined) {
  const app = Promise.withResolvers<void>();
  const visit = firstVisit(beginFocus, app.promise);
  visit.bridge.prepareAhead();
  await visit.load();
  await visit.prepare();
  await visit.finishLoading();
  return {
    ...visit,
    complete: async () => {
      app.resolve();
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
  expect(visit.log).toEqual(['show app', 'untouched', 'first screen leaves']);
});

// regression: first-screen-gone-before-the-app-is-there
test('the opening screen stays until the app behind it is complete', async () => {
  const visit = await appearingApp();
  await visit.turn();
  expect(visit.log).toEqual(['show app', 'untouched']);
  await visit.complete();
  expect(visit.log).toEqual(['show app', 'untouched', 'first screen leaves']);
});

// regression: first-screen-gone-before-the-app-is-there
test('a tap made while the app appears behind the opening screen is carried out', async () => {
  const visit = await appearingApp();
  visit.bridge.setIntent('discover');
  visit.bridge.setIntent('start-space');
  await visit.complete();
  await visit.turn();
  expect(visit.log).toEqual([
    'show app',
    'untouched',
    'first screen leaves',
    'tap start-space',
  ]);
});

// regression: first-screen-gone-before-the-app-is-there
test('a finger that is down when the app is complete finishes its tap on the opening screen', async () => {
  const visit = await appearingApp();
  visit.fire('pointerdown');
  await visit.complete();
  expect(visit.log).toEqual(['show app', 'untouched']);
  visit.fire('pointerup');
  visit.bridge.setIntent('start-space');
  await visit.turn();
  await visit.turn();
  expect(visit.log).toEqual([
    'show app',
    'untouched',
    'first screen leaves',
    'tap start-space',
  ]);
});

test('a tap made before the app appears is carried out while it appears, once', async () => {
  const app = Promise.withResolvers<void>();
  const visit = firstVisit(() => () => undefined, app.promise);
  visit.bridge.prepareAhead();
  await visit.load();
  visit.bridge.setIntent('start-space');
  await visit.prepare();
  expect(visit.log).toEqual([
    'start-space as the app appears',
    'show app',
    'acted',
  ]);
  visit.bridge.setIntent('start-space');
  app.resolve();
  await drain();
  await visit.turn();
  expect(visit.log).toEqual([
    'start-space as the app appears',
    'show app',
    'acted',
    'first screen leaves',
  ]);
});

test('a visitor who leaves while the app appears is not followed by the handover', async () => {
  const visit = await appearingApp();
  visit.bridge.setIntent('start-space');
  visit.bridge.dispose();
  await visit.complete();
  await visit.turn();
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
  expect(visit.log).toEqual(['show app', 'untouched', 'first screen leaves']);
  expect(restored).toEqual([]);
  focused = 'body';
  await visit.turn();
  await visit.turn();
  expect(restored).toEqual(['New space']);
});

test('a control focused while the app appears keeps the focus', async () => {
  const restored: string[] = [];
  let focused = 'Active';
  const visit = await appearingApp(() => {
    const captured = focused;
    return () => void restored.push(captured);
  });
  focused = 'New space';
  await visit.complete();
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
  expect(visit.log).toEqual([
    'start-space as the app appears',
    'show app',
    'acted',
    'first screen leaves',
  ]);
});

// regression: first-tap-lost-while-the-app-is-prepared
test('a tap made while the app is being prepared is carried out once it shows', async () => {
  const visit = firstVisit();
  visit.bridge.prepareAhead();
  await visit.load();
  visit.bridge.setIntent('start-space');
  await visit.prepare();
  await visit.turn();
  expect(visit.log).toEqual([
    'start-space as the app appears',
    'show app',
    'acted',
    'first screen leaves',
  ]);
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
  expect(visit.log).toEqual([
    'show app',
    'acted',
    'first screen leaves',
    'tap stopped',
  ]);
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
  expect(visit.log).toEqual([
    'start-space as the app appears',
    'show app',
    'acted',
    'first screen leaves',
  ]);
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
    actWhileAppearing: () => false,
    beginIntent: (intent) => () => void log.push(`tap ${intent}`),
    pressReleased: () => Promise.resolve(),
    show: () => {
      log.push('show');
      return Promise.resolve();
    },
    shown: () => undefined,
    leave: () => undefined,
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

async function held(press: ReturnType<typeof watchPress>): Promise<boolean> {
  let released = false;
  void press.released().then(() => {
    released = true;
  });
  await drain();
  return !released;
}

test('only a press that can become a tap holds the screen under it', async () => {
  const page = new EventTarget();
  const press = watchPress(page, (run) => run());
  const button = (which: number): void =>
    void page.dispatchEvent(
      Object.assign(new Event('pointerdown'), { button: which })
    );
  button(2);
  expect(await held(press)).toBe(false);
  button(0);
  expect(await held(press)).toBe(true);
});

test('a lifted press holds the screen until its click has been delivered', async () => {
  const page = new EventTarget();
  const turns: (() => void)[] = [];
  const press = watchPress(page, (run) => void turns.push(run));
  page.dispatchEvent(new Event('pointerdown'));
  page.dispatchEvent(new Event('pointerup'));
  expect(await held(press)).toBe(true);
  for (const run of turns) run();
  expect(await held(press)).toBe(false);
});

test('a press that is no longer watched holds nothing', async () => {
  const page = new EventTarget();
  const press = watchPress(page, (run) => run());
  page.dispatchEvent(new Event('pointerdown'));
  press.stop();
  expect(await held(press)).toBe(false);
});
