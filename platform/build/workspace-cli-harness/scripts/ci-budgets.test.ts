import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import {
  budgetInvariantViolations,
  MANDATED_MAX_SECONDS,
  stageForJob,
  stageForRun,
} from './ci-budgets';
import { editBudgets, loadBudgets, stageOf } from './ci-budgets-fixture';

const load = loadBudgets;
const edit = editBudgets;

describe('the budget file', () => {
  test('keeps the mandated absolute maximums', () => {
    const budgets = load();
    expect(MANDATED_MAX_SECONDS).toEqual({
      pr: 300,
      release: 300,
      nightly: 3600,
    });
    expect(budgets.mandatedMaxSeconds).toEqual(MANDATED_MAX_SECONDS);
    expect(budgets.stages['pr']?.ceilingSeconds).toBeLessThanOrEqual(300);
    expect(budgets.stages['release']?.ceilingSeconds).toBeLessThanOrEqual(300);
    expect(budgets.stages['nightly']?.ceilingSeconds).toBeLessThanOrEqual(3600);
  });

  test('keeps the mandated target ranges', () => {
    const { stages } = load();
    expect(stages['pr']?.targetSeconds).toEqual({ min: 30, max: 60 });
    expect(stages['release']?.targetSeconds).toEqual({ min: 120, max: 180 });
    expect(stages['nightly']?.targetSeconds).toEqual({ min: 900, max: 1800 });
  });

  test('satisfies every invariant', () => {
    expect(budgetInvariantViolations(load())).toEqual([]);
  });
});

describe('the budget file rejects edits that break an invariant', () => {
  test('successful merges must keep pace with the daily release target', () => {
    for (const value of [0, 20, 20.9]) {
      const budgets = edit((draft) => {
        draft.throughput.successfulMergesPerHour = value;
      });
      expect(budgetInvariantViolations(budgets).join('\n')).toContain(
        'hourly successful merges'
      );
    }
  });
  // regression: release-budget-above-mandated-ceiling
  test('a ceiling above the mandated maximum is refused', () => {
    const budgets = edit((d) => {
      stageOf(d, 'release').ceilingSeconds = 301;
    });
    expect(budgetInvariantViolations(budgets).join('\n')).toContain(
      'release: ceiling 301s exceeds the mandated 300s'
    );
  });

  test('a command stop at or after the ceiling is refused', () => {
    const budgets = edit((d) => {
      stageOf(d, 'pr').stopSeconds = 300;
    });
    expect(budgetInvariantViolations(budgets).join('\n')).toContain(
      'pr: commands must stop before the ceiling'
    );
  });

  test('a stage that slips out of the mandated set is refused', () => {
    const budgets = edit((d) => {
      delete d.stages['nightly'];
    });
    expect(budgetInvariantViolations(budgets).join('\n')).toContain(
      'nightly: the stage is missing'
    );
  });

  test('one workflow job cannot belong to two stages', () => {
    const budgets = edit((d) => {
      stageOf(d, 'reporting').workflows.push({ file: 'verify-pr.yml' });
    });
    expect(budgetInvariantViolations(budgets).join('\n')).toContain(
      'verify-pr.yml'
    );
  });

  test('a throughput requirement below 500 a day is refused', () => {
    const budgets = edit((d) => {
      d.throughput.requiredDeploymentsPerDay = 499;
    });
    expect(budgetInvariantViolations(budgets).join('\n')).toContain('500');
  });

  test('a rollback allowance above 30 seconds is refused', () => {
    const budgets = edit((d) => {
      d.throughput.rollbackSeconds = 31;
    });
    expect(budgetInvariantViolations(budgets).join('\n')).toContain('30s');
  });
});

describe('stage lookup', () => {
  const budgets = load();

  test('pull request and nightly runs map to their stage', () => {
    expect(
      stageForRun(budgets, {
        file: 'verify-pr.yml',
        displayTitle: 'Verify PR · pr #4',
      })?.name
    ).toBe('pr');
    expect(
      stageForRun(budgets, {
        file: 'verify-nightly.yml',
        displayTitle: 'Verify Nightly · diagnostic gate',
      })?.name
    ).toBe('nightly');
  });

  test('a release and a rollback share a file but not a stage', () => {
    expect(
      stageForRun(budgets, {
        file: 'deploy.yml',
        displayTitle: 'Release · push',
      })?.name
    ).toBe('release');
    expect(
      stageForRun(budgets, {
        file: 'deploy.yml',
        displayTitle: 'Release · rollback',
      })?.name
    ).toBe('rollback');
  });

  test('a workflow outside every stage has no budget', () => {
    expect(
      stageForRun(budgets, { file: 'new.yml', displayTitle: 'New' })
    ).toBeUndefined();
    expect(stageForJob(budgets, 'new.yml', 'job')).toBeUndefined();
  });
});
