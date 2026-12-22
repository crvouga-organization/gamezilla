import { expect, test } from 'bun:test';
import { KNOWLEDGE } from '../scripts/workspace';
import { loadKnowledge } from '../src/knowledge-store';
import {
  scopeProblems,
  scoreboardLines,
  standingLines,
  workOrderLines,
} from '../src/work-order';

const knowledge = loadKnowledge(KNOWLEDGE);
const NOTHING_CHANGED: ReadonlySet<string> = new Set();

test('an unknown id fails and names the closest known ones', () => {
  expect(scopeProblems(knowledge, { feature: 'hints' })).toEqual([
    expect.stringContaining('puzzle-hints'),
  ]);
  expect(scopeProblems(knowledge, { competitor: 'chess.com' })).toEqual([
    expect.stringContaining('chess-com'),
  ]);
  expect(scopeProblems(knowledge, { feature: 'zzzz' })).toHaveLength(1);
  expect(
    scopeProblems(knowledge, { competitor: 'chess-com', game: 'chess' })
  ).toEqual([]);
});

test('the scoreboard names every rival once', () => {
  const lines = scoreboardLines(knowledge);
  for (const { id } of knowledge.competitors)
    expect(lines.filter((line) => line.startsWith(`${id}: `))).toHaveLength(1);
});

test('every rival has a standing and a work order for each feature behind', () => {
  for (const { id } of knowledge.competitors) {
    const lines = standingLines(knowledge, { competitor: id }, 1000);
    expect(lines[0]).toStartWith(`Ours against ${id}: behind `);
    const next = lines.find((line) => line.startsWith('Next: '));
    const feature = next?.match(/--feature (\S+)/)?.[1];
    if (feature === undefined) continue;
    const order = workOrderLines(
      knowledge,
      { competitor: id, feature },
      NOTHING_CHANGED
    ).join('\n');
    expect(order).toContain('Ours: ');
    expect(order).toContain(`${id}.${feature}`);
    expect(order).toContain('Goal: ');
    expect(order).toContain('Done when: ');
  }
});

test('every gap shows what was decided about it', () => {
  const [, , , ...lines] = standingLines(knowledge, {}, 1000);
  const gaps = lines.slice(0, lines.indexOf(''));
  expect(gaps.length).toBeGreaterThan(0);
  expect(gaps.filter((line) => !line.includes(', decided '))).toEqual([]);
  const feature = gaps[0]?.match(/^\S+ \S+ ([a-z-]+)/)?.[1];
  const order = workOrderLines(knowledge, { feature }, NOTHING_CHANGED);
  expect(order.some((line) => line.startsWith('Decided '))).toBe(true);
});

test('a work order warns when our code changed after the audit', () => {
  const capability = knowledge.ours.capabilities.find((entry) =>
    entry.proof.some((proof) => proof.kind === 'source')
  );
  const path = capability?.proof.find((entry) => entry.kind === 'source')?.path;
  const scope = { feature: capability?.feature };
  const text = (changed: readonly string[]): string =>
    workOrderLines(knowledge, scope, new Set(changed)).join('\n');
  expect(text([path ?? ''])).toContain('Check first: ');
  expect(text([])).not.toContain('Check first: ');
});
