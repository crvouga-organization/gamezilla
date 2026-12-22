import { expect, test } from 'bun:test';
import type { ExplorationCorpusEntry } from '@pkgs/exploratory-testing-shared-ts/exploration-corpus';
import { compactExplorationCorpus } from '@pkgs/exploratory-testing-shared-ts/exploration-corpus';

function entry(
  id: string,
  target: string,
  steps: number,
  features: readonly string[]
): ExplorationCorpusEntry {
  return {
    id,
    features,
    scenario: {
      target,
      fidelity: 'in-process',
      seed: 1,
      input: null,
      network: null,
      decisions: null,
      steps: Array.from({ length: steps }, () => ({ action: 'a', args: [] })),
    },
  };
}

test('compaction keeps every feature with the fewest, shortest scenarios', () => {
  const { entries } = compactExplorationCorpus(
    [
      entry('long', 'one', 9, ['a', 'b']),
      entry('short', 'one', 2, ['a', 'b']),
      entry('only-c', 'one', 5, ['c']),
      entry('nothing-new', 'one', 1, ['a']),
      entry('elsewhere', 'two', 1, ['a']),
    ],
    10
  );
  expect(entries.map(({ id }) => id)).toEqual(['elsewhere', 'only-c', 'short']);
});

test('a much shorter scenario wins over one that adds little more', () => {
  const { entries } = compactExplorationCorpus(
    [
      entry('marathon', 'one', 200, ['a', 'b', 'c', 'd']),
      entry('brief', 'one', 3, ['a', 'b', 'c']),
    ],
    1
  );
  expect(entries.map(({ id }) => id)).toEqual(['brief']);
});

test('one target cannot fill the corpus', () => {
  const many = Array.from({ length: 50 }, (_unused, at) =>
    entry(`n${String(at)}`, 'one', 1, [`f${String(at)}`])
  );
  expect(compactExplorationCorpus(many, 12).entries).toHaveLength(12);
});
