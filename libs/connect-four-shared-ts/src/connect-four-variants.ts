import {
  type ConnectFour,
  legalColumns,
  newConnectFour,
  playStep,
  winningDrops,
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

export function stepOutcome(
  before: ConnectFour,
  after: ConnectFour
): ConnectFour['result'] {
  if (after.result !== 0 || after.round === before.round) return after.result;
  if (after.scores[0] > before.scores[0]) return 1;
  if (after.scores[1] > before.scores[1]) return 2;
  return 3;
}

export function winningSteps(game: ConnectFour): readonly ConnectFourStep[] {
  const wins: ConnectFourStep[] = winningDrops(game).map((column) => ({
    kind: 'drop',
    column,
  }));
  for (const column of poppableColumns(game)) {
    const after = popDisc(game, column);
    if (after && stepOutcome(game, after) === game.turn)
      wins.push({ kind: 'pop', column });
  }
  return wins;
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

export function forcesFinish(attack: ConnectFour): boolean {
  if (attack.result !== 0 || attack.roundMoves === 0) return false;
  const attacker = attack.turn === 1 ? 2 : 1;
  const replies = legalSteps(attack);
  return (
    replies.length > 0 &&
    replies.every((reply) => {
      const next = playStep(attack, reply);
      if (!next) return false;
      const outcome = stepOutcome(attack, next);
      return outcome === 0
        ? winningSteps(next).length > 0
        : outcome === attacker;
    })
  );
}

export function winningSetups(game: ConnectFour): readonly ConnectFourStep[] {
  return legalSteps(game).filter((step) => {
    const attack = playStep(game, step);
    return attack !== null && forcesFinish(attack);
  });
}
