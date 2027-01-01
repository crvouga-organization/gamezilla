import { expect, test } from 'bun:test';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { drainOutbox } from '@platform/outbox-shared/drain';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { registerPrivacyConsumers } from '@product/account-privacy-server/privacy-consumers';
import {
  ERASE_AHEAD_OF_DEADLINE_MS,
  ERASE_WITHIN_MS,
  EXPORT_READY_WITHIN_MS,
} from '@product/account-privacy-shared/privacy-deadlines';
import { ACCOUNT_PRIVACY_TABLES } from '@product/account-privacy-shared/tables';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import { ASKED, ask, MINUTE, NO_ROOMS } from './privacy-request.fixture';

type Scenario = {
  readonly request: 'deletion' | 'export';
  readonly rounds: readonly number[];
  readonly erasing?: 'works' | 'fails';
  readonly exporting?: 'works' | 'fails';
  readonly preparation?: 'automatic' | 'on-demand';
};

async function judged(scenario: Scenario): Promise<boolean[]> {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  try {
    await reconcileSqliteSchema(
      db,
      registerTables([...ACCOUNT_PRIVACY_TABLES])
    );
    await reconcileOutbox(db);
    const outcomes: boolean[] = [];
    const erase: AccountPrivacyContribution['erase'] = async () => {
      if (scenario.erasing === 'fails') throw new Error('storage offline');
    };
    const contribution: AccountPrivacyContribution = {
      name: 'notes',
      snapshot: async () => {
        if (scenario.exporting === 'fails') throw new Error('notes offline');
        return {};
      },
      tables: ['notes'],
      withdrawalStatus: 'immediate',
      withdraw: async () => undefined,
      erase,
    };
    const registry = new OutboxConsumerRegistry();
    registerPrivacyConsumers(registry, [contribution], NO_ROOMS, {
      exportPreparation: scenario.preparation ?? 'automatic',
      judged: (onTime) => outcomes.push(onTime),
    });
    let ids = 0;
    const createId = () => `id-${++ids}`;
    await syncOutboxSubscriptions(db, {
      clock: { now: () => ASKED },
      registry,
    });
    await ask(db, scenario.request, createId);
    for (const at of scenario.rounds)
      await drainOutbox({
        db,
        clock: { now: () => at },
        createId,
        registry,
        objectStore: new ObjectStoreImplInMemory(),
      });
    return outcomes;
  } finally {
    await db.disconnect();
  }
}

const EXPORT_DUE = ASKED + EXPORT_READY_WITHIN_MS;
const ERASE_DUE = ASKED + ERASE_WITHIN_MS;

test('an export ready within 24 hours is kept, and counted once', async () => {
  expect(
    await judged({
      request: 'export',
      rounds: [ASKED + MINUTE, EXPORT_DUE + MINUTE],
    })
  ).toEqual([true]);
});

test('an export that fails before its deadline is counted as broken then, once', async () => {
  expect(
    await judged({
      request: 'export',
      exporting: 'fails',
      rounds: [ASKED + MINUTE, EXPORT_DUE + MINUTE],
    })
  ).toEqual([false]);
});

test('an export first prepared after its deadline is broken, and counted once', async () => {
  expect(
    await judged({
      request: 'export',
      rounds: [EXPORT_DUE + MINUTE, EXPORT_DUE + 2 * MINUTE],
    })
  ).toEqual([false]);
});

test('an export still not ready at its deadline is broken, and judged no sooner', async () => {
  expect(
    await judged({
      request: 'export',
      preparation: 'on-demand',
      rounds: [EXPORT_DUE - MINUTE],
    })
  ).toEqual([]);
  expect(
    await judged({
      request: 'export',
      preparation: 'on-demand',
      rounds: [EXPORT_DUE + MINUTE, EXPORT_DUE + 2 * MINUTE],
    })
  ).toEqual([false]);
});

test('an export that fails after its deadline is broken, and counted once', async () => {
  expect(
    await judged({
      request: 'export',
      exporting: 'fails',
      rounds: [EXPORT_DUE + MINUTE, EXPORT_DUE + 2 * MINUTE],
    })
  ).toEqual([false]);
});

test('an erasure a day ahead of its deadline is kept, and counted once', async () => {
  expect(
    await judged({
      request: 'deletion',
      rounds: [
        ERASE_DUE - ERASE_AHEAD_OF_DEADLINE_MS + MINUTE,
        ERASE_DUE + MINUTE,
      ],
    })
  ).toEqual([true]);
});

test('an erasure that only runs after its deadline is broken, once', async () => {
  expect(
    await judged({
      request: 'deletion',
      rounds: [ERASE_DUE + 5 * MINUTE, ERASE_DUE + 6 * MINUTE],
    })
  ).toEqual([false]);
});

test('an erasure that keeps failing is broken once its deadline passes', async () => {
  expect(
    await judged({
      request: 'deletion',
      erasing: 'fails',
      rounds: [
        ERASE_DUE - ERASE_AHEAD_OF_DEADLINE_MS + MINUTE,
        ERASE_DUE + MINUTE,
        ERASE_DUE + 2 * MINUTE,
      ],
    })
  ).toEqual([false]);
});
