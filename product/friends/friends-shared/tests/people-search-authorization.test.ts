// regression: people-search-unenforced
import { describe, expect, test } from 'bun:test';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { searchProfiles } from '@product/friends-shared/search-profiles-query';
import { CASE_NOW_MS, identityFor } from '@product/permissions-shared/people';
import { openConformanceDb } from '@product/permissions-shared/world';
import { queryCtxOver } from './query-context.fixture';

async function authorized(
  person: 'guest' | 'account without a subscription'
): Promise<boolean> {
  const authorize = searchProfiles.authorize;
  if (authorize === undefined) return true;
  const db = await openConformanceDb(BILLING_TABLES);
  try {
    return await authorize(
      queryCtxOver(db, {
        ...identityFor(person),
        deviceId: 'device',
        now: () => new Date(CASE_NOW_MS),
      }),
      { query: 'a' }
    );
  } finally {
    await db.disconnect();
  }
}

describe('people search at the server', () => {
  test('a guest is refused', async () => {
    expect(await authorized('guest')).toBe(false);
  });

  test('a signed-in account is answered', async () => {
    expect(await authorized('account without a subscription')).toBe(true);
  });
});
