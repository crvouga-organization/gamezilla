import { describe, expect, test } from 'bun:test';
import type { PuzzleActionBarPlanInput } from '../src/companion-policy';
import { buildPuzzleActionBarPlan } from '../src/companion-policy';

function input(
  partial: Partial<PuzzleActionBarPlanInput>
): PuzzleActionBarPlanInput {
  return {
    status: 'solving',
    hintStage: 'none',
    canGoForward: false,
    ...partial,
  };
}

function ids(slots: ReturnType<typeof buildPuzzleActionBarPlan>): string[] {
  return slots.map((s) => s.id);
}

function hasSolutionSlot(
  slots: ReturnType<typeof buildPuzzleActionBarPlan>
): boolean {
  return slots.some((s) => s.id === 'solution');
}

describe('the puzzle hint button after the idea is said', () => {
  test('once the idea is said, the hint offers the piece until it is marked', () => {
    const label = (partial: Partial<PuzzleActionBarPlanInput>) => {
      const hint = buildPuzzleActionBarPlan(input(partial))[0];
      return hint?.id === 'hint' ? hint.hintLabel : null;
    };
    expect(label({ ideaShown: true })).toBe('piece');
    expect(label({ ideaShown: true, hintStage: 'highlight' })).toBe('solution');
  });
});

describe('buildPuzzleActionBarPlan', () => {
  test('solving never offers Solution twice; the hint button escalates', () => {
    const stages = ['none', 'highlight', 'solution'] as const;
    const labels = stages.map((hintStage) => {
      const slots = buildPuzzleActionBarPlan(
        input({ status: 'solving', hintStage })
      );
      expect(hasSolutionSlot(slots)).toBe(false);
      const hint = slots[0];
      expect(hint?.id === 'hint' && hint.disabled).toBe(false);
      return hint?.id === 'hint' ? hint.hintLabel : null;
    });
    expect(labels).toEqual(['hint', 'solution', 'solution']);
    const loading = buildPuzzleActionBarPlan(input({ status: 'loading' }));
    const idle = loading[0];
    expect(idle?.id === 'hint' && idle.disabled).toBe(true);
  });

  test('revealed, solved or skipped: primary next button + retry action', () => {
    for (const status of ['revealed', 'solved', 'skipped'] as const) {
      const slots = buildPuzzleActionBarPlan(input({ status }));
      expect(ids(slots)).toEqual(['next', 'retry']);
      expect(slots[0]).toEqual({
        id: 'next',
        type: 'button',
        intent: 'primary',
      });
      expect(slots[1]?.type).toBe('action');
    }
  });

  // regression: puzzle-move-review-twice
  test('solving: hint and skip only, the hint held back while looking back', () => {
    const latest = buildPuzzleActionBarPlan(input({ status: 'solving' }));
    expect(ids(latest)).toEqual(['hint', 'skip']);
    expect(latest.map((s) => s.type === 'action' && s.disabled)).toEqual([
      false,
      false,
    ]);
    const earlier = buildPuzzleActionBarPlan(
      input({ status: 'solving', canGoForward: true })
    );
    expect(ids(earlier)).toEqual(['hint', 'skip']);
    expect(earlier[0]?.id === 'hint' && earlier[0].disabled).toBe(true);
  });

  test('loading: hint and skip both disabled', () => {
    const slots = buildPuzzleActionBarPlan(input({ status: 'loading' }));
    expect(ids(slots)).toEqual(['hint', 'skip']);
    expect(slots.every((s) => s.type === 'action' && s.disabled)).toBe(true);
  });

  test('wrong: solution + danger retry button + skip action', () => {
    const slots = buildPuzzleActionBarPlan(input({ status: 'wrong' }));
    expect(ids(slots)).toEqual(['solution', 'retry', 'skip']);
    const retry = slots.find((s) => s.id === 'retry');
    expect(retry).toEqual({ id: 'retry', type: 'button', intent: 'danger' });
    const skip = slots.find((s) => s.id === 'skip');
    expect(skip?.type === 'action' && skip.disabled).toBe(false);
  });
});

import {
  assessmentPlan,
  instructionPlan,
  reviewPlan,
} from '../src/companion-policy';

test.each(['lesson', 'puzzle'] as const)(
  'reserves %s feedback space according to the layout',
  (subject) => {
    const compact = instructionPlan(subject, 'compact');
    const wide = instructionPlan(subject, 'wide');
    expect(compact.reserve).toBe(true);
    expect(wide.reserve).toBe(subject === 'puzzle');
    expect(compact.lines).toBe(wide.lines);
  }
);

test('review progress remains finite with an empty record or extra verdicts', () => {
  for (const count of [-1, 0, 1, 5, 11])
    for (const total of [0, 1, 10]) {
      const summary = assessmentPlan('summary', count, total);
      const report = assessmentPlan('report', count, total);
      expect(summary.fraction).toBeGreaterThanOrEqual(0);
      expect(summary.fraction).toBeLessThanOrEqual(1);
      expect(summary.fraction).toEqual(report.fraction);
      expect(summary.grades).toBe('key');
      expect(report.grades).toBe('all');
    }
});

test.each([
  'loading',
  'idle',
  'invalid',
  'solving',
  'wrong',
  'skipped',
  'solved',
  'revealed',
] as const)('review never promotes an unavailable action for %s', (status) => {
  const options = buildPuzzleActionBarPlan(input({ status }));
  for (const failed of [true, false]) {
    const plan = reviewPlan(status, failed);
    expect(plan.retry).toBe(options.some((action) => action.id === 'retry'));
    expect(plan.next).toBe(options.some((action) => action.id === 'next'));
    expect(plan.repeatFirst).toBe(plan.retry && failed);
  }
});
