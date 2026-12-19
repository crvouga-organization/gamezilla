import {
  type ConnectFour,
  dropDisc,
  legalColumns,
  playStep,
  winningDrops,
} from './connect-four';
import type { ConnectFourStep } from './connect-four-steps';
import {
  legalSteps,
  replaySteps,
  winningSetups,
  winningSteps,
} from './connect-four-variants';
export type Horizon = 1 | 2 | 3;

function canFinish(game: ConnectFour, moves: 1 | 2): boolean {
  if (winningDrops(game).length > 0) return true;
  if (moves === 1) return false;
  return legalColumns(game).some((column) => {
    const attack = dropDisc(game, column);
    if (!attack || attack.result !== 0) return false;
    return legalColumns(attack).every((reply) => {
      const next = dropDisc(attack, reply);
      return next !== null && winningDrops(next).length > 0;
    });
  });
}

export function forceWin(
  game: ConnectFour,
  column: number,
  moves: Horizon
): ConnectFour | null {
  const attack = dropDisc(game, column);
  if (!attack || attack.result === game.turn) return attack;
  if (attack.result !== 0 || moves === 1) return null;
  return defend(attack, moves === 2 ? 1 : 2).position;
}

export function defendingColumn(
  attack: ConnectFour,
  moves: 1 | 2
): number | null {
  return defend(attack, moves).refutation;
}

function defend(attack: ConnectFour, moves: 1 | 2) {
  const threats = winningDrops(attack, attack.turn === 1 ? 2 : 1);
  const replies = legalColumns(attack).toSorted(
    (a, b) =>
      Number(threats.includes(b)) - Number(threats.includes(a)) ||
      Math.abs(a - 3) - Math.abs(b - 3)
  );
  let defense: ConnectFour | null = null;
  for (const reply of replies) {
    const next = dropDisc(attack, reply);
    if (!next || next.result !== 0 || !canFinish(next, moves))
      return { position: null, refutation: reply };
    if (
      !defense ||
      (winningDrops(defense).length > 0 && winningDrops(next).length === 0)
    )
      defense = next;
  }
  return { position: defense, refutation: null };
}

export function defenseTrial(game: ConnectFour, step: ConnectFourStep) {
  const next = playStep(game, step);
  if (!next) return null;
  const opponent = game.turn === 1 ? 2 : 1;
  const seat = opponent === 1 ? 0 : 1;
  const lost =
    next.result === opponent ||
    (next.result === 0 && next.scores[seat] > game.scores[seat]);
  const replies =
    next.result === 0 && next.round === game.round ? winningSteps(next) : [];
  return { next, replies, safe: !lost && replies.length === 0 };
}

export function directDefense(game: ConnectFour) {
  const threats = winningSteps({ ...game, turn: game.turn === 1 ? 2 : 1 });
  const first = threats[0];
  if (!first || winningSteps(game).length > 0) return null;
  return {
    first,
    second: threats[1],
    defenses: legalSteps(game).filter((step) => defenseTrial(game, step)?.safe),
  };
}

function lastRound(game: ConnectFour) {
  const first = game.steps.length - game.roundMoves;
  let before = replaySteps(game.config, game.steps.slice(0, first));
  const positions: ConnectFour[] = [];
  for (const step of game.steps.slice(first)) {
    positions.push(before);
    const next = playStep(before, step);
    if (!next) throw new Error('Invalid Connect Four history');
    before = next;
  }
  return positions.reverse();
}

function missedChance(game: ConnectFour, positions: readonly ConnectFour[]) {
  let after = game;
  for (const position of positions) {
    const won = after.result === position.turn;
    if (!won && winningSteps(position).length > 0) return position;
    const lost = after.result !== 0 && after.result !== 3 && !won;
    if (
      (lost || winningSteps(after).length > 0) &&
      legalSteps(position).some((step) => defenseTrial(position, step)?.safe)
    )
      return position;
    after = position;
  }
  return null;
}

export function practiceStart(game: ConnectFour): ConnectFour {
  if (!game.result) return game;
  const positions = lastRound(game);
  const chance = missedChance(game, positions);
  if (chance) return chance;
  const finish = positions[0];
  if (finish && winningSteps(finish).length > 1) return finish;
  for (const position of positions.slice(1, 7)) {
    if (winningSetups(position).length > 0) return position;
  }
  return positions[0] ?? game;
}
