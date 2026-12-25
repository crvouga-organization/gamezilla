import { expect, test } from 'bun:test';
import {
  bugReportDailyLimitForTrust,
  bugReportDailyLimitOnServer,
  bugReporterTrustOnServer,
} from '@libs/permissions-server-ts/bug-reporter-trust';
import { permissionPolicyForAdmins } from '@libs/permissions-shared-ts/permission-policy';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';

const DEVICE = '44444444-4444-4444-8444-444444444444';
const ALICE = '22222222-2222-4222-8222-222222222222';
const PAID_MEMBER = '55555555-5555-4555-8555-555555555555';
const DEVELOPER = '33333333-3333-4333-8333-333333333333';

const db = {
  query: (query: Sql<Record<string, unknown>>) => {
    const text = query.strings.join('?');
    if (text.includes('client_config')) {
      return Promise.resolve([
        {
          id: 'permission_policy',
          value: JSON.stringify(permissionPolicyForAdmins([DEVELOPER])),
          deleted_at: null,
        },
      ]);
    }
    if (
      text.includes('billing_subscriptions') &&
      query.values.includes(PAID_MEMBER)
    ) {
      return Promise.resolve([
        {
          id: 'sub-paid',
          status: 'active',
          current_period_end: '2099-01-01T00:00:00.000Z',
          cancel_at_period_end: false,
          confirmed_at: '2026-01-01T00:00:00.000Z',
          deleted_at: null,
        },
      ]);
    }
    return Promise.resolve([]);
  },
};

function trustOf(
  actor: Parameters<typeof bugReporterTrustOnServer>[1]['actor']
) {
  return bugReporterTrustOnServer(db, { actor, nowMs: 0 });
}

function dailyLimitOf(
  actor: Parameters<typeof bugReportDailyLimitOnServer>[1]['actor']
) {
  return bugReportDailyLimitOnServer(db, { actor, nowMs: 0 });
}

test('a sender the app does not know is a guest', async () => {
  expect(await trustOf(null)).toBe('guest');
  expect(await dailyLimitOf(null)).toBe(20);
});

test('a guest is a guest', async () => {
  const actor = { deviceId: DEVICE, accountId: ALICE, isAnon: true };
  expect(await trustOf(actor)).toBe('guest');
  expect(await dailyLimitOf(actor)).toBe(20);
});

test('a signed-in free person is a member with daily limit 100', async () => {
  const actor = { deviceId: DEVICE, accountId: ALICE, isAnon: false };
  expect(await trustOf(actor)).toBe('member');
  expect(await dailyLimitOf(actor)).toBe(100);
});

test('a signed-in paid person is a member with daily limit 100', async () => {
  const actor = { deviceId: DEVICE, accountId: PAID_MEMBER, isAnon: false };
  expect(await trustOf(actor)).toBe('member');
  expect(await dailyLimitOf(actor)).toBe(100);
});

test('an admin of the deployment is a developer with unlimited daily reports', async () => {
  const actor = { deviceId: DEVICE, accountId: DEVELOPER, isAnon: false };
  expect(await trustOf(actor)).toBe('developer');
  expect(await dailyLimitOf(actor)).toBeNull();
});

test('bugReportDailyLimitForTrust resolves policy quotas for each trust level', () => {
  expect(bugReportDailyLimitForTrust('guest')).toBe(20);
  expect(bugReportDailyLimitForTrust('member')).toBe(100);
  expect(bugReportDailyLimitForTrust('developer')).toBeNull();
});
