import type {
  MatchTurnLimit,
  TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import type { MultiplayerGame, MultiplayerSide } from './game-state';
import { standInSides } from './game-state';
import {
  type MultiplayerRoster,
  multiplayerOwner,
  multiplayerSideOf,
  multiplayerSides,
} from './multiplayer-roster';

export const STAND_IN_PLAY_MS = 1_200;

export const TURN_GRACE_MS = 1_000;

export const TURN_LOW_MS = 10_000;

type DueGame = Pick<
  MultiplayerGame,
  'outcome' | 'revision' | 'paused_at_ms' | 'turn_due_ms' | 'turn_due_revision'
>;

export function matchTurnLimit(
  game: Pick<MultiplayerGame, 'fen'>,
  rules: TurnGames
): MatchTurnLimit | null {
  const id = rules.forPosition(game.fen).id;
  return rules.capability(id, 'matchmaking')?.turnLimit ?? null;
}

export function turnDueMs(game: DueGame): number | null {
  return game.outcome === 'ongoing' &&
    game.paused_at_ms === null &&
    game.turn_due_revision === game.revision
    ? (game.turn_due_ms ?? null)
    : null;
}

type SeatedPeople = MultiplayerRoster & Pick<MultiplayerGame, 'stand_ins'>;

export function computerPlays(game: SeatedPeople, person: string): boolean {
  const side = multiplayerSideOf(game, person);
  return side !== null && standInSides(game).includes(side);
}

export function stayedSides(game: SeatedPeople): readonly MultiplayerSide[] {
  const left = standInSides(game);
  return multiplayerSides(game).filter((side) => !left.includes(side));
}

export function stayedPeople(game: SeatedPeople): readonly string[] {
  return stayedSides(game).map((side) => multiplayerOwner(game, side));
}

export function withStandIns(
  game: MultiplayerGame,
  sides: readonly MultiplayerSide[]
): MultiplayerGame {
  const stored = multiplayerSides(game).filter((side) => sides.includes(side));
  return { ...game, stand_ins: stored.length === 0 ? null : stored.join(',') };
}

export function withTurnDue(
  game: MultiplayerGame,
  limit: MatchTurnLimit,
  nowMs: number
): MultiplayerGame {
  if (game.outcome !== 'ongoing')
    return { ...game, turn_due_ms: null, turn_due_revision: null };
  const wait = computerPlays(game, game.turn)
    ? STAND_IN_PLAY_MS
    : limit.seconds * 1_000 + TURN_GRACE_MS;
  return {
    ...game,
    turn_due_ms: nowMs + wait,
    turn_due_revision: game.revision,
  };
}

export function turnLeftMs(
  game: MultiplayerGame,
  side: MultiplayerSide,
  at: { readonly limit: MatchTurnLimit; readonly nowMs: number }
): number {
  const full = at.limit.seconds * 1_000;
  const due = turnDueMs(game);
  if (
    due === null ||
    game.turn !== multiplayerOwner(game, side) ||
    standInSides(game).includes(side)
  )
    return full;
  return Math.min(full, Math.max(0, due - TURN_GRACE_MS - at.nowMs));
}
