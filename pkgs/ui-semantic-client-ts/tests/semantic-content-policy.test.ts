import { describe, expect, test } from 'bun:test';
import { commandPlan, namedCommand } from '../src/action-policy';
import { changeMeaning, headingPolicy } from '../src/content-policy';
import {
  adaptiveSection,
  contextualPlan,
  type EntryBehavior,
  entryPolicy,
  pagePlan,
  relatedPlan,
} from '../src/structure-policy';

describe('contextual presentation', () => {
  for (const mode of ['compact', 'wide'] as const) {
    test('destinations and history commands in ' + mode, () => {
      expect(namedCommand('destination', mode)).toBe(mode === 'wide');
      expect(namedCommand('history', mode)).toBe(false);
      expect(commandPlan('history', 'current').background).toBeUndefined();
      expect(commandPlan('history', 'reviewing').background).toBe(
        'surfaceMuted'
      );
      expect(commandPlan('undo-round', 'reviewing')).toEqual(
        commandPlan('undo-round', 'current')
      );
    });

    test('space follows the content on ' + mode, () => {
      const before = adaptiveSection('notification', mode);
      expect(before.align).toBe(mode === 'wide' ? 'center' : 'start');
      expect(adaptiveSection('puzzleSession', mode).maxWidth).toBe(
        mode === 'wide' ? 'prose' : undefined
      );
      expect(adaptiveSection('notification', mode)).toEqual(before);
      expect(relatedPlan('catalog').columns).toEqual({ base: 1, md: 2 });
    });
  }

  test('inactive views are retained, unavailable lessons are inert, and only the current move is marked', () => {
    for (const flag of [true, false]) {
      expect(contextualPlan({ purpose: 'view', active: flag }).hidden).toBe(
        !flag
      );
      expect(
        contextualPlan({ purpose: 'lesson', unavailable: flag }).inert
      ).toBe(flag);
      expect(contextualPlan({ purpose: 'move', current: flag }).selected).toBe(
        flag
      );
      expect(contextualPlan({ purpose: 'delta', rated: flag }).shrink).toBe(
        !flag
      );
    }
  });
});

const behaviors: readonly EntryBehavior[] = [
  'read',
  'perform',
  'choose',
  'visit',
  'open',
  'disclose',
];
for (const behavior of behaviors) {
  test('consistent activation and consequence for ' + behavior, () => {
    const navigation = ['open', 'visit', 'disclose'].includes(behavior);
    for (const subject of [
      'progress',
      'current',
      'availability',
      'risk',
      'general',
      'failure',
      'account',
      'creation',
      'help',
    ] as const) {
      const usual = entryPolicy(behavior, subject, undefined);
      const destructive = entryPolicy(behavior, subject, 'destructive');
      expect(destructive.iconTone).toBe('danger');
      expect(destructive.tone).toBe('destructive');
      expect(usual.tone).toBe('default');
      expect(usual.hideChevron).toBe(!navigation);
      expect(destructive.hideChevron).toBe(usual.hideChevron);
    }
  });
}

test('identity length cannot change the document outline', () => {
  for (const length of [0, 1, 15, 16, 17, 1024, Number.MAX_SAFE_INTEGER]) {
    const plan = headingPolicy('identity', length);
    expect(plan.level).toBe(2);
    expect(plan.size).toBe(length > 16 ? 'heading' : 'title');
    expect(headingPolicy('page', length).level).toBe(1);
    expect(headingPolicy('subgroup', length).level).toBe(3);
  }
});

test('unrated results never imply a change and a lost game cannot celebrate a gain', () => {
  for (const delta of [-100000, -1, 0, 1, 100000]) {
    expect(changeMeaning({ delta, counted: false })).toBe('inactive');
    expect(changeMeaning({ delta, failed: true })).toBe(
      delta < 0 ? 'failure' : 'inactive'
    );
    expect(changeMeaning({ delta })).toBe(
      delta < 0 ? 'failure' : delta > 0 ? 'success' : 'inactive'
    );
  }
});

import { type Option, optionPolicy, profilePolicy } from '../src/action-policy';
import { peoplePolicy, portraitPolicy } from '../src/content-policy';

test('profile options have one owner and sharing stays available when a request needs a decision', () => {
  for (const wide of [false, true]) {
    for (const requestPending of [false, true]) {
      const result = profilePolicy({ wide, requestPending });
      expect(result.context).toBe(wide ? 'identity' : 'navigation');
      expect(result.share).toBe(wide || !requestPending);
    }
  }
});

test('options are grouped by intent, independently of label length and order', () => {
  const record: Option = {
    task: 'rename',
    label: 'x'.repeat(400),
    run: () => undefined,
  };
  const stop: Option = { task: 'stop', label: 'Stop', run: record.run };
  for (const action of [record, stop]) {
    for (const next of [record, stop, undefined]) {
      const row = optionPolicy(action, next);
      expect(row.tone).toBe(action === stop ? 'destructive' : 'default');
      expect(row.endsGroup).toBe(next !== undefined && action !== next);
      expect(row.onClick).toBe(action.run);
      expect(row.label).toBe(action.label);
    }
  }
});

test('a group has a bounded number of identities and matching portrait dimensions', () => {
  for (const audience of [
    'active-friends',
    'space-discovery',
    'space-members',
    'space-summary',
    'friends',
    'space-invitation',
  ] as const) {
    const plan = peoplePolicy(audience);
    expect(plan.limit).toBeGreaterThan(0);
    expect(plan.limit).toBeLessThanOrEqual(6);
    expect(portraitPolicy(plan.purpose)).toBeDefined();
  }
});

test('title ownership follows the available task', () => {
  expect(pagePlan('invitation').title).toBe('header');
  expect(pagePlan('unavailable').title).toBe('content');
  expect(pagePlan('missing')).toMatchObject({
    title: 'content',
    independent: true,
  });
  expect(pagePlan('workbench')).toMatchObject({
    title: 'header',
    independent: true,
  });
  expect(pagePlan('settings').groups).toBe(true);
  for (const task of [
    'document',
    'directory',
    'editor',
    'profile',
    'history',
  ] as const) {
    expect(pagePlan(task).groups).toBe(false);
    expect(pagePlan(task).title).toBe('header');
  }
});

test('report actions stay distinct from a plain block in keyed menus', () => {
  const block = {
    task: 'block',
    label: 'Block',
    run: () => undefined,
  } as const;
  const rows = [
    optionPolicy(block, undefined),
    ...['content', 'harassment', 'spam'].map((reportReason) =>
      optionPolicy({ ...block, reportReason }, undefined)
    ),
  ];
  expect(rows[0]?.id).toBe('block');
  expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
  const [plain, ...reports] = rows;
  for (const report of reports) expect(report.icon).not.toBe(plain?.icon);
});
