import { describe, expect, test } from 'bun:test';
import { dispatchOverdueHealth } from './health-catch-up';

const NOW = Date.parse('2026-12-14T09:00:00Z');

function sweep(newest: string) {
  const calls: (readonly string[])[] = [];
  const report = dispatchOverdueHealth({
    gh: (args) => {
      calls.push(args);
      return args.includes('GET') ? `${newest}\n` : '';
    },
    repo: 'o/r',
    nowMs: NOW,
  });
  return {
    report,
    dispatched: calls.filter((args) => args.includes('POST')),
  };
}

describe('a daily Health run GitHub did not start', () => {
  // regression: health-schedule-fired-a-day-late-leaving-a-day-unchecked
  test('is dispatched once a day has passed since the last one', () => {
    const late = sweep('2026-12-13T06:51:41Z');
    expect(late.dispatched).toEqual([
      [
        'api',
        '-X',
        'POST',
        'repos/o/r/actions/workflows/health.yml/dispatches',
        '-f',
        'ref=main',
      ],
    ]);
    expect(late.report).toContain('it was dispatched');
  });

  test('is left alone while the last one is under a day old', () => {
    expect(sweep('2026-12-13T09:00:01Z').dispatched).toEqual([]);
  });
});
