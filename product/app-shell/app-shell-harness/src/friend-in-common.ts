import sql from '@platform/sql-shared/sql';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { accountIdOf } from '@product/test-world-harness/identity';

async function accountOf(s: ProductHarness, actor: string): Promise<string> {
  const account = await accountIdOf(s, actor);
  if (!account) throw new Error(`${actor} has no account`);
  return account;
}

export async function befriendInCommon(
  s: ProductHarness,
  a: string,
  b: string
): Promise<void> {
  const now = new Date(s.session.scheduler.clock.now()).toISOString();
  const friend = '00-friend-in-common';
  const [first, second] = [await accountOf(s, a), await accountOf(s, b)];
  await s.harness.serverSql.sqlClient.run(sql`
    INSERT INTO friends_friendships (
      id, user_low, user_high, created_at, updated_at
    ) VALUES
      (${`${a}-common`}, ${friend}, ${first}, ${now}, ${now}),
      (${`${b}-common`}, ${friend}, ${second}, ${now}, ${now})
  `);
}
