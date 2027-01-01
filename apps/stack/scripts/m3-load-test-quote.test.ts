import { describe, expect, test } from 'bun:test';
import {
  buildLoadTestQuote,
  formatQuoteMarkdown,
  HARD_BUDGET_CAP_USD,
} from './m3-load-test-quote';

describe('M3 Option (b) cost quote', () => {
  test('50 players x 60 min on PS_20 stays well below the $35 cap even with zero free-tier assumptions', () => {
    const quote = buildLoadTestQuote({
      players: 50,
      durationMinutes: 60,
      clusterSize: 'PS_20',
      budgetCapUsd: HARD_BUDGET_CAP_USD,
    });
    expect(quote.withinCap).toBe(true);
    expect(quote.worstCaseTotalUsd).toBeLessThan(HARD_BUDGET_CAP_USD);
    expect(quote.runawayMonthBackstopUsd).toBeLessThan(HARD_BUDGET_CAP_USD);
    expect(formatQuoteMarkdown(quote)).toContain('Zero free-tier assumptions');
  });

  test('rejects budget caps above $35 and tiers larger than PS_20', () => {
    expect(() =>
      buildLoadTestQuote({
        players: 50,
        durationMinutes: 60,
        clusterSize: 'PS_20',
        budgetCapUsd: 40,
      })
    ).toThrow();
    expect(() =>
      buildLoadTestQuote({
        players: 50,
        durationMinutes: 60,
        clusterSize: 'PS_40',
        budgetCapUsd: 35,
      })
    ).toThrow();
  });

  test('scales monotonically with player count and reports every meter', () => {
    const small = buildLoadTestQuote({
      players: 50,
      durationMinutes: 60,
      clusterSize: 'PS_20',
      budgetCapUsd: 35,
    });
    const large = buildLoadTestQuote({
      players: 500,
      durationMinutes: 60,
      clusterSize: 'PS_20',
      budgetCapUsd: 35,
    });
    expect(large.expectedTotalUsd).toBeGreaterThan(small.expectedTotalUsd);
    const ids = small.lines.map((line) => line.id);
    expect(ids).toContain('planetscaleBranch');
    expect(ids).toContain('workerRequests');
    expect(ids).toContain('objectGbSeconds');
    expect(ids).toContain('objectRowsWritten');
    expect(ids).toContain('databaseSentGb');
    expect(ids).toContain('githubActionsRunner');
  });
});
