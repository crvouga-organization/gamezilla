import { afterEach, expect, test } from 'bun:test';
import { cleanup, screen } from '@solidjs/testing-library';
import { JOB, loader, MISSING } from './catalogue-load-fixture';

afterEach(cleanup);

const before = (a: string, b: string): boolean =>
  (screen.getByTestId(a).compareDocumentPosition(screen.getByTestId(b)) &
    Node.DOCUMENT_POSITION_FOLLOWING) !==
  0;

test('a finished load sums up what it added and what it left out, before its command', () => {
  loader({
    job: {
      ...JOB,
      status: 'finished',
      progress: 1,
      added: 1_198_400,
      updated: 48_210,
      broken: 12,
      duplicates: 3_378,
      finishedAt: '2023-11-14T22:20:00.000Z',
    },
  });
  expect(screen.getByTestId('puzzle-load-summary').textContent).toBe(
    '1,198,400 added and 48,210 updated. 12 broken and 3,378 duplicate puzzles were left out.'
  );
  expect(before('puzzle-load-summary', 'puzzle-load-start')).toBe(true);
});

test('a load still running has no outcome to sum up', () => {
  loader({ stage: 'loading', job: JOB });
  expect(screen.queryByTestId('puzzle-load-summary')).toBeNull();
});

test('with no file saved, the reason comes first, then choosing one, then the start it unblocks', () => {
  loader({ source: MISSING });
  expect(before('puzzle-load-blocked', 'puzzle-load-choose')).toBe(true);
  expect(before('puzzle-load-choose', 'puzzle-load-start')).toBe(true);
});

test('after a failed check, checking again comes before the start it unblocks', () => {
  loader({
    source: { ...MISSING, status: 'check-failed', checkError: 'unreachable' },
  });
  expect(before('puzzle-load-recheck', 'puzzle-load-start')).toBe(true);
});
