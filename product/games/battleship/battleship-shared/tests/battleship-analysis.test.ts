import { expect, test } from 'bun:test';
import { battleshipSearch } from '../src/battleship-analysis.actor';
import { battleshipRules } from '../src/battleship-rules';

const { actor } = battleshipSearch;
const context = { signal: new AbortController().signal, emit: () => undefined };

test('the hint targets a legal cell at peak shot density', async () => {
  const run = actor.create();
  const position = battleshipRules.initial();
  const density = await run(
    { kind: 'evaluate', mode: 'standard', position },
    context
  );
  const hint = await run({ kind: 'evaluate', mode: 'hint', position }, context);
  expect(actor.output(density)).toBe(true);
  expect(actor.output(hint)).toBe(true);
  if (
    density.kind !== 'evaluation' ||
    density.value.kind !== 'density' ||
    hint.kind !== 'evaluation' ||
    hint.value.kind !== 'shots'
  )
    throw new Error('Expected density and shot suggestions');
  const [cell] = hint.value.cells;
  if (!cell) throw new Error('Expected a shot');
  expect(battleshipRules.legal(position)).toContain(cell);
  const scores = new Map(density.value.scores);
  expect(hint.value.scores).toEqual(density.value.scores);
  expect(scores.get(cell)).toBe(Math.max(...scores.values()));
});

test('invalid boards give no shots and malformed actor results are rejected', async () => {
  expect(
    await actor.create()(
      { kind: 'evaluate', mode: 'hint', position: 'invalid' },
      context
    )
  ).toEqual({
    kind: 'evaluation',
    value: { kind: 'shots', cells: [], scores: [] },
  });
  for (const value of [
    null,
    { kind: 'shots', cells: [1], scores: [] },
    { kind: 'shots', cells: ['a1'] },
    { kind: 'shots', cells: ['a1'], scores: [['a1', NaN]] },
    { kind: 'density', scores: [['a1', NaN]] },
  ])
    expect(actor.output({ kind: 'evaluation', value })).toBe(false);
});
