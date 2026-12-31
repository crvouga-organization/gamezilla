import {
  decisionOf,
  type MoveEvaluation,
} from '@product/game-analysis-shared/engine-agreement';

export type WrittenPlay = { readonly rating: number; readonly moves: string };

export type AgreementSample = {
  readonly people: readonly (readonly WrittenPlay[])[];
  readonly computers: Readonly<Record<string, readonly string[]>>;
};

const MATCHED = 'zz';
const STAND_IN_BEST = 0.9;

function written(share: number): string {
  return Math.round(share * 1_000)
    .toString(36)
    .padStart(2, '0');
}

export function writeMoves(
  evaluations: readonly MoveEvaluation[],
  side: string
): string {
  return evaluations
    .filter((move) => move.side === side)
    .map(decisionOf)
    .filter((decision) => decision !== null)
    .map(
      ({ matched, lost, gap }) =>
        (matched ? MATCHED : written(lost)) + written(gap)
    )
    .join('');
}

export function readMoves(moves: string): MoveEvaluation[] {
  const best = STAND_IN_BEST;
  return (moves.match(/.{4}/g) ?? []).map((move) => {
    const matched = move.startsWith(MATCHED);
    return {
      side: 'white',
      matched,
      best,
      second: best - Number.parseInt(move.slice(2), 36) / 1_000,
      played: matched
        ? best
        : best - Number.parseInt(move.slice(0, 2), 36) / 1_000,
      book: false,
    };
  });
}
