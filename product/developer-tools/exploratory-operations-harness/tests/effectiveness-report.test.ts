import { describe, expect, test } from 'bun:test';
import { EXPLORATORY_LABELS } from '@product/exploratory-findings-server/finding-labels';
import { NO_VOLUME } from '@product/exploratory-testing-harness/generation';
import type { EffectivenessFacts } from '../src/effectiveness-report';
import {
  effectivenessReport,
  measureEffectiveness,
} from '../src/effectiveness-report';
import {
  finding,
  HEALTHY,
  hoursAgo,
  RECENT_GENERATIONS,
  state,
} from './health-facts';
import { NOW } from './surroundings';

const HOUR_MS = 3_600_000;
const DECEMBER = {
  period: '2026-12',
  generations: 20,
  volume: {
    ...NO_VOLUME,
    runnerMs: 40 * HOUR_MS,
    batches: 5_000,
    scenarios: 2_880_000,
    commands: 14_400_000,
  },
};

const FACTS: EffectivenessFacts = {
  now: NOW,
  findings: [finding(['finding:product-bug'])],
  state: state(RECENT_GENERATIONS, {
    history: {
      since: hoursAgo(200),
      recent: [...RECENT_GENERATIONS],
      days: [],
      months: [DECEMBER],
    },
  }),
  targets: HEALTHY.targets,
  regressions: [],
};

function reported(changes: Partial<EffectivenessFacts> = {}): string {
  return effectivenessReport(
    'example/repo',
    measureEffectiveness({ ...FACTS, ...changes })
  );
}

describe('the report about what exploratory testing achieves', () => {
  test('every search asks for labels that exist', () => {
    const known = new Set(EXPLORATORY_LABELS.map(({ name }) => name));
    const asked = [...reported().matchAll(/label:"([^"]+)"/g)].map(
      ([, name]) => name ?? ''
    );
    expect(asked.length).toBeGreaterThan(10);
    expect(asked.filter((name) => !known.has(name))).toEqual([]);
    expect(reported()).not.toMatch(/undefined|NaN|Infinity/);
  });

  test('open and fixed product bugs can be told apart', () => {
    expect(reported()).toContain(
      'is:issue is:open label:"source:exploratory-testing" label:"finding:product-bug"'
    );
    expect(reported()).toContain(
      'is:issue is:closed label:"source:exploratory-testing" label:"finding:product-bug" label:"resolution:fixed"'
    );
  });

  test('product bugs are set against everything that was explored', () => {
    expect(reported()).toContain(
      'per million scenarios: 0.35; per runner-hour: 0.025'
    );
    expect(reported()).toContain('| 2026-12 | 20 | 40.0 | 5,000 | 2,880,000 |');
    expect(reported()).toContain('| 20 | 100 |');
  });

  test('a bug found before exploration was recorded says nothing about its yield', () => {
    const late = state(RECENT_GENERATIONS, {
      history: {
        since: hoursAgo(100),
        recent: [],
        days: [],
        months: [DECEMBER],
      },
    });
    expect(reported({ state: late })).toContain(
      ': 0; per million scenarios: 0'
    );
    expect(reported({ state: late })).toContain('Confirmed product bugs: 1');
  });

  test('it shows how much of the time runners explore, and what they reach', () => {
    expect(reported()).toContain(
      'exploring 50% of the time, with 4 lanes at work per runner and 75% of their time in scenarios'
    );
    expect(reported()).toContain(
      'because other work was waiting: 0 of 80; lost: 0'
    );
    expect(reported()).toContain('1 of 1 targets and 1 of 1 invariants');
  });

  test('comparisons with a real stack add up', () => {
    expect(reported()).toContain('16 behave alike, 6 say nothing');
  });

  test('without any exploration it says so', () => {
    const empty = reported({ state: null, findings: [] });
    expect(empty).toContain('No exploration is recorded yet.');
    expect(empty).toContain('Recordings shortened: not known yet');
    expect(empty).not.toMatch(/undefined|NaN|Infinity/);
  });
});

test('the report distinguishes missing faults from faults with no following work', () => {
  const targets = FACTS.targets.map((target) => ({
    ...target,
    actions: ['pay', 'lost', 'crash', 'full'],
    faults: ['lost', 'crash', 'full'],
    networks: ['ordinary'],
  }));
  const summary = reported({
    targets,
    state: state(RECENT_GENERATIONS, {
      coverage: {
        'services/purse': {
          'watch:crash': [1, 20],
          'site:crash': [1, 20],
          'watch:lost': [1, 20],
          'site:lost': [1, 20],
          'fired:lost': [1, 20],
          'site:lost@before-ack': [1, 20],
          'swept:lost@before-ack': [1, 20],
          'site:lost@retry': [1, 20],
          'fired:lost@retry': [1, 20],
          'act:crash': [1, 20],
          'act:lost': [1, 20],
          'pair:lost>pay': [8, 20],
          'pair:crash>lost': [1, 20],
          'pair:crash>elapse': [1, 20],
        },
      },
    }),
  });
  expect(summary).toContain('1 of 3 fault actions across 1 distinct pairs');
  expect(summary).toContain(
    'Confirmed injections for 1 of 2 monitored fault actions'
  );
  expect(summary).toContain(
    'Reached faults that never fired include services/purse crash'
  );
  expect(summary).toContain(
    'Faults missing a confirmed sweep include services/purse lost, services/purse network'
  );
  expect(summary).toContain(
    'confirmed 1 of 2 observed fault and operation phase combinations'
  );
  expect(summary).toContain(
    'Operation phases still missing a confirmed sweep include services/purse lost@retry'
  );
  expect(summary).toContain(
    'Confirmed sweeps missing recovery checks include services/purse lost@before-ack'
  );
  expect(summary).toContain('Unused faults include services/purse full');
  expect(summary).toContain(
    'Faults without a following command include services/purse crash'
  );
});
