import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import {
  type ScreenReport,
  screenReport,
} from '@platform/experience-harness/contracts';
import {
  filterScreens,
  indexScreens,
  matrix,
  type Screen,
} from '../src/screens';

function expectCondition(ok: boolean, label: string): void {
  if (!ok) throw new Error(`Assertion failed: ${label}`);
}

function expectDeepEqual(
  actual: unknown,
  expected: unknown,
  label: string
): void {
  expectCondition(isDeepStrictEqual(actual, expected), label);
}

const image = 'a'.repeat(64);
const base: Screen = {
  key: 'connect-four--playing/mobile',
  storyId: 'connect-four--playing',
  title: 'Screens/Space/Boards/Connect Four',
  storyName: 'Playing',
  width: 390,
  height: 844,
  globals: { theme: 'dark', input: 'touch' },
  status: 'pass',
  reason: '',
  findings: [],
  metrics: { renderMs: 20 },
  image,
};
const failed: Screen = {
  ...base,
  key: 'connect-four--playing/desktop',
  globals: { theme: 'light', input: 'mouse', motion: 'reduced' },
  width: 1280,
  height: 900,
  status: 'fail',
  previousImage: 'b'.repeat(64),
  findings: [
    {
      category: 'layout',
      rule: 'overflow',
      target: 'board',
      detail: 'Clipped',
    },
    {
      category: 'accessibility',
      rule: 'name',
      target: 'button',
      detail: 'Unnamed',
    },
    {
      category: 'accessibility',
      rule: 'focus',
      target: 'button',
      detail: 'No ring',
    },
  ],
};
const sample: ScreenReport = {
  schema: 1,
  revision: 'test',
  generatedAt: '2026-12-01T10:02:03.000Z',
  policy: 'all',
  games: ['connect-four'],
  routes: ['/'],
  exclusions: [],
  history: [],
  rows: [base, failed],
};
test('screen report rejects invalid dates, verdicts and non-digest image references', () => {
  expectDeepEqual(screenReport.parse(sample), sample, 'valid screen report');
  expectCondition(
    screenReport.safeParse({ ...sample, generatedAt: 'yesterday' }).success ===
      false,
    'invalid date must be rejected'
  );
  for (const delta of [
    { image: '../secret.png' },
    { previousImage: image + '0' },
    { status: 'unknown' },
    { metrics: { renderMs: '20' } },
  ]) {
    expectCondition(
      screenReport.safeParse({ ...sample, rows: [{ ...base, ...delta }] })
        .success === false,
      'invalid row delta must be rejected'
    );
  }
});
test('matrix includes new global dimensions and counts each variant once per finding category', () => {
  const { rows, choices } = indexScreens(sample, new Set());
  expectDeepEqual(
    [...(choices.get('Global · motion') ?? [])],
    ['reduced'],
    'global motion choice'
  );
  expectDeepEqual(
    matrix(rows, 'Category').map(([k, v]) => [k, { fail: v.fail }]),
    [
      ['accessibility', { fail: 1 }],
      ['layout', { fail: 1 }],
    ],
    'category fail matrix'
  );
  expectDeepEqual(
    filterScreens(
      rows,
      {
        'Global · motion': 'reduced',
        Game: 'connect-four',
        Evidence: 'Changed',
      },
      'clipped'
    ).map((r) => r.screen),
    [failed],
    'filtered failed screen'
  );
  expectDeepEqual(
    filterScreens(rows, { Category: 'layout', Rule: 'focus' }, ''),
    [],
    'non-matching category and rule filter'
  );
  expectDeepEqual(
    filterScreens(rows, { Orientation: 'Portrait' }, 'renderMs').map(
      (r) => r.screen
    ),
    [base],
    'portrait screen filter'
  );
});
test('missing evidence never counts as passing or masks a failure', () => {
  const { rows } = indexScreens(sample, new Set([image]));
  const counts = matrix(rows, 'Screen')[0]?.[1];
  expectCondition(
    counts?.pass === 0,
    'missing evidence must not count as pass'
  );
  expectCondition(counts?.fail === 1, 'failure count must remain 1');
  expectCondition(counts?.unverified === 1, 'unverified count must be 1');
  expectCondition(
    /without an available screenshot/.test(rows[0]?.screen.reason ?? ''),
    'missing screenshot reason must be explained'
  );
  expectCondition(
    rows[1]?.screen.previousImage === failed.previousImage,
    'previousImage must be preserved'
  );
  expectCondition(base.status === 'pass', 'base fixture must not be mutated');
});
