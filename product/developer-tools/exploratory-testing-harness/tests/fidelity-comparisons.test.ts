import { describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { ScenarioResult } from '@platform/deterministic-scenario-shared/fidelity-gaps';
import type { Replayed } from '@product/scenario-player-harness/replay-request';
import type {
  ComparisonReport,
  ComparisonResult,
  PlannedComparison,
} from '../src/fidelity-comparisons';
import {
  compareScenarios,
  comparisonLine,
  comparisonSummary,
  readComparisonReport,
  verdictCounts,
} from '../src/fidelity-comparisons';

const SHA = 'd'.repeat(40);
const EACH_MS = 200_000;
const FINGERPRINT = '0123456789abcdef';

function plannedOnes(...keys: readonly string[]): readonly PlannedComparison[] {
  return keys.map((key) => ({
    key,
    source: 'corpus',
    target: 'test/garage',
    replay: null,
  }));
}

function simulated(failed: boolean): ScenarioResult {
  return {
    scenario: {
      target: 'test/garage',
      fidelity: 'in-process',
      seed: 1,
      input: null,
      network: null,
      steps: [{ action: 'enter', args: [] }],
      decisions: null,
    },
    commands: { applied: 1, skipped: 0, idle: 0 },
    failure: failed
      ? {
          phase: 'steps',
          step: 0,
          action: 'enter',
          virtualMs: 0,
          kind: 'invariant',
          invariant: 'garage.within-capacity',
          errorName: 'InvariantViolation',
          message: '4 cars inside',
          frames: [],
          fingerprint: FINGERPRINT,
        }
      : null,
  };
}

function played(key: string, outcome: ScenarioResult | null): Replayed {
  return { key, verdict: 'passes', detail: 'as recorded', text: '', outcome };
}

const AGREES: ComparisonResult = {
  verdict: 'agrees',
  reason: 'every invariant held in both',
  attempts: 1,
  reproduced: 0,
  judgement: null,
  finding: null,
};

async function compare(
  replays: readonly Replayed[],
  options: { readonly minutes?: number; readonly stopAfter?: number } = {}
) {
  const { clock } = createHarnessClock();
  const saved: ComparisonReport[] = [];
  const asked: string[] = [];
  const report = await compareScenarios(
    {
      sha: SHA,
      minutes: options.minutes ?? 60,
      planned: plannedOnes(...replays.map(({ key }) => key)),
    },
    {
      clock,
      stopRequested: () => asked.length >= (options.stopAfter ?? 99),
      simulate: async () => replays,
      compare: async (key) => {
        asked.push(key);
        clock.advance(EACH_MS);
        return AGREES;
      },
      save: (soFar) => {
        saved.push(soFar);
      },
    }
  );
  return { report, saved, asked };
}

describe('comparing scenarios one after the other', () => {
  test('every comparison is saved as soon as it is known', async () => {
    const { report, saved, asked } = await compare([
      played('a', simulated(false)),
      played('b', simulated(true)),
    ]);
    expect(asked).toEqual(['a', 'b']);
    expect(saved.map(({ comparisons }) => comparisons.length)).toEqual([1, 2]);
    expect(saved.map(({ left }) => left)).toEqual([1, 0]);
    expect(report.comparisons).toMatchObject([
      { key: 'a', fingerprint: null, elapsedMs: EACH_MS },
      { key: 'b', fingerprint: FINGERPRINT, elapsedMs: EACH_MS },
    ]);
    expect(readComparisonReport(JSON.parse(JSON.stringify(report)))).toEqual(
      report
    );
  });

  test('what does not fit into the time is left, not hurried', async () => {
    const replays = ['a', 'b', 'c'].map((key) => played(key, simulated(false)));
    const short = await compare(replays, { minutes: 5 });
    expect(short.asked).toEqual(['a', 'b']);
    expect(short.report.left).toBe(1);
    const stopped = await compare(replays, { stopAfter: 1 });
    expect(stopped.asked).toEqual(['a']);
    expect(stopped.report.left).toBe(2);
  });

  test('a recording the simulation cannot play is not played there either', async () => {
    const { report, asked } = await compare([
      { ...played('old', null), verdict: 'incompatible', detail: 'too old' },
    ]);
    expect(asked).toEqual([]);
    expect(report.comparisons).toMatchObject([
      { verdict: 'inconclusive', reason: 'too old', attempts: 0 },
    ]);
  });
});

test('the summary says what was compared, what it showed and what is left', async () => {
  const { report } = await compare(
    ['a', 'b'].map((key) => played(key, simulated(false))),
    { stopAfter: 1 }
  );
  const text = comparisonSummary(report);
  expect(text).toContain('1 behave alike');
  expect(text).toContain('1 more did not fit');
  expect(text).toContain('- agrees: a on `test/garage` (200 s)');
  expect(comparisonLine(verdictCounts([]))).toContain('nothing compared');
});
