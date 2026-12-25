import { expect, test } from 'bun:test';
import type {
  BundledPuzzle,
  PuzzleContent,
} from '@platform/turn-game-shared/puzzle-content';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { GAME_PUZZLE_PACKS } from '@product/game-plugins-shared/game-puzzle-packs';
import type { PuzzleContentFrame } from '@product/game-puzzle-client/puzzle-content-client';
import { present } from './present-value';

function solutionStates(
  content: PuzzleContent,
  puzzle: BundledPuzzle
): readonly string[] {
  const start = content.rules.initial(puzzle.definition);
  if (!start.accepted) return [];
  const states = [start.state];
  for (const action of puzzle.witness) {
    const change = content.rules.apply(
      puzzle.definition,
      present(states.at(-1), 'states.at(-1)'),
      action
    );
    if (!change.accepted) break;
    states.push(change.state);
  }
  return states;
}

function missingLabels(
  frame: PuzzleContentFrame,
  figures: readonly string[]
): string[] {
  const required = new Set(figures);
  const labelled = new Set<string>();
  for (const [key, total] of Object.entries(frame.statTotals ?? {})) {
    required.add(key);
    required.add(total);
  }
  for (const key of figures) {
    if (!frame.stats[key]?.().trim()) continue;
    labelled.add(key);
    const total = frame.statTotals?.[key];
    if (total && figures.includes(total)) labelled.add(total);
  }
  return [...required].filter((key) => !labelled.has(key));
}

test('a total needs both parts of a labelled fraction', () => {
  const frame = {
    stats: { done: () => 'Completed' },
    statTotals: { done: 'count' },
    turnStatus: () => null,
  };
  expect(missingLabels(frame, ['done', 'count'])).toEqual([]);
  expect(missingLabels(frame, ['done'])).toEqual(['count']);
  expect(missingLabels(frame, ['count'])).toContain('done');
  expect(missingLabels({ ...frame, stats: {} }, ['done', 'count'])).toEqual([
    'done',
    'count',
  ]);
  expect(missingLabels(frame, ['done', 'count', 'extra'])).toEqual(['extra']);
});

function unlabelled(
  content: PuzzleContent,
  frame: PuzzleContentFrame,
  puzzle: BundledPuzzle
): readonly string[] {
  return solutionStates(content, puzzle).flatMap((state) => {
    const figures = Object.keys(
      content.statistics?.(puzzle.definition, state) ?? {}
    );
    const status = frame.turnStatus(puzzle.definition, state);
    return [
      ...missingLabels(frame, figures),
      ...(status !== null && status.trim() === '' ? ['status'] : []),
    ].map((what) => `${puzzle.id}: ${what}`);
  });
}

const PLAY_EVERY_SEEDED_SOLUTION_MS = 60_000;

test(
  'the solo frame names every figure and status of every seeded puzzle',
  async () => {
    const { GAME_CLIENT_DEFINITIONS } = await import(
      '@product/game-plugins-client/game-plugins.client'
    );
    const checked: string[] = [];
    for (const definition of GAME_DEFINITIONS) {
      const content = definition.puzzleContent;
      const frame = GAME_CLIENT_DEFINITIONS.find(
        (client) => client.id === definition.id
      )?.puzzleContent?.frame;
      if (content === undefined || frame === undefined) continue;
      await definition.turnGame?.rules.prepare?.();
      const puzzles = [
        ...(GAME_PUZZLE_PACKS.find((seeded) => seeded.gameId === definition.id)
          ?.packs ?? []),
        ...(content.starter === undefined ? [] : [content.starter]),
      ].flatMap((pack) => pack.puzzles);
      expect({
        game: definition.id,
        unlabelled: puzzles.flatMap((puzzle) =>
          unlabelled(content, frame, puzzle)
        ),
      }).toEqual({ game: definition.id, unlabelled: [] });
      if (puzzles.length > 0) checked.push(definition.id);
    }
    expect(checked.length).toBeGreaterThan(0);
  },
  PLAY_EVERY_SEEDED_SOLUTION_MS
);
