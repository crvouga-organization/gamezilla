import {
  type ConnectFour,
  legalColumns,
  newConnectFour,
  playStep,
} from './connect-four';
import type { ConnectFourConfig } from './connect-four-config';
import type { ConnectFourStep } from './connect-four-steps';

export function poppableColumns(game: ConnectFour): readonly number[] {
  if (game.result !== 0 || game.config.mode !== 'pop-out') return [];
  const columns: number[] = [];
  for (let column = 0; column < game.columns; column++) {
    if (game.board[column] === game.turn) columns.push(column);
  }
  return columns;
}

export function popDisc(game: ConnectFour, column: number): ConnectFour | null {
  return playStep(game, { kind: 'pop', column });
}

export function legalSteps(game: ConnectFour): readonly ConnectFourStep[] {
  if (game.result !== 0) return [];
  const drops: ConnectFourStep[] = legalColumns(game).map((column) => ({
    kind: 'drop',
    column,
  }));
  const pops: ConnectFourStep[] = poppableColumns(game).map((column) => ({
    kind: 'pop',
    column,
  }));
  return [...drops, ...pops];
}

export function replaySteps(
  config: ConnectFourConfig,
  steps: readonly ConnectFourStep[]
): ConnectFour {
  let game = newConnectFour(config);
  for (const step of steps) {
    const next = playStep(game, step);
    if (next === null) throw new Error('Invalid Connect Four history');
    game = next;
  }
  return game;
}
