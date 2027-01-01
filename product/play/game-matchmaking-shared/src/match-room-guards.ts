import { positionEdition } from '@platform/turn-game-shared/game-capabilities';
import { stakesOf } from './match-choice';
import type { MatchRoomGame } from './match-room';
import { RATING_DIFF_KEYS, SETTLED_IMMUTABLE_KEYS } from './settled-fields';

type SetupSnapshot = Pick<MatchRoomGame, 'revision' | 'setup_ready'>;

export function readinessWithdrawn(
  current: SetupSnapshot,
  game: SetupSnapshot
): boolean {
  const sides = (g: SetupSnapshot) =>
    (g.setup_ready ?? '').split(',').filter((side) => side !== '').length;
  return current.revision === game.revision && sides(current) > sides(game);
}

function seatChangesLost(current: MatchRoomGame, game: MatchRoomGame): boolean {
  return (
    current.revision === game.revision &&
    (game.seat_changes ?? 0) < (current.seat_changes ?? 0)
  );
}

const SEAT_KEYS = [
  ['white', 'white_id'],
  ['black', 'black_id'],
  ['red', 'red_id'],
  ['blue', 'blue_id'],
] as const;

function ratingDiffChanged(
  current: MatchRoomGame,
  game: MatchRoomGame
): boolean {
  const allowFirstDiff = stakesOf(current) === 'rated';
  return RATING_DIFF_KEYS.some((key) => {
    const before = current[key] ?? null;
    const after = game[key] ?? null;
    if (before === after) return false;
    return before !== null || !allowFirstDiff;
  });
}

function settledCoreChanged(
  current: MatchRoomGame,
  game: MatchRoomGame
): boolean {
  const immutableDiff = SETTLED_IMMUTABLE_KEYS.some(
    (key) => (current[key] ?? null) !== (game[key] ?? null)
  );
  if (
    immutableDiff ||
    stakesOf(current) !== stakesOf(game) ||
    ratingDiffChanged(current, game)
  )
    return true;
  return SEAT_KEYS.some(([side, key]) => {
    const before = current[key] ?? null;
    const after = game[key] ?? null;
    return before !== after && after !== `deleted:${current.id}:${side}`;
  });
}

export function isStaleUpdate(
  current: MatchRoomGame,
  game: MatchRoomGame
): boolean {
  return (
    current.id !== game.id ||
    positionEdition(current.fen) !== positionEdition(game.fen) ||
    current.revision > game.revision ||
    (current.outcome !== 'ongoing' && settledCoreChanged(current, game)) ||
    readinessWithdrawn(current, game) ||
    seatChangesLost(current, game)
  );
}

export function keepRoomFacts(
  current: MatchRoomGame,
  game: MatchRoomGame
): MatchRoomGame {
  const turnTimes = game.turn_times ?? current.turn_times;
  return {
    ...game,
    ...(turnTimes == null ? {} : { turn_times: turnTimes }),
    white_id: current.white_id.startsWith('deleted:')
      ? current.white_id
      : game.white_id,
    ...(current.red_id?.startsWith('deleted:')
      ? { red_id: current.red_id }
      : {}),
    ...(current.blue_id?.startsWith('deleted:')
      ? { blue_id: current.blue_id }
      : {}),
    black_id: current.black_id.startsWith('deleted:')
      ? current.black_id
      : game.black_id,
  };
}
