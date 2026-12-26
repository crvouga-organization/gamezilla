import { describe, expect, test } from 'bun:test';
import type {
  CompanionSuggestion,
  GameCompanion,
  HintRequest,
} from '@platform/turn-game-shared/game-companion';
import type { GameOptionGroup } from '@platform/turn-game-shared/game-frame';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import type { GameClientPresentation } from '@product/game-menu-client/game-client';
import { GAME_CLIENT_DEFINITIONS } from '@product/game-plugins-client/game-plugins.client';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { showBoard } from './hint-board';
import { hintProblems } from './hint-check';
import {
  dealtHand,
  type HintedTurn,
  hintedTurns,
  type VariantChoice,
} from './hint-turns';
import { present } from './present-value';

const MOST_SLICES = 20_000;
const SIDE = 'white';

type HintingGame = {
  readonly id: string;
  readonly rules: GameRules;
  readonly presentation: GameClientPresentation;
  readonly companion: () => Promise<GameCompanion>;
};

const HINTING_GAMES: readonly HintingGame[] = GAME_CLIENT_DEFINITIONS.flatMap(
  ({ id, presentation }) => {
    const companion = presentation?.companion;
    if (presentation === undefined || companion === undefined) return [];
    const { turnGame } = present(
      GAME_DEFINITIONS.find((game) => game.id === id),
      `${id} definition`
    );
    const { rules } = present(turnGame, `${id} rules`);
    return [{ id, rules, presentation, companion }];
  }
);

function variantChoice(option: GameOptionGroup<unknown>): VariantChoice {
  return {
    encoded:
      option.kind === 'choice'
        ? option.options.map(({ value }) => option.encode(value))
        : [option.min, option.max].map((value) => option.encode(value)),
  };
}

async function hintFor(
  companion: GameCompanion,
  request: HintRequest
): Promise<CompanionSuggestion | null> {
  const search = companion.searchHint?.(request);
  if (search === undefined) return companion.suggest(request.position);
  for (let slice = 0; slice < MOST_SLICES; slice++) {
    if (search.think()) return search.found();
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  throw new Error('the hint never finished searching');
}

async function problemsOn(
  game: HintingGame,
  companion: GameCompanion,
  turn: HintedTurn
): Promise<readonly string[]> {
  const { position } = turn;
  const hand = turn.hand ?? dealtHand(game.rules, position, SIDE);
  const hint = await hintFor(companion, { position, privateHand: hand });
  const board = await showBoard(game.presentation, {
    position,
    side: SIDE,
    hand,
  });
  try {
    return hintProblems(hint, {
      copies: (cell) => board.cells.filter((shown) => shown === cell).length,
      choices: turn.forced ? 1 : 2,
    }).map((problem) => `${turn.what}: ${problem}`);
  } finally {
    board.close();
  }
}

describe('a hint in every game that offers one', () => {
  test('covers every kind of game with a companion', () => {
    expect(HINTING_GAMES.map((game) => game.id)).toEqual(
      expect.arrayContaining(['chess', 'connect-four', 'battleship'])
    );
  });

  // regression: hint-left-no-mark-on-the-board
  test.each(HINTING_GAMES.map((game) => [game.id, game] as const))(
    '%s marks the board at every step and gives the move away only at the last',
    async (_id, game) => {
      await game.rules.prepare?.();
      const companion = await game.companion();
      const problems: string[] = [];
      const choices = game.presentation.frame.options.map(variantChoice);
      for (const turn of hintedTurns(game.rules, choices))
        problems.push(...(await problemsOn(game, companion, turn)));
      expect(problems).toEqual([]);
    },
    180_000
  );
});

describe('the hint check itself', () => {
  const GOOD: CompanionSuggestion = {
    action: 'e2e4',
    label: 'e4',
    steps: [
      { message: 'Look here.', cells: ['e2', 'd2', 'e3', 'd3'] },
      { message: 'This pawn.', cells: ['e2'] },
      { message: 'Try e4.', cells: ['e2', 'e4'] },
    ],
  };
  const board = { copies: () => 1, choices: 2 };
  const without = (step: number, cells: readonly string[]) => ({
    ...GOOD,
    steps: GOOD.steps.map((kept, index) =>
      index === step ? { ...kept, cells } : kept
    ),
  });

  test('accepts a hint that narrows to the move', () => {
    expect(hintProblems(GOOD, board)).toEqual([]);
  });

  test.each([
    ['no answer', null, 'the hint has no answer'],
    ['a step without a mark', without(1, []), 'step 2 marks nothing'],
    [
      'a first step that is the move',
      { ...GOOD, steps: GOOD.steps.slice(2) },
      'the first step already gives the move away',
    ],
    [
      'a first step on one square',
      without(0, ['e2']),
      'the first step already gives the move away',
    ],
    [
      'a second step somewhere else',
      without(1, ['h7']),
      'the second step looks somewhere else',
    ],
  ])('refuses %s', (_name, hint, problem) => {
    expect(hintProblems(hint, board)).toContain(problem);
  });

  test('refuses a mark the board does not show, or shows twice', () => {
    expect(hintProblems(GOOD, { ...board, copies: () => 0 })[0]).toContain(
      'which the board shows 0 times'
    );
    expect(hintProblems(GOOD, { ...board, copies: () => 2 })[0]).toContain(
      'which the board shows 2 times'
    );
  });
});
