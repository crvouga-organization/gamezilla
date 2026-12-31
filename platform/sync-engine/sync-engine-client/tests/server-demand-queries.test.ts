import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { SubscriptionRuntime } from '@platform/sync-engine-client/subscription-runtime';
import type { ReleasedAnswers } from '@platform/sync-engine-results-shared/released-answers';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { QueryRegistry } from '@platform/sync-engine-shared/queries-types';
import { emptyObjectSchema } from '@platform/sync-engine-shared/standard-schema';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import { createServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import { emptySql, mergeDepsDouble } from './engine-doubles';

const db = emptySql();
const run = async () => ({ rows: [] });

const queryRegistry: QueryRegistry = {
  myNotes: defineQuery({
    hydrates: ['rows'],
    name: 'myNotes',
    changesWith: 'owner',
    run,
  }),
  myTrips: defineQuery({
    hydrates: ['rows'],
    name: 'myTrips',
    heldByNewOwner: true,
    run,
  }),
  trip: defineQuery({
    hydrates: ['rows'],
    name: 'trip',
    heldByNewOwner: async (_ctx, params: { readonly mine?: boolean }) => {
      if (params.mine === undefined) throw new Error('the device cannot say');
      return params.mine;
    },
    run,
  }),
  news: defineQuery({ hydrates: ['rows'], name: 'news', run }),
  ranking: defineQuery({ name: 'ranking', result: emptyObjectSchema }),
  rules: defineQuery({ hydrates: ['rows'], name: 'rules', run }),
};

function releaseWith(names: readonly string[]) {
  const taken: string[] = [];
  let readable = true;
  const reach = (): void => {
    if (!readable) throw new HttpNetworkError('release', new Error('gone'));
  };
  const released: ReleasedAnswers = {
    covers: (name) => name === 'rules' || name === 'news',
    has: async ({ name }) => {
      reach();
      return names.includes(name);
    },
    answer: async ({ name }) => {
      reach();
      taken.push(name);
      return { status: 'not_modified' };
    },
  };
  return {
    released,
    taken,
    losePages: () => {
      readable = false;
    },
  };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
}

type NewOwnerOptions = {
  readonly online?: boolean;
  readonly released?: ReleasedAnswers;
};

function newOwnerRuntime(options: NewOwnerOptions) {
  const { clock, timers } = createHarnessClock();
  const { lifecycle, setForeground, setOnline } = createControllableLifecycle({
    online: options.online ?? true,
  });
  const demand = createServerDemand();
  const asked: string[][] = [];
  const errors: unknown[] = [];
  const runtime = new SubscriptionRuntime({
    actorId: () => 'actor',
    db,
    postQueries: async (batch) => {
      asked.push(batch.map((request) => request.name));
      return batch.map((): QueryResponse => ({ status: 'not_modified' }));
    },
    getMergeDeps: () => mergeDepsDouble(db),
    queryRegistry,
    onError: (error) => errors.push(error),
    onSynced: () => undefined,
    timers,
    lifecycle,
    serverDemand: demand,
    releasedAnswers: options.released,
  });
  return { asked, clock, demand, errors, runtime, setForeground, setOnline };
}

function newOwner(options: NewOwnerOptions = {}) {
  const device = newOwnerRuntime(options);
  const { runtime } = device;
  const reasons: string[] = [];
  device.demand.onNeeded((reason) => reasons.push(reason));
  const always = (name: string) =>
    runtime.subscribe({ name, params: {}, settleOnNetworkError: true });
  const opens = (
    name: string,
    params: Readonly<Record<string, unknown>> = {}
  ) => runtime.subscribe({ name, params });
  const answered = async (
    subscription: ReturnType<typeof opens>
  ): Promise<boolean> => {
    let done = false;
    void subscription.waitForFirstSync().then(() => {
      done = true;
    });
    await settle();
    return done;
  };
  return { ...device, always, answered, opens, reasons };
}

test('lists the device already holds are answered without asking the server', async () => {
  const app = newOwner();
  const notes = app.always('myNotes');
  const news = app.always('news');
  app.runtime.start();
  const trips = app.opens('myTrips');
  const trip = app.opens('trip', { mine: true });

  expect(await app.answered(notes)).toBe(true);
  expect(await app.answered(news)).toBe(true);
  expect(await app.answered(trips)).toBe(true);
  expect(await app.answered(trip)).toBe(true);

  for (let hour = 0; hour < 24; hour += 1) {
    app.clock.advance(3_600_000);
    app.setForeground(false);
    app.setForeground(true);
    await settle();
  }
  await app.runtime.wakeAllAndDrain();
  expect(app.asked).toEqual([]);
  expect(app.reasons).toEqual([]);
  await app.runtime.stopAndDrain();
});

test('opening something only the server knows asks for it first and for everything else right after', async () => {
  const app = newOwner();
  app.always('myNotes');
  const always = app.always('news');
  app.runtime.start();
  expect(await app.answered(always)).toBe(true);

  const opened = app.opens('news');
  let early = false;
  void opened.waitForFirstSync().then(() => {
    early = app.asked.length === 0;
  });
  await settle();

  expect(early).toBe(false);
  expect(app.reasons).toEqual(['query:news']);
  expect(app.asked).toEqual([['news'], ['myNotes']]);
  expect(await app.answered(opened)).toBe(true);
  await app.runtime.stopAndDrain();
});

test('a result skipped at startup is fetched when first shown after another query connects', async () => {
  const app = newOwner();
  const ranking = app.always('ranking');
  app.runtime.start();
  expect(await app.answered(ranking)).toBe(true);
  expect(app.asked).toEqual([]);

  app.opens('news');
  await settle();
  expect(app.asked).toEqual([['news']]);

  app.opens('ranking');
  await settle();
  expect(app.asked[1]).toEqual(['ranking']);
  expect(app.errors).toEqual([]);
  await app.runtime.stopAndDrain();
});

test('a result skipped at startup is fetched when first shown after sign-in needed the server', async () => {
  const app = newOwner();
  const ranking = app.always('ranking');
  app.runtime.start();
  expect(await app.answered(ranking)).toBe(true);
  app.demand.need('sign-in');
  await settle();
  expect(app.asked).toEqual([]);

  app.opens('ranking');
  await settle();
  expect(app.asked.flat()).toContain('ranking');
  expect(app.errors).toEqual([]);
  await app.runtime.stopAndDrain();
});

test('an answer the device cannot judge is asked of the server', async () => {
  const app = newOwner();
  app.runtime.start();
  const someoneElses = app.opens('trip', { mine: false });
  expect(await app.answered(someoneElses)).toBe(true);
  expect(app.reasons).toEqual(['query:trip']);
  expect(app.errors).toEqual([]);

  const unsure = newOwner();
  unsure.runtime.start();
  expect(await unsure.answered(unsure.opens('trip'))).toBe(true);
  expect(unsure.reasons).toEqual(['query:unreadable']);
  expect(unsure.errors).toHaveLength(1);
  await app.runtime.stopAndDrain();
  await unsure.runtime.stopAndDrain();
});

test('a new owner without a connection still gets what the device holds', async () => {
  const app = newOwner({ online: false });
  app.runtime.start();
  expect(await app.answered(app.opens('myNotes'))).toBe(true);
  const news = app.opens('news');
  expect(await app.answered(news)).toBe(false);
  expect(app.reasons).toEqual([]);

  app.setOnline(true);
  expect(await app.answered(news)).toBe(true);
  expect(app.reasons).toEqual(['query:news']);
  await app.runtime.stopAndDrain();
});

test('what came with the release is never asked of the server', async () => {
  const { released, taken } = releaseWith(['rules']);
  const app = newOwner({ released });
  const always = app.always('rules');
  app.runtime.start();
  expect(await app.answered(always)).toBe(true);
  expect(await app.answered(app.opens('rules'))).toBe(true);
  expect(taken).toContain('rules');
  expect(app.reasons).toEqual([]);
  expect(app.asked).toEqual([]);
  await app.runtime.stopAndDrain();
});

test('a question this release has no answer to is asked of the server', async () => {
  const { released, taken } = releaseWith(['rules']);
  const app = newOwner({ released });
  app.runtime.start();
  expect(await app.answered(app.always('news'))).toBe(true);
  expect(app.reasons).toEqual([]);
  expect(await app.answered(app.opens('news'))).toBe(true);
  expect(taken).toEqual([]);
  expect(app.reasons).toEqual(['query:news']);
  await app.runtime.stopAndDrain();
});

test('a release that cannot be read waits offline and gives way online', async () => {
  const { released, losePages } = releaseWith(['rules']);
  losePages();
  const app = newOwner({ online: false, released });
  app.runtime.start();
  const rules = app.opens('rules');
  expect(await app.answered(rules)).toBe(false);
  expect(app.reasons).toEqual([]);

  app.setOnline(true);
  expect(await app.answered(rules)).toBe(true);
  expect(app.reasons).toEqual(['query:rules']);
  expect(app.errors).toEqual([]);
  await app.runtime.stopAndDrain();
});

test('a need raised before the app connects is honoured when it does', async () => {
  const app = newOwner();
  app.always('myNotes');
  app.demand.need('sign-in');
  app.runtime.start();
  await settle();
  expect(app.asked).toEqual([['myNotes']]);
  await app.runtime.stopAndDrain();
});
