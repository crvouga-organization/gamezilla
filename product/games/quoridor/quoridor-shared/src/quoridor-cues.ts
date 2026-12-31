import { assert } from '@platform/assert-shared/singleton';
import type {
  GameCueTransition,
  TableCue,
} from '@platform/turn-game-shared/game-cue';
import { decodeQuoridor } from './quoridor';
import { quoridorCell, quoridorWall } from './quoridor-geometry';

function isPawnJump(
  game: ReturnType<typeof decodeQuoridor>,
  played: string
): boolean {
  assert.positiveInteger(
    game.size,
    'Quoridor board size must be a positive integer'
  );
  const from = game.pawns[game.turn];
  const to = quoridorCell(played, game.size);
  if (from === undefined || to === null) return false;
  const dx = Math.abs((from % game.size) - (to % game.size));
  const dy = Math.abs(
    Math.floor(from / game.size) - Math.floor(to / game.size)
  );
  return dx + dy >= 2;
}

export function quoridorCues(
  transition: GameCueTransition
): readonly TableCue[] {
  if (transition.before === null) return [];
  const game = decodeQuoridor(transition.before);
  const before = game.actions;
  const after = decodeQuoridor(transition.after).actions;
  if (
    transition.action === 'undo' &&
    before.length - after.length === game.pawns.length
  )
    return ['deselect'];
  const played = after[before.length];
  if (played === undefined) return [];
  if (
    after.length !== before.length + 1 &&
    !submittedRound(game, after, transition.action)
  )
    return [];
  if (played === 'pass') return [];
  if (quoridorWall(played, game.size) !== null) return ['wall-placed'];
  return isPawnJump(game, played) ? ['pawn-jump'] : ['move'];
}

function submittedRound(
  game: ReturnType<typeof decodeQuoridor>,
  after: readonly string[],
  action: string | null
) {
  return (
    game.turn === 0 &&
    after.length === game.actions.length + game.pawns.length &&
    action === after[game.actions.length] &&
    game.actions.every((move, index) => after[index] === move)
  );
}
