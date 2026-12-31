import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { defineTable } from '@platform/db-schema-shared/define-table';
import sql from '@platform/sql-shared/sql';
import {
  type Mutation,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import { UnauthorizedError } from '@product/auth-shared/unauthorized-error';
import { CASE_NOW_MS, DMN_INPUT } from '@product/permissions-shared/people';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  insertStarted,
  startedEntries,
  utcMidnightOf,
} from '@product/permissions-shared/puzzle-ledger';
import {
  allOperations,
  authorizeOperation,
  checkMutationScope,
  mutationsDeclaring,
  OperationRefused,
  queryGuardOperation,
  replayOperation,
  routeGuardOperation,
  type ServerOperation,
  serverEnforcementLayer,
} from '@product/permissions-shared/server';
import { openConformanceDb } from '@product/permissions-shared/world';
import * as z from 'zod';

const billingSubscriptionsFixture = defineTable({
  domain: 'billing',
  name: 'billing_subscriptions',
  columns: {
    account_id: 'text',
    provider: 'text',
    provider_subscription_id: 'text',
    price_key: 'text',
    status: 'text',
    current_period_end: 'timestamp',
    cancel_at_period_end: 'boolean',
    confirmed_at: 'timestamp',
  },
});

const TABLES = [billingSubscriptionsFixture] as const;
const CTX = { decisionId: 'd', caseId: 'c', world: undefined } as const;

test('startedEntries builds bounded entries and insertStarted persists them', async () => {
  const midnight = utcMidnightOf(CASE_NOW_MS);
  const entries = startedEntries(
    { [DMN_INPUT.today]: 2, [DMN_INPUT.earlier]: 1 },
    CASE_NOW_MS
  );
  expect(entries).toEqual([
    { amount: 1, consumed_at: new Date(midnight).toISOString() },
    { amount: 1, consumed_at: new Date(midnight).toISOString() },
    { amount: 1, consumed_at: new Date(midnight - 1).toISOString() },
  ]);
  expect(
    startedEntries(
      { [DMN_INPUT.today]: 0, [DMN_INPUT.earlier]: 0 },
      CASE_NOW_MS
    )
  ).toEqual([]);
  expect(() =>
    startedEntries(
      { [DMN_INPUT.today]: 10_001, [DMN_INPUT.earlier]: 0 },
      CASE_NOW_MS
    )
  ).toThrow();

  const db = await openConformanceDb(TABLES);
  try {
    await insertStarted(db, { ownerId: 'owner-1', entries });
    const rows = await db.query<{ readonly id: string }>(
      sql`SELECT id FROM permissions_quota_ledger WHERE owner_id = ${'owner-1'}`
    );
    expect(rows).toHaveLength(3);
  } finally {
    await db.disconnect();
  }
});

test('OperationRefused and mutationsDeclaring validate detail and list declared mutations', () => {
  const err = new OperationRefused('quota exhausted');
  expect(err.name).toBe('OperationRefused');
  expect(err.message).toBe('the server refused: quota exhausted');
  expect(() => new OperationRefused('')).toThrow();
  expect(mutationsDeclaring(PERMISSION.profileEdit)).toContain('claimUsername');
});

test('serverEnforcementLayer evaluates allowed, refused, reason-mapped, and unmapped cases', async () => {
  const guest = { [DMN_INPUT.who]: 'guest' };
  const subscriber = { [DMN_INPUT.who]: 'subscriber' };
  const byWho: Readonly<Record<string, ServerOperation>> = {
    guest: async () => {
      throw new OperationRefused('blocked');
    },
    subscriber: async () => {},
  };
  const plain = serverEnforcementLayer({
    tables: TABLES,
    operationFor: (input) => byWho[String(input[DMN_INPUT.who])] ?? null,
  });
  const applies = present(plain.applies, 'plain.applies');
  expect(plain.observes).toEqual(['answer']);
  expect(applies(guest)).toBe(true);
  expect(applies({})).toBe(false);
  expect(await plain.decide(guest, CTX)).toEqual({ answer: 'no' });
  expect(await plain.decide(subscriber, CTX)).toEqual({ answer: 'yes' });
  expect(() => plain.decide({}, CTX)).toThrow('no server operation');

  const byMode: Readonly<Record<string, ServerOperation>> = {
    ok: async () => {},
    mutation: async () => {
      throw new MutationError('requires_account', 'need account');
    },
    unauth: async () => {
      throw new UnauthorizedError('guest');
    },
  };
  const reasoned = serverEnforcementLayer({
    tables: TABLES,
    reasons: { requires_account: 'sign in' },
    operationFor: (input) => byMode[String(input['mode'])] ?? null,
  });
  expect(reasoned.observes).toEqual(['answer', 'reason']);
  expect(await reasoned.decide({ ...guest, mode: 'ok' }, CTX)).toEqual({
    answer: 'yes',
    reason: 'none',
  });
  expect(await reasoned.decide({ ...guest, mode: 'mutation' }, CTX)).toEqual({
    answer: 'no',
    reason: 'sign in',
  });
  expect(await reasoned.decide({ ...guest, mode: 'unauth' }, CTX)).toEqual({
    answer: 'no',
    reason: 'unmapped: UnauthorizedError',
  });
});

test('serverEnforcementLayer detects side effects on refusal and rethrows unexpected errors', async () => {
  const dirty = serverEnforcementLayer({
    tables: TABLES,
    operationFor: () => async (c) => {
      await insertStarted(c.db, {
        ownerId: 'owner-dirty',
        entries: [{ amount: 1, consumed_at: '2026-09-19T00:00:00.000Z' }],
      });
      throw new OperationRefused('mutated before refusing');
    },
  });
  await expect(dirty.decide({ [DMN_INPUT.who]: 'guest' }, CTX)).rejects.toThrow(
    'changed stored rows'
  );

  const crash = serverEnforcementLayer({
    tables: TABLES,
    operationFor: () => async () => {
      throw new Error('unexpected boom');
    },
  });
  await expect(crash.decide({ [DMN_INPUT.who]: 'guest' }, CTX)).rejects.toThrow(
    'unexpected boom'
  );
});

test('server-only operations cannot enter the replicated mutation replay path', () => {
  const serverOnly: Mutation<unknown> = {
    name: 'openBillingPortal',
    execution: 'server',
    args: z.object({}),
    result: z.string(),
    expiresAfterMs: 60_000,
  };
  expect(() => replayOperation(serverOnly, () => ({}))).toThrow(
    'Replay requires a replicated mutation'
  );
});

test('replay, scope, authorize, route, query, and composite server operations execute guards', async () => {
  const sampleMutation: Mutation<{ readonly label: string }> = {
    name: 'ensureDevice',
    args: z.object({ label: z.string() }),
    run: async () => {},
  };
  const subscriber = { [DMN_INPUT.who]: 'subscriber' };
  const guest = { [DMN_INPUT.who]: 'guest' };
  const byKind: Readonly<Record<string, ServerOperation>> = {
    'replay-ok': replayOperation(sampleMutation, () => ({ label: 'ok' })),
    'replay-bad': replayOperation(sampleMutation, () => ({ label: 42 })),
    scope: checkMutationScope('ensureDevice', async () => {}),
    auth: authorizeOperation('openBillingPortal'),
    route: routeGuardOperation(PERMISSION.billingManage),
    query: queryGuardOperation(PERMISSION.billingManage),
    'scope-err': checkMutationScope('ensureDevice', async () => {
      throw new Error('non-mutation failure');
    }),
  };
  const ops = serverEnforcementLayer({
    tables: TABLES,
    operationFor: (input) => byKind[String(input['kind'])] ?? null,
  });

  expect(await ops.decide({ ...subscriber, kind: 'replay-ok' }, CTX)).toEqual({
    answer: 'yes',
  });
  await expect(
    ops.decide({ ...subscriber, kind: 'replay-bad' }, CTX)
  ).rejects.toThrow('bad args');
  expect(await ops.decide({ ...subscriber, kind: 'scope' }, CTX)).toEqual({
    answer: 'yes',
  });
  expect(await ops.decide({ ...guest, kind: 'auth' }, CTX)).toEqual({
    answer: 'no',
  });
  expect(await ops.decide({ ...subscriber, kind: 'route' }, CTX)).toEqual({
    answer: 'yes',
  });
  expect(await ops.decide({ ...guest, kind: 'route' }, CTX)).toEqual({
    answer: 'no',
  });
  expect(await ops.decide({ ...subscriber, kind: 'query' }, CTX)).toEqual({
    answer: 'yes',
  });
  expect(await ops.decide({ ...guest, kind: 'query' }, CTX)).toEqual({
    answer: 'no',
  });
  await expect(
    ops.decide({ ...subscriber, kind: 'scope-err' }, CTX)
  ).rejects.toThrow('non-mutation failure');
});

test('allOperations requires unanimous allow or refusal and rethrows unexpected errors', async () => {
  const okOp = async () => {};
  const denyOp = async () => {
    throw new OperationRefused('no');
  };
  const boomOp = async () => {
    throw new Error('boom');
  };
  const byMode: Readonly<Record<string, ServerOperation>> = {
    'all-ok': allOperations([okOp, okOp]),
    'all-deny': allOperations([denyOp, denyOp]),
    mixed: allOperations([okOp, denyOp]),
    boom: allOperations([boomOp]),
  };
  const layer = serverEnforcementLayer({
    tables: TABLES,
    operationFor: (input) => byMode[String(input['mode'])] ?? null,
  });

  expect(
    await layer.decide({ [DMN_INPUT.who]: 'guest', mode: 'all-ok' }, CTX)
  ).toEqual({ answer: 'yes' });
  expect(
    await layer.decide({ [DMN_INPUT.who]: 'guest', mode: 'all-deny' }, CTX)
  ).toEqual({ answer: 'no' });
  await expect(
    layer.decide({ [DMN_INPUT.who]: 'guest', mode: 'mixed' }, CTX)
  ).rejects.toThrow('1 of 2 operations refused');
  await expect(
    layer.decide({ [DMN_INPUT.who]: 'guest', mode: 'boom' }, CTX)
  ).rejects.toThrow('boom');
});
