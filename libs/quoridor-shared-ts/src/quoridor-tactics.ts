import {
  legalQuoridorActions,
  pawnMoves,
  playQuoridor,
  type Quoridor,
  quoridorCellName,
  quoridorGoal,
} from './quoridor';
import { collectReview } from './quoridor-review';

export type QuoridorTactic = {
  readonly before: Quoridor;
  readonly played: string;
  readonly example: string;
} & (
  | { readonly kind: 'win' }
  | {
      readonly kind: 'defend';
      readonly opponent: number;
      readonly reply: string;
    }
);

function winningMove(game: Quoridor): string | null {
  const cell = pawnMoves(game).find((to) => quoridorGoal(game, game.turn, to));
  return cell === undefined ? null : quoridorCellName(cell);
}

function missedTactic(
  before: Quoridor,
  played: string,
  after: Quoridor
): QuoridorTactic | null {
  if (after.winner !== null) return null;
  const win = winningMove(before);
  if (win) return { before, played, kind: 'win', example: win };

  const reply = winningMove(after);
  if (!reply) return null;
  const example = legalQuoridorActions(before).find((alternative) => {
    const next = playQuoridor(before, alternative);
    return next && !winningMove(next);
  });
  return example
    ? { before, played, example, kind: 'defend', opponent: after.turn, reply }
    : null;
}

export function quoridorTactics(
  final: Quoridor,
  actions: readonly string[] | undefined,
  completedReplay?: boolean
): readonly QuoridorTactic[] {
  return collectReview(final, actions, completedReplay, missedTactic);
}

export function tryTactic(tactic: QuoridorTactic, action: string) {
  const after = playQuoridor(tactic.before, action);
  if (!after) return null;
  const reply = winningMove(after);
  const solved =
    tactic.kind === 'win'
      ? after.winner === tactic.before.turn
      : reply === null;
  return { after, reply, solved };
}
