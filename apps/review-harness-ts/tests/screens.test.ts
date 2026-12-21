import { deepStrictEqual, match, strictEqual } from 'node:assert';
import { test } from 'node:test';
import {
  type ScreenReport,
  screenReport,
} from '@pkgs/experience-harness-ts/contracts';
import {
  filterScreens,
  indexScreens,
  matrix,
  type Screen,
} from '../src/screens';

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
  deepStrictEqual(screenReport.parse(sample), sample);
  deepStrictEqual(
    screenReport.safeParse({ ...sample, generatedAt: 'yesterday' }).success,
    false
  );
  for (const delta of [
    { image: '../secret.png' },
    { previousImage: image + '0' },
    { status: 'unknown' },
    { metrics: { renderMs: '20' } },
  ]) {
    deepStrictEqual(
      screenReport.safeParse({ ...sample, rows: [{ ...base, ...delta }] })
        .success,
      false
    );
  }
});
test('matrix includes new global dimensions and counts each variant once per finding category', () => {
  const { rows, choices } = indexScreens(sample, new Set());
  deepStrictEqual(choices.get('Global · motion'), new Set(['reduced']));
  deepStrictEqual(
    matrix(rows, 'Category').map(([k, v]) => [k, { fail: v.fail }]),
    [
      ['accessibility', { fail: 1 }],
      ['layout', { fail: 1 }],
    ]
  );
  deepStrictEqual(
    filterScreens(
      rows,
      {
        'Global · motion': 'reduced',
        Game: 'connect-four',
        Evidence: 'Changed',
      },
      'clipped'
    ).map((r) => r.screen),
    [failed]
  );
  deepStrictEqual(
    filterScreens(rows, { Category: 'layout', Rule: 'focus' }, ''),
    []
  );
  deepStrictEqual(
    filterScreens(rows, { Orientation: 'Portrait' }, 'renderMs').map(
      (r) => r.screen
    ),
    [base]
  );
});
test('missing evidence never counts as passing or masks a failure', () => {
  const { rows } = indexScreens(sample, new Set([image]));
  const counts = matrix(rows, 'Screen')[0]?.[1];
  strictEqual(counts?.pass, 0);
  strictEqual(counts?.fail, 1);
  strictEqual(counts?.unverified, 1);
  match(rows[0]?.screen.reason ?? '', /without an available screenshot/);
  deepStrictEqual(rows[1]?.screen.previousImage, failed.previousImage);
  deepStrictEqual(base.status, 'pass');
});
