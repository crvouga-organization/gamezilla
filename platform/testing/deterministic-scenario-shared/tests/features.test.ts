import { expect, test } from 'bun:test';
import {
  abstractState,
  changedKeys,
  countBucket,
  faultFeatures,
  stepFeatures,
} from '@platform/deterministic-scenario-shared/features';

test('counts fall into a few buckets, so coverage stays finite', () => {
  expect(
    [-1, 0, 1, 2, 3, 6, 26, 101, Number.POSITIVE_INFINITY].map(countBucket)
  ).toEqual([
    'negative',
    '≤0',
    '≤1',
    '≤2',
    '≤5',
    '≤10',
    '≤100',
    'many',
    'unbounded',
  ]);
});

test('an abstract state keeps shapes and drops free text', () => {
  const state = abstractState({
    phase: 'playing',
    note: 'hello, this is what somebody typed in the chat',
    players: [1, 2, 3],
  });
  expect(Object.fromEntries(state)).toEqual({
    phase: 'playing',
    note: 'text ≤100',
    players: 'list ≤5 {≤1|≤2|≤5}',
  });
});

test('only a change of abstract state counts as a new edge', () => {
  const before = abstractState({ phase: 'lobby', moves: 3 });
  const after = abstractState({ phase: 'playing', moves: 4 });
  expect(changedKeys(before, after)).toEqual(['phase']);
  expect(
    stepFeatures({ action: 'start', previous: 'join', before, after })
  ).toEqual([
    'act:start',
    'pair:join>start',
    'state:phase=playing',
    'edge:start:phase:lobby→playing',
  ]);
});

const span = { from: 0, to: 0 };
const entry = (step: number, action: string) => ({
  step,
  action,
  args: [],
  fromMs: 0,
  toMs: 0,
  changed: [],
  messages: span,
  choices: span,
});
const fault = {
  fault: 'process-restart',
  boundary: 'server',
  level: 'harsh',
  contract: 'A server can restart.',
} as const;

test('a fault is a feature with where it was injected and what followed', () => {
  expect(
    faultFeatures(
      [entry(0, 'join'), entry(1, 'crash'), entry(2, 'move')],
      new Map([['crash', { name: 'crash', fault, overlaps: false }]])
    )
  ).toEqual([
    'fault:process-restart',
    'inject:process-restart@join',
    'recover:process-restart>move',
  ]);
});

test('the ordinary step that passes the place of a fault is remembered', () => {
  const specs = new Map([
    ['save', { name: 'save', fault: null, overlaps: false }],
    ['look', { name: 'look', fault: null, overlaps: false }],
    ['refuse', { name: 'refuse', fault, overlaps: false }],
  ]);
  const met = faultFeatures(
    [
      { ...entry(0, 'look'), sites: { refuse: [] } },
      { ...entry(1, 'refuse'), sites: { refuse: [{ args: [] }] } },
      { ...entry(2, 'save'), sites: { refuse: [{ args: [], fired: true }] } },
    ],
    specs
  ).filter((feature) => feature.startsWith('meets:'));
  expect(met).toEqual(['meets:save>refuse']);
});
