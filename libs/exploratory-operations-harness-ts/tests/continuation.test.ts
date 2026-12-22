import { expect, test } from 'bun:test';
import { NO_VOLUME } from '@libs/exploratory-testing-harness-ts/generation';
import type { ContinuationFacts } from '../src/continuation';
import { continuation } from '../src/continuation';

const FULL: ContinuationFacts = {
  branch: 'main',
  generation: {
    generation: 4,
    campaign: 'c1',
    profile: 'standard',
    sha: 'c'.repeat(40),
    startedAt: '2026-12-22T10:00:00.000Z',
    endedAt: '2026-12-22T10:27:00.000Z',
    url: 'https://github.com/example/repo/actions/runs/77',
    lanes: { finished: 16 },
    runners: 4,
    lostRunners: 0,
    yielded: 0,
    volume: { ...NO_VOLUME, scenarios: 9_000 },
    coverage: {},
    comparisons: {},
    problems: [],
  },
  waitingHere: 0,
  waitingElsewhere: 0,
};

test('a full generation on main is followed by the next one', () => {
  expect(continuation(FULL).go).toBe(true);
});

test.each([
  ['another branch', { branch: 'someone/branch' }],
  ['a run that left nothing behind', { generation: null }],
  ['a run that is already waiting', { waitingHere: 1 }],
  ['other work that waits for runners', { waitingElsewhere: 3 }],
  [
    'a run that ended at once',
    {
      generation: FULL.generation && {
        ...FULL.generation,
        endedAt: '2026-12-22T10:01:00.000Z',
      },
    },
  ],
  [
    'a run that explored nothing',
    {
      generation: FULL.generation && { ...FULL.generation, volume: NO_VOLUME },
    },
  ],
] satisfies readonly (readonly [string, Partial<ContinuationFacts>])[])(
  'the chain stops at %s',
  (_, change) => {
    expect(continuation({ ...FULL, ...change }).go).toBe(false);
  }
);
