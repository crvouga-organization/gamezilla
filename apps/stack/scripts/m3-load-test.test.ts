import { describe, expect, test } from 'bun:test';
import {
  assertTestApiOrigin,
  formatReportMarkdown,
  percentile,
} from './m3-load-test';
import { buildLoadTestQuote } from './m3-load-test-quote';

describe('M3 load-generator safety guards and reporting', () => {
  test('accepts only https:// *.workers.dev hostnames containing m3-load-test', () => {
    expect(
      assertTestApiOrigin('https://demo-m3-load-test.acct.workers.dev').hostname
    ).toBe('demo-m3-load-test.acct.workers.dev');
    expect(() =>
      assertTestApiOrigin('https://api.production.example.com')
    ).toThrow();
    expect(() =>
      assertTestApiOrigin('http://demo-m3-load-test.acct.workers.dev')
    ).toThrow();
    expect(() =>
      assertTestApiOrigin('https://demo-production.acct.workers.dev')
    ).toThrow();
  });

  test('computes percentiles and renders report markdown', () => {
    expect(percentile([], 95)).toBe(0);
    expect(percentile([10, 20, 30, 40, 50], 95)).toBe(50);
    const md = formatReportMarkdown({
      apiOrigin: 'https://demo-m3-load-test.acct.workers.dev',
      startedAt: '2027-01-01T00:00:00Z',
      endedAt: '2027-01-01T01:00:00Z',
      players: 50,
      durationMinutes: 60,
      quote: buildLoadTestQuote({
        players: 50,
        durationMinutes: 60,
        clusterSize: 'PS_20',
        budgetCapUsd: 35,
      }),
      actions: [
        {
          action: 'health',
          count: 100,
          errors: 0,
          httpRequests: 100,
          bytesSent: 0,
          bytesReceived: 1_000,
          latenciesMs: [10, 20, 30],
        },
      ],
      cloudflare: {
        workerRequests: 100,
        workerCpuMs: 250,
        objectRequests: 0,
        objectGbSeconds: 0,
        objectRowsRead: 0,
        objectRowsWritten: 0,
        r2ClassAOps: 0,
        r2ClassBOps: 0,
      },
      database: {
        statementsTotal: 42,
        rowsReturnedTotal: 100,
        databaseBytes: 12_345,
      },
    });
    expect(md).toContain('M3 Option (b) load-test report');
    expect(md).toContain('Worker requests: 100');
    expect(md).toContain('`pg_stat_statements` calls: 42');
  });
});
