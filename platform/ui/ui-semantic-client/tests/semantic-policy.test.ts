import { describe, expect, test } from 'bun:test';
import { surfaceEdge } from '@platform/ui-client/layout-props';
import type { JSX } from '@solidjs/web';
import {
  actionCapacity,
  actionTreatment,
  optionPolicy,
} from '../src/action-policy';
import { alertPolicy, messagePlan, statePolicy } from '../src/content-policy';
import {
  commandCue,
  confirmationPolicy,
  fieldPlan,
  resolveActionCue,
  responsePlan,
  selectionPolicy,
  surfacePolicy,
} from '../src/interaction-policy';
import { choicePolicy } from '../src/semantic-selection';

describe('semantic presentation policies', () => {
  test('selection policies respond to size and task', () => {
    for (const count of [0, 1, 2, 4, 5, 40, 41, 1000]) {
      for (const purpose of ['answer', 'resource', 'coordinate'] as const) {
        expect(selectionPolicy(purpose, count, false).searchable).toBe(
          count > 40
        );
        expect(selectionPolicy(purpose, count, true).searchable).toBe(true);
      }
      const labels = Array.from({ length: count }, () => 'Newest');
      expect(choicePolicy.together('sort', labels)).toBe(
        count > 0 && count <= 4
      );
      expect(choicePolicy.together('mode', labels)).toBe(false);
    }
  });
  // regression: segment-label-broken-inside-a-word
  test('segments compare only labels whose words stay whole on a phone', () => {
    for (const labels of [
      ['Easy', 'Medium', 'Hard'],
      ['Automatic', 'Regular', 'Large'],
      ['Never', 'Before passing', 'Words and passing'],
      ['Newest first', 'Oldest first'],
    ])
      expect(choicePolicy.together('preference', labels)).toBe(true);
    for (const labels of [
      ['Paper', 'Tournament green', 'Walnut', 'Ocean'],
      ['Carved', 'Neo', 'Classic', 'High contrast'],
    ])
      expect(choicePolicy.together('preference', labels)).toBe(false);
  });
});
for (const mode of ['compact', 'wide'] as const) {
  test(
    'a decision remains focused and contextual work adapts on ' + mode,
    () => {
      for (const [purpose, plan] of Object.entries(surfacePolicy.defaults)) {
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
    for (const consequence of [
      'destructive',
      'delete',
      'leave',
      'end-session',
    ] as const)
      expect(confirmationPolicy(consequence).variant).toBe('destructive');
    expect(confirmationPolicy('change').variant).toBe('default');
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

test('a prerequisite remains in flow only on a phone; a page condition joins the flow on a wide layout and floats above the compact footer', () => {
  for (const point of ['mobile', 'desktop', 'tablet', undefined] as const) {
    expect(alertPolicy('prerequisite', 'condition', point).inline).toBe(
      point === 'mobile'
    );
    expect(alertPolicy('page', 'condition', point).inline).toBe(
      point === 'desktop' || point === undefined
    );
    expect(alertPolicy('page', 'event', point).inline).toBe(false);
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

describe('semantic action and option audio cues', () => {
  test('resolveActionCue maps directional, retry, cancel, copy, and destructive tasks', () => {
    expect(resolveActionCue('confirm', 'back', 'cancel')).toBe('confirm');
    expect(resolveActionCue(undefined, 'forward', 'cancel')).toBe('forward');
    expect(resolveActionCue(undefined, undefined, 'copy')).toBe('copy');
    expect(resolveActionCue(undefined, undefined, 'cancel')).toBe('cancel');
    expect(resolveActionCue(undefined, undefined, 'back')).toBe('back');
    expect(resolveActionCue(undefined, undefined, 'return-to-board')).toBe(
      'back'
    );
    expect(resolveActionCue(undefined, undefined, 'undo-move')).toBe('back');
    expect(resolveActionCue(undefined, undefined, 'previous')).toBe(
      'page-back'
    );
    expect(resolveActionCue(undefined, undefined, 'next')).toBe('page-forward');
    expect(resolveActionCue(undefined, undefined, 'retry')).toBe('retry');
    expect(resolveActionCue(undefined, undefined, 'resign')).toBe(
      'press-destructive'
    );
    expect(resolveActionCue(undefined, undefined, 'leave')).toBe(
      'press-destructive'
    );
  });

  test('commandCue and optionPolicy map directional, cancel, and destructive cues', () => {
    expect(commandCue({ intent: 'undo-wall' })).toBe('back');
    expect(commandCue({ intent: 'reload-snapshot' })).toBe('retry');
    expect(commandCue({ intent: 'move-earlier' })).toBe('step-up');
    expect(commandCue({ intent: 'move-later' })).toBe('step-down');
    expect(
      optionPolicy(
        { task: 'close', label: 'Close', run: () => undefined },
        undefined
      ).cue
    ).toBe('cancel');
    expect(
      optionPolicy(
        { task: 'leave', label: 'Leave', run: () => undefined },
        undefined
      ).cue
    ).toBe('press-destructive');
    expect(
      optionPolicy(
        { task: 'clear-results', label: 'Clear', run: () => undefined },
        undefined
      ).cue
    ).toBe('press-destructive');
    expect(
      optionPolicy(
        { task: 'up', label: 'Move up', run: () => undefined },
        undefined
      ).cue
    ).toBe('step-up');
    expect(
      optionPolicy(
        { task: 'down', label: 'Move down', run: () => undefined },
        undefined
      ).cue
    ).toBe('step-down');
  });
});

type View = Parameters<typeof choicePolicy.setup>[0];

function answers(
  labels: readonly JSX.Element[],
  art?: { lines: string; accent: string }
) {
  return labels.map((label, index) => ({ key: String(index), label, art }));
}

function listOf(count: number, view: View) {
  const people = Array.from({ length: count }, () => 'Someone');
  return choicePolicy.setup(view, {
    purpose: 'assignment',
    options: answers(people),
  });
}

test('a menu fits beside the field, a longer list takes the available edge', () => {
  const phone = { width: 390, height: 844 };
  const desktop = { width: 1280, height: 800 };
  for (const view of [phone, desktop]) {
    expect(listOf(2, view)).toBe('dropdown');
    expect(listOf(3, view)).toBe('dropdown');
    expect(surfacePolicy.panel(view, 'help')).toBe('modal');
    expect(listOf(24, view)).toBe('responsive');
  }
  expect(surfacePolicy.panel(phone, 'grouped')).toBe('responsive');
  expect(surfacePolicy.panel(desktop, 'grouped')).toBe('modal');
  expect(listOf(7, phone)).toBe('responsive');
  expect(listOf(7, desktop)).toBe('modal');
  expect(listOf(4, { ...phone, height: 360 })).toBe('responsive');
});

const VIEWS = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
] as const;

const INLINE = VIEWS.map(() => 'inline' as const);
const PICTURE = document.createElement('i');
const ART = { lines: 'M0 0h8', accent: 'M0 4h8' };

function placements(labels: readonly JSX.Element[], art?: typeof ART) {
  return VIEWS.map((view) =>
    choicePolicy.setup(view, { options: answers(labels, art) })
  );
}

// regression: few-short-choices-behind-a-list
test('few short answers stand side by side in every window', () => {
  for (const labels of [
    ['Classic', 'King of the Hill with a long name'],
    ['Easy', 'Medium', 'Hard'],
    ['Untimed', '3 + 2', '5 min', '10 min', 'Custom'],
    ['Any clock', 'Untimed', '3 + 2', '5 min', '10 min', 'Custom'],
    ['7×6 · Connect 4', '8×7 · Connect 4', '9×7 · Connect 5'],
    [PICTURE, PICTURE],
  ])
    expect(placements(labels)).toEqual(INLINE);
  expect(placements(['Round robin', 'Arena', 'Swiss'], ART)).toEqual(INLINE);
});

test('many, long or unmeasurable answers wait in a list', () => {
  for (const labels of [
    [],
    ['Only one'],
    ['1', '2', '3', '4', '5', '6', '7'],
    ['Reach the far edge', 'Reach the hill', 'Reach the opposite row'],
    ['Short', 'An answer far too long for one row of a phone', 'Hard'],
    [PICTURE, PICTURE, PICTURE],
  ])
    expect(placements(labels)).not.toContain('inline');
  expect(
    placements(['Classic', 'King of the Hill', 'Chess960'], ART)
  ).not.toContain('inline');
});
