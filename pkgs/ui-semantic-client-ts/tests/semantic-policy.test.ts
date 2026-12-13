import { describe, expect, test } from 'bun:test';
import { surfaceEdge } from '@pkgs/ui-root-client-ts/layout-props';
import { actionCapacity, actionTreatment } from '../src/action-policy';
import { alertPolicy, messagePlan, statePolicy } from '../src/content-policy';
import {
  compareTogether,
  confirmationPolicy,
  fieldPlan,
  responsePlan,
  selectionPolicy,
  surfacePlan,
} from '../src/interaction-policy';

describe('semantic presentation policies', () => {
  test('selection policies respond to size and task', () => {
    for (const count of [0, 1, 2, 4, 5, 40, 41, 1000]) {
      for (const purpose of ['answer', 'resource', 'coordinate'] as const) {
        expect(selectionPolicy(purpose, count, false).searchable).toBe(
          count > 40
        );
        expect(selectionPolicy(purpose, count, true).searchable).toBe(true);
      }
      expect(compareTogether('sort', count)).toBe(count > 0 && count <= 4);
      expect(compareTogether('mode', count)).toBe(false);
    }
  });
});
for (const mode of ['compact', 'wide'] as const) {
  test(
    'a decision remains focused and contextual work adapts on ' + mode,
    () => {
      for (const [purpose, plan] of Object.entries(surfacePlan)) {
        const focused = [
          'decision',
          'denial',
          'review',
          'credentials',
        ].includes(purpose);
        expect(surfaceEdge(plan.presentation, mode)).toBe(
          focused ? undefined : mode === 'wide' ? 'side' : 'bottom'
        );
      }
    }
  );
  test(
    'a persistent blocker reserves space only where it covers choices on ' +
      mode,
    () => {
      for (const scope of [
        'task',
        'page',
        'session',
        'turn',
        'play',
        'initial-blocker',
      ] as const)
        for (const lifetime of ['event', 'condition'] as const) {
          const policy = alertPolicy(
            scope,
            lifetime,
            mode === 'wide' ? 'desktop' : 'tablet'
          );
          expect(policy.persistent).toBe(lifetime === 'condition');
          expect(policy.reserve).toBe(
            mode === 'compact' && scope === 'initial-blocker'
          );
          expect(
            alertPolicy(scope, lifetime, mode === 'wide' ? 'desktop' : 'tablet')
          ).toEqual(policy);
        }
    }
  );
  test('operation scope determines available room on ' + mode, () => {
    for (const scope of [
      'task',
      'item',
      'workflow',
      'choice',
      'command',
      'step',
      'turn',
    ] as const) {
      const plan = actionCapacity(scope, mode);
      expect(plan.fullWidth === true).toBe(
        scope === 'step' || (scope === 'workflow' && mode === 'compact')
      );
      expect(plan.flex !== undefined && plan.fullWidth === true).toBe(false);
    }
  });
}
describe('consequences and content', () => {
  test('selection cannot turn a destructive request into the primary action', () => {
    for (const selected of [true, false, undefined]) {
      expect(actionTreatment('request-removal', selected).intent).toBe(
        'danger'
      );
      expect(actionTreatment('prerequisite', selected).intent).toBe('neutral');
    }
    for (const consequence of ['destructive', 'delete', 'end-session'] as const)
      expect(confirmationPolicy(consequence).variant).toBe('destructive');
    for (const consequence of ['leave', 'change'] as const)
      expect(confirmationPolicy(consequence).variant).toBe('default');
  });
  test('pending, missing and failed content occupy the same scope', () => {
    for (const scope of ['item', 'section', 'page', 'document'] as const) {
      expect(statePolicy(scope).variant).toBe(
        scope === 'page' || scope === 'document' ? 'fill' : 'compact'
      );
    }
  });
});

for (const meaning of [
  'text',
  'email',
  'link',
  'search',
  'number',
  'digits',
  'dimension',
  'username',
  'seed',
  'proper-name',
] as const) {
  test('resolves field behavior for ' + meaning, () => {
    const plan = fieldPlan(meaning);
    expect(plan).toEqual(fieldPlan(meaning));
    expect(plan.numeric).toBe(['digits', 'dimension'].includes(meaning));
    expect(plan.exact).toBe(
      ['link', 'username', 'seed', 'search'].includes(meaning)
    );
    expect(plan.grouped).toBe(meaning === 'dimension');
    if (plan.numeric) expect(plan.input).toBe('text');
    if (meaning === 'search' || meaning === 'number' || meaning === 'email')
      expect(plan.input).toBe(meaning);
  });
}

test('bounded comments expose the limit and incident reports expand with their content', () => {
  expect(responsePlan.comment.count).toBe(true);
  expect(responsePlan.description.grow).toBe(false);
  expect(responsePlan.report.grow).toBe(true);
  expect(responsePlan.report.rows).toBeGreaterThan(responsePlan.comment.rows);
});

test('a prerequisite remains in flow only on a phone', () => {
  for (const point of ['mobile', 'desktop', 'tablet', undefined] as const) {
    expect(alertPolicy('prerequisite', 'condition', point).inline).toBe(
      point === 'mobile'
    );
    expect(alertPolicy('page', 'condition', point).inline).toBe(false);
  }
});

test.each(['compact', 'wide'] as const)(
  'the %s inbox dates replies once and marks expired messages inactive',
  (layout) => {
    for (const reply of [false, true])
      for (const unread of [false, true])
        for (const expired of [false, true])
          expect(messagePlan(layout, reply, unread, expired)).toEqual({
            unread: unread && !expired,
            dateWithReply: layout === 'compact' && reply,
            separateReplies: layout === 'compact',
          });
  }
);
