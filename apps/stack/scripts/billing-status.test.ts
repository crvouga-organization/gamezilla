import { describe, expect, test } from 'bun:test';
import { PLUS_MEMBERSHIP_OFFER } from '@libs/billing-shared-ts/plus-membership-offer';
import { envFile } from '@libs/infra-shared-ts/envs';
import { billingStatusTool, collectBillingStatus } from './billing-status';

describe('billing:status', () => {
  test('reports valid production offer and config', () => {
    const report = collectBillingStatus();
    expect(report).toEqual({
      ok: true,
      offerProblems: [],
      provider: 'stripe',
      adsenseEnabled: true,
    });
  });

  test('reports offer validation problems when the offer is invalid', () => {
    const broken = {
      ...PLUS_MEMBERSHIP_OFFER,
      defaultPriceKey: 'missing_price',
    };
    const report = collectBillingStatus(broken, envFile('prd'));
    expect(report.ok).toBe(false);
    expect(report.offerProblems.length).toBeGreaterThan(0);
    expect(report.provider).toBe('stripe');
    expect(report.adsenseEnabled).toBe(true);
  });

  test('exposes a read-only agent tool returning structured JSON', async () => {
    const tool = billingStatusTool();
    expect(tool.agent.writes).toBeUndefined();
    const page = await tool.submit(new FormData());
    expect(page.done).toBe(true);
    expect(page.failed).toBe(false);
    expect(page.data).toEqual({
      ok: true,
      offerProblems: [],
      provider: 'stripe',
      adsenseEnabled: true,
    });
  });
});
