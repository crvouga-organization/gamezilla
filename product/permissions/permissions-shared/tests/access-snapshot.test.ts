import { expect, test } from 'bun:test';
import { ACCESS_RULES_ACTIVE } from '@product/app-config-shared/client-config-keys';
import { ruleOwnerKey } from '@product/permissions-shared/access-rules';
import {
  ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT,
  accessFromSnapshot,
  activeSubscriptions,
} from '@product/permissions-shared/access-snapshot';
import {
  decideGrant,
  offerBenefits,
} from '@product/permissions-shared/decide-for-actor';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { AccessSnapshot } from '@product/permissions-shared/read-access';

const now = new Date(CASE_NOW_MS).toISOString();
const badge = PERMISSION.profileShowBadge;

function mayShowBadge(access: AccessSnapshot) {
  const accountId = access.facts['accountId'];
  return decideGrant({
    ...access,
    actorId: typeof accountId === 'string' ? accountId : 'guest',
    key: badge,
  }).allowed;
}

test('a snapshot respects the published rule, account exceptions and their expiry', () => {
  const global = {
    id: ruleOwnerKey(null),
    settings: {
      [badge]: { value: true },
      [PERMISSION.billingSubscribe]: { value: false },
    },
    revision: 1,
    deleted_at: null,
  };
  const exception = {
    id: 'exception',
    owner_id: 'alice',
    settings: JSON.stringify({
      [badge]: { value: false, expiresAtMs: CASE_NOW_MS + 1 },
    }),
    revision: 1,
    deleted_at: null,
  };
  const config = new Map<string, Record<string, unknown>>();
  const rules = new Map<string, Record<string, unknown>>([
    [global.id, global],
    [exception.id, exception],
  ]);
  const tables = new Map([
    ['client_config', config],
    ['permissions_rules', rules],
  ]);
  const snapshot = (accountId: string | null, at = CASE_NOW_MS) =>
    accessFromSnapshot(tables, accountId, at);

  expect(mayShowBadge(snapshot('bob'))).toBe(false);
  config.set(ACCESS_RULES_ACTIVE, {
    id: ACCESS_RULES_ACTIVE,
    deleted_at: null,
  });
  expect(mayShowBadge(snapshot('alice'))).toBe(false);
  expect(mayShowBadge(snapshot('bob'))).toBe(true);
  expect(mayShowBadge(snapshot('alice', CASE_NOW_MS + 1))).toBe(true);
  const guest = snapshot(null);
  expect(mayShowBadge(guest)).toBe(false);
  expect(offerBenefits(guest.policy, guest.facts)).toEqual([]);
  rules.set(global.id, { ...global, deleted_at: now });
  expect(mayShowBadge(snapshot('bob'))).toBe(false);
});

test('a snapshot includes only live subscription rows belonging to the acting account', () => {
  const row = {
    id: 'current',
    account_id: 'alice',
    status: 'active',
    current_period_end: new Date(CASE_NOW_MS + 60_000).toISOString(),
    confirmed_at: now,
    updated_at: now,
    deleted_at: null,
  };
  const subscriptions = new Map<string, Record<string, unknown>>([
    [row.id, row],
  ]);
  const tables = new Map([['billing_subscriptions', subscriptions]]);
  const snapshot = (accountId: string | null) =>
    accessFromSnapshot(tables, accountId, CASE_NOW_MS);

  expect(mayShowBadge(snapshot('alice'))).toBe(true);
  expect(mayShowBadge(snapshot('bob'))).toBe(false);
  expect(mayShowBadge(snapshot(null))).toBe(false);
  subscriptions.set(row.id, { ...row, deleted_at: now });
  expect(mayShowBadge(snapshot('alice'))).toBe(false);
});

test('subscription rows use newest first, id for ties and undated rows last before applying the limit', () => {
  const rows = [
    { id: 'd', updated_at: null },
    { id: 'c', updated_at: new Date(CASE_NOW_MS - 1) },
    { id: 'b', updated_at: now },
    { id: 'a', updated_at: new Date(CASE_NOW_MS) },
    { id: 'deleted', updated_at: now, deleted_at: now },
  ];
  const ids = ['a', 'b', 'c', 'd'];
  for (const input of [rows, rows.toReversed()])
    expect(activeSubscriptions(input).map((row) => row['id'])).toEqual(ids);
  const more = Array.from(
    { length: ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT },
    (_, i) => ({
      id: String(i),
      updated_at: now,
    })
  );
  const selected = activeSubscriptions([...rows, ...more]);
  expect(selected).toHaveLength(ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT);
  expect(selected.map((row) => row['id'])).toEqual(
    more.map((row) => row.id).sort()
  );
});
