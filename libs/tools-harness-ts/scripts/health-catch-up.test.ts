import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { dispatchOverdueHealth } from './health-catch-up';

const NOW = Date.parse('2026-12-14T09:00:00Z');

function run(
  created_at: string | null | undefined,
  display_title = 'Health · schedule',
  status = 'completed'
) {
  return { created_at, display_title, status };
}

function sweep(...runs: ReturnType<typeof run>[]) {
  const calls: (readonly string[])[] = [];
  const report = dispatchOverdueHealth({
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
  });
  return {
    report,
    dispatched: calls.filter((args) => args.includes('POST')),
  };
}

describe('a daily Health run GitHub did not start', () => {
  // regression: health-schedule-fired-a-day-late-leaving-a-day-unchecked
  test('is dispatched once a day has passed since the last one', () => {
    const late = sweep(run('2026-12-13T06:51:41Z'));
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
    expect(sweep(run('2026-12-13T09:00:01Z')).dispatched).toEqual([]);
  });
});

test('diagnostics leave the full Health deadline unchanged', () => {
  for (const status of ['completed', 'in_progress']) {
    const diagnostic = run(
      '2026-12-14T08:00:00Z',
      'Health · diagnostic',
      status
    );
    expect(sweep(diagnostic).dispatched).toHaveLength(1);
    expect(
      sweep(diagnostic, run('2026-12-13T09:00:00Z')).dispatched
    ).toHaveLength(1);
    expect(
      sweep(diagnostic, run('2026-12-14T07:00:00Z', 'Health · manual'))
        .dispatched
    ).toEqual([]);
  }
});

test('an older active full run prevents duplicate dispatch even behind another run', () => {
  for (const status of ['queued', 'pending', 'in_progress']) {
    expect(
      sweep(
        run('2026-12-13T08:00:00Z', 'Health · diagnostic'),
        run('2026-12-13T07:00:00Z'),
        run('2026-12-13T06:00:00Z', 'Health · manual', status)
      ).dispatched
    ).toEqual([]);
  }
});

test.each(['invalid', '', null, undefined])(
  'a malformed timestamp %p cannot justify another dispatch',
  (time) => {
    expect(() => sweep(run(time))).toThrow('timestamp');
  }
);
