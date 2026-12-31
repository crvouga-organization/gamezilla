import type {
  MatchTurnLimit,
  TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { ledgerTimeMs } from '@product/permissions-shared/ledger-time';
import type { MultiplayerGame, MultiplayerSide } from './game-state';
import {
  MULTIPLAYER_SIDES,
  type MultiplayerRoster,
  multiplayerOwner,
  multiplayerSideOf,
  multiplayerSides,
} from './multiplayer-roster';

export const STAND_IN_PLAY_MS = 1_200;

export const TURN_GRACE_MS = 1_000;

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

export function standInSides(
  game: Pick<MultiplayerGame, 'stand_ins'>
): readonly MultiplayerSide[] {
  const stored = (game.stand_ins ?? '').split(',');
  return MULTIPLAYER_SIDES.filter((side) => stored.includes(side));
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
  return {
    ...game,
    stand_ins: stored.length === 0 ? null : stored.join(','),
    seat_changes: (game.seat_changes ?? 0) + 1,
  };
}

type SeatedLimitRow = {
  readonly white_id: string;
  readonly black_id: string;
  readonly red_id?: string | null;
  readonly blue_id?: string | null;
  readonly stand_ins?: string | null;
  readonly created_at: unknown;
  readonly outcome: string;
};

export function utcDayStartMs(nowMs: number): number {
  const date = new Date(nowMs);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function searchLimitsFromRows(
  rows: readonly SeatedLimitRow[],
  ownerId: string,
  sinceMs: number
) {
  const included = rows.filter((row) => {
    if (row.outcome === 'ongoing') return true;
    const at = ledgerTimeMs(row.created_at);
    return !Number.isFinite(at) || at >= sinceMs;
  });
  return {
    unfinished: included.filter(
      (row) => row.outcome === 'ongoing' && !computerPlays(row, ownerId)
    ).length,
    startedAt: included.map((row) => row.created_at),
  };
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
