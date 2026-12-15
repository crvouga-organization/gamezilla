import { expect, test } from 'bun:test';
import { nameBreakRuns } from '@pkgs/ui-root-client-ts/name-text';

const texts = (name: string) => nameBreakRuns(name).map((run) => run.text);

test('a name breaks after each run of _, . or -', () => {
  expect(texts('wide_open.board--game')).toEqual([
    'wide_',
    'open.',
    'board--',
    'game',
  ]);
  expect(texts('-lead')).toEqual(['-', 'lead']);
  expect(texts('tail-')).toEqual(['tail-']);
  expect(texts('plain')).toEqual(['plain']);
  expect(texts('')).toEqual(['']);
});

test('only the last run has no break after it', () => {
  expect(nameBreakRuns('a-b').map((run) => run.breakAfter)).toEqual([
    true,
    false,
  ]);
});

test('a long name of other punctuation is split in linear time', () => {
  const name = `${','.repeat(200_000)}x`;
  expect(texts(name)).toEqual([name]);
});
