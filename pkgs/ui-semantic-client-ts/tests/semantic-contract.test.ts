import { expect, test } from 'bun:test';
import manifest from '../package.json' with { type: 'json' };
import {
  activationPolicy,
  operationKeys,
  outcomePlan,
} from '../src/action-policy';
import { detailPlan } from '../src/content-policy';
import { changeSuccessFeedback, progressPlan } from '../src/interaction-policy';
import type { ActionProps } from '../src/semantic-action';
import type { Entry } from '../src/semantic-collection';
import type { FieldProps } from '../src/semantic-field';
import type { Directory, Page } from '../src/semantic-page';
import type { Section } from '../src/semantic-section';
import type { ChoiceOption } from '../src/semantic-selection';
import type { Progress } from '../src/semantic-session';
import type { Empty } from '../src/semantic-state';
import type {
  ChangeProps,
  Confirmation,
  SurfaceProps,
} from '../src/semantic-surface';
import {
  activityMeasure,
  directoryPlan,
  regionPlan,
  sectionPlan,
  type Tracking,
} from '../src/structure-policy';

type PresentationKey =
  | 'class'
  | 'style'
  | 'classList'
  | 'sx'
  | 'size'
  | 'align'
  | 'layout'
  | 'gap'
  | 'theme'
  | 'tone'
  | 'placement'
  | 'animation'
  | 'variant'
  | 'as'
  | 'color'
  | 'icon'
  | 'ref'
  | 'width'
  | 'height'
  | 'zIndex';
type Forbidden<T> = T extends unknown
  ? Extract<keyof T, PresentationKey>
  : never;
type PublicContract =
  | ActionProps
  | ChangeProps
  | Parameters<typeof ChoiceOption>[0]
  | FieldProps
  | SurfaceProps
  | Parameters<typeof Entry>[0]
  | Parameters<typeof Section>[0]
  | Parameters<typeof Empty>[0]
  | Parameters<typeof Page>[0]
  | Parameters<typeof Directory>[0]
  | Parameters<typeof Progress>[0]
  | Parameters<typeof Confirmation>[0];
type Rejected<T, U> = T extends U ? false : true;

test('topic selection keeps the search and options separate from the completed puzzle summary', () => {
  expect(sectionPlan('topics').direction).toBe('vertical');
  expect(sectionPlan('topics').dataSet).toBeUndefined();
  expect(sectionPlan('resultTopics').wrap).toBe(true);
  expect(sectionPlan('resultTopics').dataSet).toEqual({
    'puzzle-topics': 'true',
  });
});

test('observation metadata cannot request renderer features', () => {
  const checked: [
    Rejected<{ component: 'Button' }, Tracking>,
    Rejected<{ testid: 'save'; variant: 'danger' }, Tracking>,
    Rejected<{ density: 'compact' }, Tracking>,
    { testid: 'save'; reason: 'offline' } extends Tracking ? true : false,
  ] = [true, true, true, true];
  expect(checked.every(Boolean)).toBe(true);
});

test('semantic contracts exclude visual overrides, unnamed fields and conflicting behavior', () => {
  const checks: [
    [Forbidden<PublicContract>] extends [never] ? true : false,
    Rejected<{ label: string }, ActionProps>,
    Rejected<{ label: string; run: () => void; submit: true }, ActionProps>,
    Rejected<
      { meaning: 'email'; value: string; onEdit: () => void },
      FieldProps
    >,
    Rejected<
      {
        meaning: 'text';
        value: string;
        onEdit: () => void;
        label: string;
        accessibleName: NonNullable<FieldProps['accessibleName']>;
      },
      FieldProps
    >,
    Rejected<
      { scope: 'deadline'; state: 'completed'; fraction: number; name: string },
      Parameters<typeof Progress>[0]
    >,
    Rejected<Omit<SurfaceProps, 'onClose'>, SurfaceProps>,
    Rejected<
      Omit<Parameters<typeof Confirmation>[0], 'onCancel'>,
      Parameters<typeof Confirmation>[0]
    >,
  ] = [true, true, true, true, true, true, true, true];
  expect(checks.every(Boolean)).toBe(true);
});

test('only named semantic modules and the test fixture are published', () => {
  const entries = Object.entries(manifest.exports);
  expect(entries.length).toBeGreaterThan(0);
  for (const [specifier, source] of entries) {
    if (specifier === './testing/examples') {
      expect(source).toBe('./tests/example-context.tsx');
      continue;
    }
    if (specifier === './testing') {
      expect(source).toBe('./tests/task-context.tsx');
      continue;
    }
    expect(specifier).toMatch(/^\.\/semantic-[a-z]+$/);
    expect(source.replace(/\.tsx?$/, '')).toBe('./src/' + specifier.slice(2));
  }
});

test('tasks reserve a single place for pending work and preserve navigation constraints', () => {
  for (const changing of [true, false]) {
    for (const mode of ['compact', 'wide'] as const) {
      const plan = directoryPlan(mode, changing);
      expect(plan.localCreation).toBe(mode === 'compact');
      expect(plan.inlineRequests).toBe(mode === 'compact');
      expect(plan.reserveActions).toBe(changing);
    }
  }
  for (const selected of [true, false]) {
    const step = activationPolicy('review-move', selected);
    expect(step.pressed).toBe(selected);
    expect(step.readableWhenDisabled).toBe(true);
    expect(step.tint).toBe(!selected);
  }
  expect(regionPlan('moves').role).toBe('group');
  expect(regionPlan('candidates').role).toBe('region');
  expect(activityMeasure('records')).toBe('list');
});

test('the same progress outcome has one treatment across scopes', () => {
  for (const scope of [
    'deadline',
    'task',
    'item',
    'job',
    'sequence',
  ] as const) {
    for (const state of ['active', 'completed', 'failed'] as const) {
      const scheme = progressPlan(scope, state);
      expect(scheme.labelled).toBe(scope === 'job');
      expect(scheme.tone).toBe(
        state === 'failed'
          ? 'destructive'
          : state === 'completed'
            ? 'success'
            : 'tint'
      );
      expect(scheme.size).toBe(
        scope === 'item' || scope === 'deadline' ? 'sm' : 'md'
      );
    }
  }
});

test('change success feedback defaults to modal acknowledgement and notifies by toast when requested', () => {
  expect(changeSuccessFeedback(undefined)).toBe('modal');
  expect(changeSuccessFeedback('acknowledge')).toBe('modal');
  expect(changeSuccessFeedback('notify')).toBe('toast');
});

test('only retryable failures retain an action after an operation', () => {
  for (const retry of [false, true]) {
    expect(outcomePlan('completed', retry)).toEqual({
      tone: 'success',
      recoverable: false,
    });
    expect(outcomePlan('deferred', retry)).toEqual({
      tone: 'info',
      recoverable: false,
    });
    expect(outcomePlan('failed', retry)).toEqual({
      tone: 'error',
      recoverable: retry,
    });
  }
});

test('only configuration starts expanded with room to work alongside it', () => {
  for (const layout of ['wide', 'compact'] as const) {
    for (const purpose of [
      'diagnostics',
      'archive',
      'reference',
      'alternatives',
      'configuration',
    ] as const) {
      expect(detailPlan(purpose, layout)).toEqual({
        task: purpose === 'alternatives' || purpose === 'configuration',
        initiallyOpen: layout === 'wide' && purpose === 'configuration',
      });
    }
  }
});
test('the task owns the accelerator, repeat behavior and accessible description', () => {
  for (const [task, hint] of [
    ['undo-move', 'Z'],
    ['redo-move', 'Y'],
    ['request-hint', 'H'],
    ['next-puzzle', 'N'],
    ['restart-attempt', 'R'],
    ['play-again', 'R'],
    ['review-progress', 'P'],
    ['return-to-board', 'Esc'],
  ] as const) {
    const binding = operationKeys(task);
    expect(binding?.hint).toBe(hint);
    expect(binding?.announce).toContain(hint);
    expect(binding?.keys.length).toBeGreaterThan(0);
    expect(binding?.repeat === true).toBe(
      task === 'undo-move' || task === 'redo-move'
    );
  }
  expect(operationKeys('undo')).toBeUndefined();
  expect(operationKeys('constructor')).toBeUndefined();
  expect(operationKeys(undefined)).toBeUndefined();
});

test('entry activation excludes ambiguous navigation and missing handlers', () => {
  type Row = Parameters<typeof Entry>[0];
  type Named = { title: string };
  type Visit = Named & { behavior: 'visit'; href: string };
  type Open = Named & { behavior: 'open' };
  const checks: [
    Rejected<Visit & { run: () => void }, Row>,
    Rejected<Named & { behavior: 'visit' }, Row>,
    Rejected<
      Named & { behavior: 'read'; navigate: (href: string) => void },
      Row
    >,
    Rejected<Open & { run: undefined }, Row>,
    Rejected<Open & { run: () => void; whenAvailable: () => void }, Row>,
    Rejected<Named & { behavior: 'disclose'; run: () => void }, Row>,
  ] = [true, true, true, true, true, true];
  expect(checks.every(Boolean)).toBe(true);
});
