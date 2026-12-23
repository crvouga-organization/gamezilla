import { expect, test } from 'bun:test';
import type { ExplorationCorpusEntry } from '@platform/exploratory-testing-shared/exploration-corpus';
import {
  compactExplorationCorpus,
  growExplorationCorpus,
} from '@platform/exploratory-testing-shared/exploration-corpus';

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

test('a scenario with a long recording has to show more than a small one', () => {
  const recorded = entry('recorded', 'one', 3, ['a', 'b', 'c']);
  const { entries } = compactExplorationCorpus(
    [
      {
        ...recorded,
        scenario: { ...recorded.scenario, input: 'x'.repeat(100_000) },
      },
      entry('small', 'one', 3, ['a', 'b']),
    ],
    1
  );
  expect(entries.map(({ id }) => id)).toEqual(['small']);
});

test('a corpus stays small while it grows and keeps what it has shown', () => {
  const corpus = [entry('elsewhere', 'two', 1, ['a'])];
  const shown = new Set<string>();
  for (let round = 0; round < 200; round += 1) {
    const features = [`f${String(round % 20)}`, `g${String(round % 7)}`];
    for (const feature of features) shown.add(feature);
    growExplorationCorpus(corpus, 'one', [
      entry(`n${String(round)}`, 'one', 1 + (round % 5), features),
    ]);
  }
  const own = corpus.filter(({ scenario }) => scenario.target === 'one');
  expect(own.length).toBeLessThanOrEqual(60);
  expect(new Set(own.flatMap(({ features }) => features))).toEqual(shown);
  expect(corpus.some(({ id }) => id === 'elsewhere')).toBe(true);
});
