import { createSteadyEffect } from '@platform/clock-client/steady';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { useMyId } from '@product/auth-client/use-current-user';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { computerPlays } from '@product/game-matchmaking-shared/match-turn-limit';
import { multiplayerLinkRoute } from '@product/game-matchmaking-shared/multiplayer-link';
import {
  multiplayerOwner,
  multiplayerSides,
} from '@product/game-matchmaking-shared/multiplayer-roster';
import { isDailyTimeControl } from '@product/game-matchmaking-shared/time-control';
import {
  GameSessionsAttr,
  gameSessionActiveParticipant,
} from '@product/game-session-shared/game-session-state';
import { useEnsureGamesLoaded } from '@product/spaces-client/game-registry-source';
import { useOpenSpaceWhere } from '@product/spaces-client/space-open-rooms-store';
import { spaceDetailHref } from '@product/spaces-client/space-routes';
import { useOpenSpaceSessionIds } from '@product/spaces-client/use-open-space-session-ids';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo } from 'solid-js';
import { timeControlText } from './time-control-name';

export type DailyMatchPreview = {
  readonly game: string;
  readonly playerId: string;
  readonly myTurn: boolean;
  readonly lastMove: string | null;
  readonly figures: string | null;
};

export type LiveMatchPreview = {
  readonly game: string;
  readonly playerId: string;
  readonly myTurn: boolean;
  readonly timeControl: string;
};

export type UnfinishedGame =
  | {
      readonly kind: 'custom';
      readonly spaceId: string;
      readonly href: string;
    }
  | {
      readonly kind: 'matched';
      readonly matchId?: string;
      readonly gameId: string;
      readonly daily: DailyMatchPreview | null;
      readonly live?: LiveMatchPreview | undefined;
      readonly seatLeft?: boolean;
      readonly href: string;
    };

export function holdsBack(game: UnfinishedGame | null): boolean {
  return game !== null && !(game.kind === 'matched' && game.seatLeft === true);
}

type SeatRow = { readonly space_id: string };

type MatchedRow = Pick<
  MultiplayerGame,
  | 'id'
  | 'fen'
  | 'pgn'
  | 'time_control'
  | 'turn'
  | 'white_id'
  | 'black_id'
  | 'red_id'
  | 'blue_id'
  | 'stand_ins'
>;

type DailyContext = {
  readonly me: string;
  readonly rules: ReturnType<typeof useTurnGames>;
  readonly presentation: ReturnType<typeof useGamePresentation>;
};

function playersOf(game: MatchedRow, me: string) {
  const sides = multiplayerSides(game);
  const own = sides.find((side) => multiplayerOwner(game, side) === me);
  const other =
    sides.length === 2 ? sides.find((side) => side !== own) : undefined;
  return { own, other };
}

function figuresOf(
  game: MatchedRow,
  { own, other }: ReturnType<typeof playersOf>,
  presentation: ReturnType<typeof useGamePresentation>
): string | null {
  const view = presentation(game.fen);
  if (own === undefined || other === undefined) return null;
  const mine = view.frame.seats.stat(game.fen, own);
  const theirs = view.frame.seats.stat(game.fen, other);
  return mine && theirs && mine.label === theirs.label
    ? `${mine.label} ${mine.value} – ${theirs.value}`
    : null;
}

function opponentIdOf(
  game: MatchedRow,
  other: GameSide | undefined,
  myTurn: boolean
): string {
  if (other !== undefined) return multiplayerOwner(game, other);
  return myTurn ? '' : game.turn;
}

function dailyPreview(
  game: MatchedRow,
  { me, rules, presentation }: DailyContext
): DailyMatchPreview | null {
  if (!isDailyTimeControl(game.time_control)) return null;
  const myTurn = game.turn === me;
  const players = playersOf(game, me);
  const moves = rules.turnsForPosition(game.fen)?.moves(game.fen, game.pgn, []);
  return {
    game: presentation(game.fen).name(),
    playerId: opponentIdOf(game, players.other, myTurn),
    myTurn,
    lastMove: moves?.at(-1)?.label ?? null,
    figures: figuresOf(game, players, presentation),
  };
}

export function seatedGameSql(myId: string) {
  return sql<SeatRow>`
      SELECT c.space_id FROM chess_game_session_seats AS c
      JOIN spaces AS s ON s.id = c.space_id
      WHERE c.owner_id = ${myId} AND c.under_way = ${true}
        AND c.deleted_at IS NULL
        AND s.stopped_at IS NULL AND s.ended_at IS NULL AND s.deleted_at IS NULL
        AND (
          s.host_member_id = ${myId}
          OR s.host_account_id = ${myId}
          OR EXISTS (
            SELECT 1 FROM spaces_users AS u
            WHERE u.space_id = c.space_id AND u.user_id = ${myId}
              AND u.deleted_at IS NULL AND u.joined = ${true}
          )
        )
      ORDER BY c.updated_at DESC, c.id ASC, s.id ASC`;
}

function useSpaceUnderWay(myId: Accessor<string>) {
  const noted = createQuery(() => seatedGameSql(myId()));
  const here = useOpenSpaceSessionIds();
  const openGame = useOpenSpaceWhere((state) =>
    gameSessionActiveParticipant(GameSessionsAttr.from(state), myId())
  );
  const isLoading = () =>
    noted.isLoading() || (noted.rows().length > 0 && here.isLoading());
  const elsewhere = () => {
    if (isLoading()) return undefined;
    const open = here.spaceIds();
    return noted.rows().find((seat) => !open.includes(seat.space_id));
  };
  return {
    isLoading,
    spaceId: createMemo(() => openGame() ?? elsewhere()?.space_id ?? null),
  };
}

function useMatchedRows(myId: Accessor<string>) {
  const matched = createQuery(
    () => sql<MatchedRow>`
      SELECT g.id, g.fen, g.pgn, g.time_control, g.turn, g.white_id, g.black_id, g.red_id, g.blue_id, g.stand_ins FROM chess_multiplayer_games AS g
      JOIN chess_multiplayer_players AS p ON p.game_id = g.id
      WHERE p.owner_id = ${myId()} AND p.deleted_at IS NULL
        AND g.deleted_at IS NULL AND g.outcome = ${'ongoing'}
      ORDER BY g.id ASC, p.id ASC
      LIMIT 1`
  );
  return matched;
}

function livePreview(
  game: MatchedRow,
  { me, presentation }: DailyContext
): LiveMatchPreview | undefined {
  if (isDailyTimeControl(game.time_control)) return undefined;
  const myTurn = game.turn === me;
  const players = playersOf(game, me);
  return {
    game: presentation(game.fen).name(),
    playerId: opponentIdOf(game, players.other, myTurn),
    myTurn,
    timeControl: timeControlText(game.time_control),
  };
}

function matchedGame(row: MatchedRow, context: DailyContext): UnfinishedGame {
  const gameId = context.rules.forPosition(row.fen).id;
  return {
    kind: 'matched',
    matchId: row.id,
    gameId,
    daily: dailyPreview(row, context),
    live: livePreview(row, context),
    seatLeft: computerPlays(row, context.me),
    href: multiplayerLinkRoute(gameId),
  };
}

export function useUnfinishedGame(options?: {
  readonly myId?: Accessor<string>;
}): {
  readonly game: Accessor<UnfinishedGame | null>;
  readonly isLoading: Accessor<boolean>;
} {
  const myId = options?.myId ?? useMyId();
  const rules = useTurnGames();
  const presentation = useGamePresentation();
  const ensureGamesLoaded = useEnsureGamesLoaded();
  const space = useSpaceUnderWay(myId);
  const matched = useMatchedRows(myId);
  const needsRules = createMemo(
    () =>
      myId().length > 0 &&
      !space.isLoading() &&
      !matched.isLoading() &&
      space.spaceId() === null &&
      matched.rows()[0] !== undefined &&
      rules.games.length === 0
  );
  createSteadyEffect(needsRules, (pending) => {
    if (pending) ensureGamesLoaded();
  });
  const isLoading = createMemo(
    () =>
      myId().length > 0 &&
      (space.isLoading() || matched.isLoading() || needsRules())
  );
  const game = createMemo((): UnfinishedGame | null => {
    if (myId().length === 0 || isLoading()) return null;
    const spaceId = space.spaceId();
    if (spaceId !== null)
      return { kind: 'custom', spaceId, href: spaceDetailHref(spaceId) };
    const row = matched.rows()[0];
    if (row === undefined) return null;
    if (findPositionRules(rules, row.fen) === undefined) {
      return null;
    }
    return matchedGame(row, { me: myId(), rules, presentation });
  });
  return { game, isLoading };
}
