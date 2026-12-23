import { expect, test } from 'bun:test';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { APPLIED, danaAtApple } from './apple-notice-fixture';
import { FABRICS } from './email-link-fixture';

const SPELLINGS = ['account-delete', 'account-deleted'] as const;

test.each(
  FABRICS.flatMap((fabric) => SPELLINGS.map((type) => [type, fabric] as const))
)(
  'a notice that says %s takes the method away and is stored as account-delete (%s)',
  async (type, fabric) => {
    await using dana = await danaAtApple(fabric);
    expect(await dana.method()).not.toBeNull();
    const event = { type, event_time: dana.clock.now() };
    expect(await dana.arrives('deletion-1', event)).toEqual(APPLIED);
    expect(await dana.method()).toBeNull();
    expect(
      await dana.db.query(sql<{ type: string }>`
        SELECT type FROM idp_provider_events
      `)
    ).toEqual([{ type: 'account-delete' }]);
  }
);

test.each(FABRICS)(
  'the same deletion told in both spellings counts once (%s)',
  async (fabric) => {
    await using dana = await danaAtApple(fabric);
    const event_time = dana.clock.now();
    const [first, second] = SPELLINGS;
    await dana.arrives('deletion-1', { type: first, event_time });
    expect(
      await dana.arrives('deletion-1', { type: second, event_time })
    ).toEqual({ ok: true, result: 'replayed' });
  }
);
