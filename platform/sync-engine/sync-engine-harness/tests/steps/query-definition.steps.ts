import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { setWorld, stepsFor } from '@platform/gherkin-shared/registry';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type {
  QueryCtx,
  QueryDef,
  QueryTables,
} from '@platform/sync-engine-shared/queries-types';

type Definition = Readonly<Record<string, unknown>>;

type QueryCase = {
  base: Definition | null;
  outcome: Promise<unknown> | null;
};

const { Given, When, Then } = stepsFor<QueryCase>();

/**
 * These rules are about refused definitions and run no sync system. A sync
 * world would rightly report each refusal as a failure nobody handled.
 */
setWorld<QueryCase>({
  matches: (ctx) => ctx.featureUri.endsWith('/query-definition.feature'),
  create: async () => ({ base: null, outcome: null }),
  dispose: async () => undefined,
});

const ctx: QueryCtx = {
  db: { query: async () => [] },
  env: {
    actorId: 'person',
    deviceId: 'device',
    accountId: 'account',
    isAnon: false,
    now: () => new Date(0),
  },
};

const BOOKMARK = { next: () => null, open: async () => [] };
const SINGLE_RUN = async (): Promise<QueryTables> => ({ notes: [] });
const BATCH_RUN = async (
  _c: unknown,
  list: readonly unknown[]
): Promise<QueryTables[]> => list.map(() => ({ notes: [] }));

function define(input: Definition): QueryDef<unknown> {
  return Reflect.apply(defineQuery, undefined, [input]);
}

function start(w: QueryCase, extra: Definition): void {
  const base = {
    name: 'notesUnderTest',
    hydrates: ['notes'],
    run: SINGLE_RUN,
    ...extra,
  };
  expect(() => define(base)).not.toThrow();
  w.base = base;
}

function baseOf(w: QueryCase): Definition {
  return present(w.base, 'query definition');
}

function rejects(w: QueryCase, extra: Definition, reason: string): void {
  expect(() => define({ ...baseOf(w), ...extra })).toThrow(reason);
}

Given('a query with a bookmark', (w) => start(w, { bookmark: BOOKMARK }));

Given('a query shared by everyone', (w) =>
  start(w, { sharedCacheTopic: 'public:notes' })
);

Given('a query with changesAlsoWith', (w) =>
  start(w, { changesWith: 'owner', changesAlsoWith: ['system:notes'] })
);

Given('a query declaring hydrates', (w) => start(w, {}));

Given('a query with runMany', (w) => start(w, { runMany: BATCH_RUN }));

Then('it may not declare runMany', (w) =>
  rejects(w, { runMany: BATCH_RUN }, 'answered for one person alone')
);

Then('it may not be shared by everyone', (w) =>
  rejects(
    w,
    { sharedCacheTopic: 'public:notes' },
    'answered for one person alone'
  )
);

Then('it may not declare a bookmark', (w) =>
  rejects(w, { bookmark: BOOKMARK }, 'answered for one person alone')
);

Then('its changesWith is the owner', (w) => {
  rejects(
    w,
    { changesWith: 'followed' },
    'only a list of the owner names what else changes it'
  );
  rejects(
    w,
    { changesWith: undefined },
    'only a list of the owner names what else changes it'
  );
});

When('its run returns different table keys', (w) => {
  const q = define({
    ...baseOf(w),
    run: async (): Promise<QueryTables> => ({ other: [] }),
  });
  w.outcome = q.run(ctx, {});
});

When('runMany returns fewer results than requested', (w) => {
  const q = define({
    ...baseOf(w),
    runMany: async (): Promise<QueryTables[]> => [],
  });
  w.outcome = present(q.runMany, 'runMany')(ctx, [{}]);
});

Then('the query is rejected', async (w) => {
  await expect(present(w.outcome, 'query outcome')).rejects.toThrow(
    /run keys|runMany must answer every request/
  );
});
