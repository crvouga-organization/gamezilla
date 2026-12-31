import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { dispatchOverdueExploration } from './exploration-catch-up';

const NOW = Date.parse('2026-12-26T10:12:51Z');

function run(created_at: string | null | undefined, status = 'completed') {
  return { created_at, status };
}

function sweep(...runs: ReturnType<typeof run>[]): {
  readonly report: string;
  readonly dispatched: readonly (readonly string[])[];
} {
  return sweepPaused(false, ...runs);
}

function sweepPaused(
  paused: boolean,
  ...runs: ReturnType<typeof run>[]
): {
  readonly report: string;
  readonly dispatched: readonly (readonly string[])[];
} {
  const calls: (readonly string[])[] = [];
  const report = dispatchOverdueExploration({
    gh: (args) => {
      calls.push(args);
      if (!args.includes('GET')) return '';
      const filter = args[args.indexOf('--jq') + 1];
      if (!filter) throw new Error('missing jq filter');
      const result = spawnSync('jq', ['-r', filter], {
        input: JSON.stringify({ workflow_runs: runs }),
        encoding: 'utf8',
      });
      if (result.status !== 0) throw new Error(result.stderr);
      return result.stdout;
    },
    repo: 'o/r',
    nowMs: NOW,
    paused,
  });
  return {
    report,
    dispatched: calls.filter((args) => args.includes('POST')),
  };
}

describe('an Exploratory Testing run GitHub did not start', () => {
  // regression: exploratory-schedule-skipped-until-health-slo-breached
  test('is dispatched once three hours have passed since the last one', () => {
    const late = sweep(run('2026-12-26T02:20:59Z'));
    expect(late.dispatched).toEqual([
      [
        'api',
        '-X',
        'POST',
        'repos/o/r/actions/workflows/verify-exploratory-testing.yml/dispatches',
        '-f',
        'ref=main',
      ],
    ]);
    expect(late.report).toContain('it was dispatched');
  });

  test('is left alone while the last one is under three hours old', () => {
    expect(sweep(run('2026-12-26T07:12:52Z')).dispatched).toEqual([]);
  });
});

test('never start a second run beside an active one', () => {
  for (const status of ['queued', 'pending', 'in_progress']) {
    expect(
      sweep(run('2026-12-26T02:20:59Z'), run('2026-12-26T10:12:58Z', status))
        .dispatched
    ).toEqual([]);
  }
});

test('stays paused when exploratory testing is switched off', () => {
  expect(sweepPaused(true, run('2026-12-26T02:20:59Z')).dispatched).toEqual([]);
});

test.each(['invalid', '', null, undefined])(
  'a malformed timestamp %p cannot justify another dispatch',
  (time) => {
    expect(() => sweep(run(time))).toThrow('timestamp');
  }
);
