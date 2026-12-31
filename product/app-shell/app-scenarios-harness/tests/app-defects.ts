import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import sql from '@platform/sql-shared/sql';
import type { QueryDef } from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import type { Scope } from '@product/command-scenarios-harness/simulation';
import type { Parts } from '@product/product-server-harness/stage';
import { PRODUCTION_PARTS } from '@product/product-server-harness/stage';
import {
  withTampering,
  withTamperingOnDevices,
} from '@product/product-server-harness/tampered-connection';
import { appsTarget } from '../src/app-target';

type Planted = Pick<KnownDefect, 'name' | 'breaks'> & {
  readonly parts: Parts;
  readonly among: readonly string[];
};

function planted({ name, breaks, parts, among }: Planted): KnownDefect {
  const scope: Scope = { actions: among, invariants: [breaks], maxSteps: 6 };
  return {
    name,
    breaks,
    faulty: appsTarget({ ...scope, parts }),
    correct: appsTarget(scope),
  };
}

const { app } = PRODUCTION_PARTS;

const untold = (table: string) => ({
  ...app.topicMap,
  [table]: {
    ...present(app.topicMap[table], `who hears of ${table}`),
    topics: () => [],
  },
});

function questionWithRows(name: string): QueryDef {
  const question = present(app.queries[name], name);
  assert.ok(!isResultQuery(question), `${name} returns rows`);
  return question;
}

function withoutWhatIsGone(name: string): Record<string, QueryDef> {
  const question = questionWithRows(name);
  const { run } = question;
  return {
    [name]: {
      ...question,
      run: async (ctx, params) => {
        const answer = Object.entries(await run(ctx, params));
        return Object.fromEntries(
          answer.map(([table, rows]) => [
            table,
            rows.filter((row) => row['deleted_at'] === null),
          ])
        );
      },
    },
  };
}

const showsTheTruth = (name: string, parts: Parts): KnownDefect => ({
  name,
  breaks: 'apps.show-what-is-true',
  faulty: appsTarget({ parts }),
  correct: appsTarget(),
});

function withLastingTrust(name: string): Record<string, QueryDef> {
  const { trustedForMs, ...question } = questionWithRows(name);
  assert.defined(trustedForMs, `${name} is trusted for a while only`);
  return { [name]: question };
}

export const SHOWN_FOR_LONG: readonly KnownDefect[] = [
  showsTheTruth('an app that only shows what it was told', {
    ...PRODUCTION_PARTS,
    askAgainMs: 0,
  }),
  showsTheTruth('an app that trusts the name of a stranger for a week', {
    ...PRODUCTION_PARTS,
    app: {
      ...app,
      queries: { ...app.queries, ...withLastingTrust('profilesByIds') },
    },
  }),
];

export const APP_DEFECTS: readonly KnownDefect[] = [
  planted({
    name: 'telling nobody that a space has changed',
    breaks: 'apps.show-what-is-true',
    parts: {
      ...PRODUCTION_PARTS,
      app: { ...app, topicMap: untold('spaces') },
    },
    among: ['opensApp', 'renameSpace', 'startSpace'],
  }),
  planted({
    name: 'leaving out of an answer what is gone',
    breaks: 'apps.forget-what-is-gone',
    parts: {
      ...PRODUCTION_PARTS,
      app: {
        ...app,
        topicMap: untold('friends_friendships'),
        queries: { ...app.queries, ...withoutWhatIsGone('friendships') },
      },
    },
    among: ['opensApp', 'everybodyWaits', 'removeFriend'],
  }),
  planted({
    name: 'an app that adds a space of its own',
    breaks: 'apps.invent-nothing',
    parts: withTamperingOnDevices({
      on: 'INSERT INTO spaces (id,',
      then: () =>
        sql`INSERT INTO spaces (id) VALUES (${'invented'}) ON CONFLICT (id) DO NOTHING`,
    }),
    among: ['opensApp', 'renameSpace'],
  }),
  planted({
    name: 'a device that cannot keep an answer',
    breaks: 'apps.work-without-failures',
    parts: withTamperingOnDevices({
      on: 'INSERT INTO sync_engine_query_snapshots',
      fails: 'no such column: retained',
    }),
    among: ['opensApp', 'renameSpace'],
  }),
  planted({
    name: 'a server that can never record a save',
    breaks: 'apps.finish-what-was-asked',
    parts: withTampering({
      on: 'INSERT INTO sync_engine_mutations_applied',
      fails: 'no unique constraint matches the conflict target',
    }),
    among: ['opensApp', 'renameSpace'],
  }),
  planted({
    name: 'work that fails after the answer',
    breaks: 'apps.work-after-an-answer-succeeds',
    parts: withTampering({
      on: 'FROM outbox_subscriptions',
      fails: 'relation "outbox_subscription" does not exist',
    }),
    among: ['opensApp', 'renameSpace'],
  }),
];
