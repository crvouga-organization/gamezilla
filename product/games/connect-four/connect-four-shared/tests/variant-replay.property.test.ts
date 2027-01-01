import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  type ConnectFour,
  type Disc,
  decodeConnectFour,
  dropDisc,
  encodeConnectFour,
  newConnectFour,
  playStep,
} from '@product/connect-four-shared/connect-four';
import type { ConnectFourConfig } from '@product/connect-four-shared/connect-four-config';
import { connectFourRules } from '@product/connect-four-shared/connect-four-rules';
import {
  type ConnectFourStep,
  formatRulesAction,
} from '@product/connect-four-shared/connect-four-steps';
import { legalSteps } from '@product/connect-four-shared/connect-four-variants';
import fc from 'fast-check';

type Columns = Disc[][];

function legal(columns: Columns, game: ConnectFour): ConnectFourStep[] {
  const actions: ConnectFourStep[] = [];
  for (const [column, stack] of columns.entries())
    if (stack.length < game.rows) actions.push({ kind: 'drop', column });
  if (game.config.mode === 'pop-out')
    for (const [column, stack] of columns.entries())
      if (stack[0] === game.turn) actions.push({ kind: 'pop', column });
  return actions;
}

function alignment(columns: Columns, game: ConnectFour) {
  const lines = columns.map((stack) => stack.join(''));
  for (const slope of [-1, 0, 1]) {
    for (
      let start = 1 - game.columns;
      start < game.rows + game.columns;
      start++
    )
      lines.push(
        columns.map((stack, x) => stack[start + slope * x] ?? 0).join('')
      );
  }
  for (const player of [game.turn, game.turn === 1 ? 2 : 1] as const)
    if (
      lines.some((line) => line.includes(String(player).repeat(game.connect)))
    )
      return player;
  return 0;
}

function checkStacks(columns: Columns, game: ConnectFour) {
  for (const [column, stack] of columns.entries())
    for (let row = 0; row < game.rows; row++)
      expect(game.board[row * game.columns + column]).toBe(stack[row] ?? 0);
}

function isDraw(columns: Columns, game: ConnectFour, opponent: Disc) {
  const limit =
    game.rows * game.columns * (game.config.mode === 'pop-out' ? 2 : 1);
  return (
    game.roundMoves + 1 === limit ||
    legal(columns, { ...game, turn: opponent }).length === 0
  );
}

function expectedScores(game: ConnectFour, winner: Disc | 0) {
  const scores: [number, number] = [...game.scores];
  if (game.config.targetWins > 1 && winner !== 0) {
    const score = winner - 1;
    scores[score] = present(scores[score], 'player score') + 1;
  }
  return scores;
}

function expectedResult(
  finished: boolean,
  winner: Disc | 0,
  terminal: boolean
) {
  if (finished && winner !== 0) return winner;
  return terminal ? 3 : 0;
}

function checkOutcome(columns: Columns, game: ConnectFour, next: ConnectFour) {
  const winner = alignment(columns, game);
  const opponent = game.turn === 1 ? 2 : 1;
  const terminal = winner !== 0 || isDraw(columns, game, opponent);
  const scores = expectedScores(game, winner);
  expect(next.scores).toEqual(scores);
  const finished =
    game.config.targetWins === 1 || scores.includes(game.config.targetWins);
  if (terminal && !finished && game.round < 4 * game.config.targetWins) {
    expect(next.result).toBe(0);
    expect(next.round).toBe(game.round + 1);
    expect(next.turn).toBe(game.round % 2 === 1 ? 2 : 1);
    expect(next.roundMoves).toBe(0);
    for (const stack of columns) stack.length = 0;
  } else {
    expect(next.result).toBe(expectedResult(finished, winner, terminal));
    expect(next.round).toBe(game.round);
    expect(next.turn).toBe(opponent);
    expect(next.roundMoves).toBe(game.roundMoves + 1);
  }
  checkStacks(columns, next);
}

function playSeries(config: ConnectFourConfig, choices: number[]) {
  let game = newConnectFour(config);
  const columns: Columns = Array.from({ length: game.columns }, () => []);
  const actions: string[] = [];
  const bound = game.columns * game.rows * 8 * config.targetWins;
  for (let ply = 0; ply < bound; ply++) {
    if (game.result !== 0) break;
    const options = legal(columns, game);
    expect(legalSteps(game)).toEqual(options);
    const choice = present(choices[actions.length % choices.length], 'choice');
    const step = present(options[choice % options.length], 'legal step');
    const before = encodeConnectFour(game);
    expect(dropDisc(game, step.column, game.turn === 1 ? 2 : 1)).toBeNull();
    const stack = present(columns[step.column], 'stack');
    if (config.mode !== 'pop-out' || game.turn !== stack[0])
      expect(playStep(game, { kind: 'pop', column: step.column })).toBeNull();
    const next = present(playStep(game, step), 'legal transition');
    expect(encodeConnectFour(game)).toBe(before);
    checkStacks(columns, game);
    if (step.kind === 'pop') stack.shift();
    else stack.push(game.turn);
    checkOutcome(columns, game, next);
    actions.push(formatRulesAction(config, step));
    game = next;
  }
  expect(game.result).not.toBe(0);
  expect(legalSteps(game)).toEqual([]);
  expect(playStep(game, { kind: 'drop', column: 0 })).toBeNull();
  const position = encodeConnectFour(game);
  expect(decodeConnectFour(position)).toEqual(game);
  expect(connectFourRules.replay(actions, actions.length)).toBe(position);
}

const variants = (['classic', 'pop-out'] as const).flatMap((mode) =>
  (['7x6', '8x7', '9x7-5'] as const).flatMap((board) =>
    ([1, 2, 3] as const).map((targetWins) => ({ mode, board, targetWins }))
  )
);

test('variant histories preserve independent gravity, scoring, legal actions and replay', () => {
  const descendingDiagonal = [3, 2, 2, 1, 4, 1, 1, 0, 4, 0, 5, 0, 0];
  playSeries(
    { mode: 'classic', board: '7x6', targetWins: 1 },
    descendingDiagonal
  );
  assertProperty(
    'Connect Four variants',
    fc.property(
      fc.constantFrom(...variants),
      fc.array(fc.nat(), { minLength: 16, maxLength: 96 }),
      playSeries
    ),
    {
      examples: variants.map((variant) => [
        variant,
        [0, 1, 0, 1, 0, 1, 0, 1, 0],
      ]),
      numRuns: 60,
    }
  );
}, 30_000);
