import { expect, test } from 'bun:test';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import {
  createSyncEnginePool,
  type SyncEnginePoolApi,
} from '@pkgs/sync-engine-client-ts/sync-engine-pool';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';
import fc from 'fast-check';
import { emptySql, syncEngineDouble } from './engine-doubles';

function engine(): SyncEngine {
  return syncEngineDouble({});
}

// regression: sync-pool-starts-released-queued-factory
test.each([false, true])(
  'release invalidates queued factories across shared handles=%s',
  async (shared) => {
    const globalKey = '__sync_pool_release_regression__';
    const pool = createSyncEnginePool(shared ? { globalKey } : {});
    const releaser = shared ? createSyncEnginePool({ globalKey }) : pool;
    const abandoned = Promise.withResolvers<SyncEngine>();
    const calls: string[] = [];
    const stale = pool
      .getOrCreate('guest', () => {
        calls.push('guest');
        return abandoned.promise;
      })
      .catch((error: unknown) =>
        error instanceof Error ? error.message : String(error)
      );
    await releaser.releaseAll();
    const replacement = pool.getOrCreate(
      'account',
      () =>
        new Promise((resolve) => {
          calls.push('account');
          resolve(engine());
        })
    );
    try {
      for (let turn = 0; turn < 50; turn++) await Promise.resolve();
      expect(calls).toEqual(['account']);
      await replacement;
      expect(await stale).toBe(
        'sync-engine-pool: getOrCreate aborted after releaseAll'
      );
    } finally {
      abandoned.resolve(engine());
      await Promise.allSettled([stale, replacement]);
      await releaser.releaseAll();
      if (shared) Reflect.deleteProperty(globalThis, globalKey);
    }
  }
);

// regression: sync-pool-abandoned-engine-closes-before-drain
test('a late abandoned engine drains and closes before its replacement can open', async () => {
  const pool = createSyncEnginePool();
  const started = Promise.withResolvers<undefined>();
  const created = Promise.withResolvers<SyncEngine>();
  const drained = Promise.withResolvers<undefined>();
  const closed = Promise.withResolvers<undefined>();
  const events: string[] = [];
  const stale = pool
    .getOrCreate('guest', () => {
      started.resolve(undefined);
      return created.promise;
    })
    .catch((error: unknown) =>
      error instanceof Error ? error.message : String(error)
    );
  await started.promise;
  await pool.releaseAll();
  const next = pool.getOrCreate(
    'account',
    () =>
      new Promise((resolve) => {
        events.push('replacement');
        resolve(engine());
      })
  );
  created.resolve(
    syncEngineDouble({
      disconnect: () => {
        events.push('drain');
        return drained.promise;
      },
      db: {
        ...emptySql(),
        disconnect: () => {
          events.push('close');
          return closed.promise;
        },
      },
    })
  );
  try {
    for (let turn = 0; turn < 50; turn++) await Promise.resolve();
    expect(events).toEqual(['drain']);
    drained.resolve(undefined);
    for (let turn = 0; turn < 50; turn++) await Promise.resolve();
    expect(events).toEqual(['drain', 'close']);
    closed.resolve(undefined);
    await next;
    expect(events).toEqual(['drain', 'close', 'replacement']);
    expect(await stale).toBe(
      'sync-engine-pool: getOrCreate aborted after releaseAll'
    );
  } finally {
    drained.resolve(undefined);
    closed.resolve(undefined);
    await Promise.allSettled([stale, next]);
    await pool.releaseAll();
  }
});

type EpochCommand = 'request' | 'release';

type EpochState = { epoch: number; sequence: number };

type EpochPhase = {
  readonly calls: string[];
  readonly requests: { readonly name: string; readonly epoch: number }[];
  readonly results: Promise<string | null>[];
  readonly releases: Promise<void>[];
};

type EpochContext = {
  readonly pool: SyncEnginePoolApi;
  readonly releaser: SyncEnginePoolApi;
  readonly phase: EpochPhase;
  readonly state: EpochState;
};

function issueEpochCommand(context: EpochContext, command: EpochCommand): void {
  const { pool, releaser, phase, state } = context;
  if (command === 'release') {
    state.epoch++;
    phase.releases.push(releaser.releaseAll());
    return;
  }
  const name = `identity-${state.sequence++}`;
  phase.requests.push({ name, epoch: state.epoch });
  const result = pool
    .getOrCreate(
      name,
      () =>
        new Promise((resolve) => {
          phase.calls.push(name);
          resolve(engine());
        })
    )
    .then(
      () => name,
      () => null
    );
  phase.results.push(result);
}

async function runEpochPhase(
  pool: SyncEnginePoolApi,
  releaser: SyncEnginePoolApi,
  commands: readonly EpochCommand[],
  state: EpochState
): Promise<void> {
  const phase: EpochPhase = {
    calls: [],
    requests: [],
    results: [],
    releases: [],
  };
  for (const command of commands) {
    issueEpochCommand({ pool, releaser, phase, state }, command);
  }
  const actual = await Promise.all(phase.results);
  await Promise.all(phase.releases);
  const expected = phase.requests.filter(
    (request) => request.epoch === state.epoch
  );
  expect(phase.calls).toEqual(expected.map((request) => request.name));
  expect(actual).toEqual(
    phase.requests.map((request) =>
      request.epoch === state.epoch ? request.name : null
    )
  );
}

test('generated request and release epochs only create the surviving queued identities', async () => {
  await assertProperty(
    'pool releases invalidate every older queued request across API handles',
    fc.asyncProperty(
      fc.boolean(),
      fc.array(
        fc.array(fc.constantFrom('request', 'release'), {
          minLength: 1,
          maxLength: 8,
        }),
        { minLength: 1, maxLength: 6 }
      ),
      async (shared, phases) => {
        const globalKey = '__sync_pool_epoch_property__';
        const pool = createSyncEnginePool(shared ? { globalKey } : {});
        const releaser = shared ? createSyncEnginePool({ globalKey }) : pool;
        const state: EpochState = { epoch: 0, sequence: 0 };
        try {
          for (const phase of phases) {
            await runEpochPhase(pool, releaser, phase, state);
          }
        } finally {
          await pool.releaseAll();
          if (shared) Reflect.deleteProperty(globalThis, globalKey);
        }
      }
    )
  );
});

async function microtasks(turns: number): Promise<void> {
  for (let turn = 0; turn < turns; turn++) await Promise.resolve();
}

function closingEngine(
  events: string[],
  drained: PromiseWithResolvers<undefined>,
  closeStarted: PromiseWithResolvers<undefined>,
  closed: PromiseWithResolvers<undefined>
): SyncEngine {
  return syncEngineDouble({
    disconnect: () => {
      events.push('drain A');
      return drained.promise;
    },
    db: {
      ...emptySql(),
      disconnect: () => {
        events.push('close A');
        closeStarted.resolve(undefined);
        return closed.promise;
      },
    },
  });
}

function failingSwitchEngine(input: {
  failure: Error;
  drainStarted: PromiseWithResolvers<undefined>;
  drained: PromiseWithResolvers<undefined>;
  closeStarted: PromiseWithResolvers<undefined>;
  closed: PromiseWithResolvers<undefined>;
}): SyncEngine {
  let disconnects = 0;
  return syncEngineDouble({
    disconnect: () => {
      disconnects++;
      if (disconnects > 1) return Promise.reject(input.failure);
      input.drainStarted.resolve(undefined);
      return input.drained.promise;
    },
    db: {
      ...emptySql(),
      disconnect: () => {
        input.closeStarted.resolve(undefined);
        return input.closed.promise;
      },
    },
  });
}

async function checkActiveRelease(input: {
  shared: boolean;
  drainTurns: number;
  closeTurns: number;
  rejectClose: boolean;
}): Promise<void> {
  const globalKey = '__sync_pool_active_release_property__';
  const pool = createSyncEnginePool(input.shared ? { globalKey } : {});
  const releaser = input.shared ? createSyncEnginePool({ globalKey }) : pool;
  const drained = Promise.withResolvers<undefined>();
  const closed = Promise.withResolvers<undefined>();
  const closeStarted = Promise.withResolvers<undefined>();
  const failure = new Error('old database close failed');
  const events: string[] = [];
  await pool.getOrCreate('A', () =>
    Promise.resolve(closingEngine(events, drained, closeStarted, closed))
  );
  const released = releaser.releaseAll().catch((error: unknown) => error);
  const next = pool.getOrCreate('B', () => {
    events.push('open B');
    return Promise.resolve(engine());
  });
  try {
    await microtasks(50 + input.drainTurns);
    expect(events).toEqual(['drain A']);
    drained.resolve(undefined);
    await closeStarted.promise;
    await microtasks(50 + input.closeTurns);
    expect(events).toEqual(['drain A', 'close A']);
    if (input.rejectClose) closed.reject(failure);
    else closed.resolve(undefined);
    expect(await released).toBe(input.rejectClose ? failure : undefined);
    await next;
    expect(events).toEqual(['drain A', 'close A', 'open B']);
  } finally {
    drained.resolve(undefined);
    closed.resolve(undefined);
    await Promise.allSettled([released, next]);
    await pool.releaseAll();
    if (input.shared) Reflect.deleteProperty(globalThis, globalKey);
  }
}

// regression: sync-pool-release-does-not-fence-next-open
test('an unawaited release drains and closes the active database before the next identity opens', async () => {
  await checkActiveRelease({
    shared: false,
    drainTurns: 0,
    closeTurns: 0,
    rejectClose: false,
  });
});

test('generated active releases fence replacements through delayed cleanup and preserve close errors', async () => {
  await assertProperty(
    'unawaited active pool cleanup fences the next open through either API handle',
    fc.asyncProperty(
      fc.record({
        shared: fc.boolean(),
        drainTurns: fc.integer({ min: 0, max: 30 }),
        closeTurns: fc.integer({ min: 0, max: 30 }),
        rejectClose: fc.boolean(),
      }),
      checkActiveRelease
    )
  );
});

// regression: sync-pool-release-does-not-fence-next-open
test('a failed release still fences an earlier identity switch until its database closes', async () => {
  const pool = createSyncEnginePool();
  const drainStarted = Promise.withResolvers<undefined>();
  const drained = Promise.withResolvers<undefined>();
  const closed = Promise.withResolvers<undefined>();
  const closeStarted = Promise.withResolvers<undefined>();
  const failure = new Error('release cleanup failed');
  await pool.getOrCreate('A', () =>
    Promise.resolve(
      failingSwitchEngine({
        failure,
        drainStarted,
        drained,
        closeStarted,
        closed,
      })
    )
  );
  const oldSwitch = pool
    .getOrCreate('B', () => Promise.resolve(engine()))
    .catch((error: unknown) =>
      error instanceof Error ? error.message : String(error)
    );
  await drainStarted.promise;
  const released = pool.releaseAll().catch((error: unknown) => error);
  let opened = false;
  const next = pool.getOrCreate('C', () => {
    opened = true;
    return Promise.resolve(engine());
  });
  try {
    expect(await released).toBe(failure);
    await microtasks(100);
    expect(opened).toBe(false);
    drained.resolve(undefined);
    await closeStarted.promise;
    await microtasks(100);
    expect(opened).toBe(false);
    closed.resolve(undefined);
    await next;
    expect(opened).toBe(true);
    expect(await oldSwitch).toBe(
      'sync-engine-pool: getOrCreate aborted after releaseAll'
    );
  } finally {
    drained.resolve(undefined);
    closed.resolve(undefined);
    await Promise.allSettled([released, oldSwitch, next]);
    await pool.releaseAll();
  }
});
