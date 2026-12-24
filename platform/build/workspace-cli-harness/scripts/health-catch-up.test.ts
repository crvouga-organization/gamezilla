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

type Incidents = {
  readonly openIncidents: number;
  readonly releases: readonly string[];
};

const QUIET: Incidents = { openIncidents: 0, releases: [] };

function sweep(...runs: ReturnType<typeof run>[]) {
  return sweepWith(QUIET, ...runs);
}

function sweepWith(world: Incidents, ...runs: ReturnType<typeof run>[]) {
  const calls: (readonly string[])[] = [];
  const report = dispatchOverdueHealth({
    gh: (args) => {
      calls.push(args);
      if (!args.includes('GET')) return '';
      const filter = args[args.indexOf('--jq') + 1];
      if (!filter) throw new Error('missing jq filter');
      const path = args.find((arg) => arg.startsWith('repos/')) ?? '';
      const body = path.endsWith('/issues')
        ? Array.from({ length: world.openIncidents }, (_, index) => ({
            number: index + 1,
          }))
        : {
            workflow_runs: path.includes('deploy.yml')
              ? world.releases.map((updated_at) => ({ updated_at }))
              : runs,
          };
      const result = spawnSync('jq', ['-r', filter], {
        input: JSON.stringify(body),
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

describe('open SLO incidents waiting for Health to verify a repair', () => {
  const repaired = { openIncidents: 12, releases: ['2026-12-14T08:30:00Z'] };

  // regression: slo-incidents-wait-a-day-for-health
  test('get a full Health run once a newer release is live', () => {
    const swept = sweepWith(repaired, run('2026-12-14T07:00:00Z'));
    expect(swept.dispatched).toHaveLength(1);
    expect(swept.report).toContain('SLO incidents');
  });

  test('wait out the recheck interval so releases cannot run Health back to back', () => {
    expect(sweepWith(repaired, run('2026-12-14T07:00:01Z')).dispatched).toEqual(
      []
    );
  });

  test('do not repeat Health on a release it already measured', () => {
    const measured = { ...repaired, releases: ['2026-12-14T06:59:59Z'] };
    expect(sweepWith(measured, run('2026-12-14T07:00:00Z')).dispatched).toEqual(
      []
    );
    expect(
      sweepWith({ ...repaired, releases: [] }, run('2026-12-14T07:00:00Z'))
        .dispatched
    ).toEqual([]);
  });

  test('need an open incident', () => {
    expect(
      sweepWith({ ...repaired, openIncidents: 0 }, run('2026-12-14T07:00:00Z'))
        .dispatched
    ).toEqual([]);
  });

  test('never start a second run beside an active one', () => {
    expect(
      sweepWith(
        repaired,
        run('2026-12-14T06:00:00Z', 'Health · manual', 'in_progress')
      ).dispatched
    ).toEqual([]);
  });

  test('a malformed release time cannot justify a dispatch', () => {
    expect(() =>
      sweepWith(
        { ...repaired, releases: ['soon'] },
        run('2026-12-14T07:00:00Z')
      )
    ).toThrow('release timestamp');
  });
});
