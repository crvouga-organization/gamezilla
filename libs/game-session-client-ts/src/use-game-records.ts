import { useMyId } from '@libs/auth-client-ts/use-current-user';
import {
  bothHaveMoved,
  type MultiplayerGame,
} from '@libs/game-matchmaking-shared-ts/game-state';
import { matchChoiceOf } from '@libs/game-matchmaking-shared-ts/match-choice';
import {
  multiplayerOwner,
  multiplayerSides,
} from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import { timeControlOf } from '@libs/game-matchmaking-shared-ts/time-control';
import { decodeTurnTimes } from '@libs/game-matchmaking-shared-ts/turn-times';
import {
  GameSessionHandsAttr,
  ownGameSessionHand,
} from '@libs/game-session-shared-ts/game-session-hands';
import { gameSessionWinners } from '@libs/game-session-shared-ts/game-session-outcome';
import {
  GameSessionSetupsAttr,
  ownGameSessionSetup,
} from '@libs/game-session-shared-ts/game-session-setup';
import {
  type GameSession,
  type GameSessions,
  GameSessionsAttr,
} from '@libs/game-session-shared-ts/game-session-state';
import {
  GameSessionTimesAttr,
  type TurnTime,
} from '@libs/game-session-shared-ts/game-session-times';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';
import {
  createQuery,
  type QueryResult,
} from '@pkgs/sync-engine-client-ts/create-query';
import { useTurnGames } from '@pkgs/turn-game-client-ts/turn-games-context';
import type {
  GamePositionRules,
  GameRecordMetadata,
  GameSide,
  RecordedMove,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { isTurnRules } from '@pkgs/turn-game-shared-ts/game-rules';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import { useArchiveBookmarks } from './archive-bookmarks';

export type GameHistoryRecord = {
  readonly id: string;
  readonly position: string;
  readonly participants: readonly {
    readonly side: GameSide;
    readonly person: string;
    readonly remainingMs?: number | null | undefined;
    readonly rating?: string | null | undefined;
    readonly ratingChange?: number | null | undefined;
    readonly bot: boolean;
    readonly local: boolean;
  }[];
  readonly result: 'won' | 'draw' | 'aborted';
  readonly winners: readonly GameSide[];
  readonly reason: string;
  readonly moves: readonly RecordedMove[];
  readonly setup: string | null;
  readonly hand: string | null;
  readonly endedAt: string | null;
  readonly matched: boolean;
  readonly hadStandIn?: boolean | undefined;
  readonly rewound?: true | undefined;
  readonly startedAt?: string | null;
  readonly ratingPool?: string | undefined;
  readonly pgn?: string;
  readonly actions?: readonly string[];
  readonly turnTimes?: readonly (TurnTime | null | undefined)[] | undefined;
  readonly timeControl?: GameRecordMetadata['timeControl'];
  readonly untimed?: boolean;
  readonly clock?: string | undefined;
};

function finishedSessionsOnly(sessions: GameSessions): GameSessions {
  const current = sessions.current;
  const finishedCurrent =
    current !== null &&
    (current.status === 'completed' || current.status === 'cancelled')
      ? current
      : null;
  return { history: sessions.history, current: finishedCurrent };
}

type FinishedMatch = MultiplayerGame & {
  readonly turn_times?: string | null;
  readonly created_at?: string | null;
  readonly updated_at?: string | null;
};
const MATCH_PAGE_SIZE = 100;

function matchPool(namespace: string | undefined) {
  if (namespace === undefined) return sql``;
  return namespace === ''
    ? sql`AND (time_control IS NULL OR time_control NOT LIKE ${'%/%'})`
    : sql`AND (time_control IS NULL OR time_control LIKE ${namespace + '%'})`;
}

function savedFilter(ids: readonly string[] | null) {
  if (ids === null) return sql``;
  if (!ids.length) return sql`AND 1 = 0`;
  const escaped = ids.map((id) =>
    id.replaceAll('%', '%25').replaceAll('|', '%7C')
  );
  const keys = '|' + escaped.join('|') + '|';
  return sql`AND instr(${keys}, '|' || replace(replace(id, '%', '%25'), '|', '%7C') || '|') > 0`;
}

export function createFinishedMatches(
  owner: Accessor<string>,
  gameId: Accessor<string>,
  filters: {
    namespace: Accessor<string | undefined>;
    saved: Accessor<readonly string[] | null>;
  },
  read: (query: Accessor<Sql<FinishedMatch>>) => QueryResult<FinishedMatch>
) {
  const scope = createMemo(() => ({
    owner: owner(),
    gameId: gameId(),
    saved: filters.saved(),
  }));
  const [page, setPage] = createSignal<{
    scope: ReturnType<typeof scope>;
    size: number;
  } | null>(null);
  const limit = () => {
    const current = page();
    return current?.scope === scope() ? current.size : MATCH_PAGE_SIZE;
  };
  const matches = read(() => {
    const id = owner();
    return sql<FinishedMatch>`SELECT * FROM chess_multiplayer_games
      WHERE (white_id = ${id} OR black_id = ${id} OR red_id = ${id} OR blue_id = ${id})
        AND deleted_at IS NULL AND outcome <> 'ongoing'
        ${matchPool(filters.namespace())} ${savedFilter(filters.saved())}
      ORDER BY updated_at DESC, id ASC LIMIT ${limit() + 1}`;
  });
  const snapshot = createMemo<{
    scope: ReturnType<typeof scope>;
    rows: readonly FinishedMatch[];
    hasMore: boolean;
  }>((previous) => {
    const current = scope();
    if (matches.isLoading()) {
      return previous?.scope === current
        ? previous
        : { scope: current, rows: [], hasMore: false };
    }
    const rows = matches.rows();
    return {
      scope: current,
      rows: rows.slice(0, limit()),
      hasMore: rows.length > limit(),
    };
  });
  return {
    rows: () => snapshot().rows,
    isLoading: matches.isLoading,
    hasMore: () => snapshot().hasMore,
    loadMore: () => {
      if (!matches.isLoading() && snapshot().hasMore)
        setPage({ scope: scope(), size: limit() + MATCH_PAGE_SIZE });
    },
  };
}

function usePrivateMatchData(myId: Accessor<string>) {
  const ownSetups = createQuery(
    () => sql<{
      game_id: string;
      setup: string;
    }>`SELECT game_id, setup FROM chess_multiplayer_setups
    WHERE owner_id = ${myId()} AND deleted_at IS NULL`
  );
  const ownHands = createQuery(
    () => sql<{
      game_id: string;
      hand: string;
    }>`SELECT game_id, hand FROM chess_multiplayer_hands
    WHERE owner_id = ${myId()} AND deleted_at IS NULL`
  );
  return { ownSetups, ownHands };
}

function useFinishedSessions() {
  const local = useSpaceRoomSelector(GameSessionsAttr.from);
  return createMemo(() => finishedSessionsOnly(local()), {
    equals: (prev, next) =>
      prev.history === next.history && prev.current === next.current,
  });
}

function useSpaceRecords(gameId: () => string) {
  const myId = useMyId();
  const rules = useTurnGames();
  const spaceGames = useFinishedSessions();
  const localSetups = useSpaceRoomSelector(GameSessionSetupsAttr.from);
  const localHands = useSpaceRoomSelector(GameSessionHandsAttr.from);
  const times = useSpaceRoomSelector(GameSessionTimesAttr.from);
  const bookmarks = useArchiveBookmarks(myId, gameId);
  const localRecords = (sessions: GameSessions, gameRules: GamePositionRules) =>
    customRecords(sessions, {
      setups: localSetups(),
      hands: localHands(),
      times: times(),
      gameRules,
      myId: myId(),
    });
  const spaceRecord = (game: GameSession) =>
    localRecords(
      { current: game, history: [] },
      rules.forPosition(game.fen)
    )[0];
  return {
    myId,
    rules,
    localRecords,
    space: { bookmarks, spaceGames, spaceRecord },
  };
}

export function useTournamentRecords(gameId: () => string) {
  return useSpaceRecords(gameId).space;
}

export function useGameRecords(gameId: () => string) {
  const { myId, rules, localRecords, space } = useSpaceRecords(gameId);
  const { bookmarks } = space;
  const { ownSetups, ownHands } = usePrivateMatchData(myId);
  const matches = createFinishedMatches(
    myId,
    gameId,
    {
      namespace: () => rules.capability(gameId(), 'matchmaking')?.namespace,
      saved: bookmarks.matched,
    },
    createQuery
  );
  const records = createMemo(() => {
    const gameRules = rules.byId(gameId());
    const owned = localRecords(space.spaceGames(), gameRules);
    const remote = matchedRecords(matches.rows(), {
      gameRules,
      setups: ownSetups.rows(),
      hands: ownHands.rows(),
    });
    const all = [...owned.reverse(), ...remote];
    return newestFirst(bookmarks.active() ? all.filter(bookmarks.has) : all);
  });
  const isLoading = createMemo(
    () => matches.isLoading() || ownSetups.isLoading() || ownHands.isLoading()
  );
  return {
    records,
    ...space,
    isLoading,
    hasMore: matches.hasMore,
    loadMore: matches.loadMore,
  };
}

export function newestFirst<T extends { readonly endedAt: string | null }>(
  records: T[]
): T[] {
  const timestamp = (record: T) => {
    const time = Date.parse(record.endedAt ?? '');
    return Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY;
  };
  return records.sort((a, b) => timestamp(b) - timestamp(a));
}

type OwnedRow = { readonly game_id: string };

function matchedMoves(game: FinishedMatch, rules: GamePositionRules) {
  const moves = isTurnRules(rules) ? rules.moves(game.fen, game.pgn, []) : [];
  const turnTimes =
    moves.length === game.revision
      ? decodeTurnTimes(game.turn_times, moves.length)
      : undefined;
  return { moves, turnTimes };
}

function matchedRecords(
  matches: readonly FinishedMatch[],
  context: {
    readonly gameRules: GamePositionRules;
    readonly setups: readonly (OwnedRow & { readonly setup: string })[];
    readonly hands: readonly (OwnedRow & { readonly hand: string })[];
  }
): GameHistoryRecord[] {
  return matches
    .filter(
      (g) => context.gameRules.recognizes(g.fen) && g.outcome !== 'ongoing'
    )
    .map((g) => ({
      id: g.id,
      position: g.fen,
      participants: multiplayerSides(g).map((side) => ({
        side,
        person: multiplayerOwner(g, side),
        remainingMs: bothHaveMoved(g) ? g[`${side}_ms`] : undefined,
        rating: g[`${side}_rating`],
        ratingChange: g[`${side}_rating_diff`],
        bot: false,
        local: false,
      })),
      ...matchedResult(g),
      reason: g.reason ?? '',
      ...matchedMoves(g, context.gameRules),
      setup: context.setups.find((row) => row.game_id === g.id)?.setup ?? null,
      hand: context.hands.find((row) => row.game_id === g.id)?.hand ?? null,
      endedAt: g.updated_at ?? null,
      startedAt: g.created_at ?? null,
      ratingPool: matchChoiceOf(g.time_control)?.ratingPool,
      matched: true,
      untimed: matchChoiceOf(g.time_control)?.clock === null,
      pgn: g.pgn,
      timeControl: timeControlOf(g.time_control),
      clock: timeControlOf(g.time_control)?.id.split('/').at(-1),
    }));
}

function sessionClock(game: GameSession) {
  if (game.minutes === 0) return { untimed: true, timeControl: null };
  return {
    untimed: false,
    timeControl: {
      minutes: game.minutes,
      incrementSeconds: game.increment,
      daysPerMove: 0,
    },
    clock: `${game.minutes}+${game.increment}`,
  };
}

function customRecords(
  sessions: GameSessions,
  context: {
    readonly setups: ReturnType<typeof GameSessionSetupsAttr.from>;
    readonly hands: ReturnType<typeof GameSessionHandsAttr.from>;
    readonly times: ReturnType<typeof GameSessionTimesAttr.from>;
    readonly gameRules: GamePositionRules;
    readonly myId: string;
  }
): GameHistoryRecord[] {
  return [
    ...sessions.history,
    ...(sessions.current === null ? [] : [sessions.current]),
  ]
    .filter(
      (g) =>
        context.gameRules.recognizes(g.fen) &&
        (g.status === 'completed' || g.status === 'cancelled')
    )
    .map((g) => ({
      id: g.id,
      position: g.fen,
      participants: g.sides.map((side) => ({
        side,
        person: g[side].person,
        remainingMs: g.remaining[side],
        bot: g[side].kind === 'bot',
        local: g[side].kind === 'local',
      })),
      ...customResult(g),
      reason: g.outcomeReason || g.outcome,
      moves: isTurnRules(context.gameRules)
        ? context.gameRules.moves(
            g.fen,
            '',
            g.moves.map((move) => move.uci)
          )
        : [],
      setup: ownGameSessionSetup(
        GameSessionSetupsAttr(context.setups),
        g,
        context.myId
      ),
      hand: ownGameSessionHand(
        GameSessionHandsAttr(context.hands),
        g,
        context.myId
      ),
      endedAt: g.endedAt === null ? null : new Date(g.endedAt).toISOString(),
      matched: false,
      rewound: g.rewound,
      hadStandIn: g.hadStandIn,
      actions: g.moves.map((move) => move.uci),
      turnTimes: g.minutes > 0 ? context.times[g.id] : undefined,
      ...sessionClock(g),
    }));
}

function customResult(
  game: GameSession
): Pick<GameHistoryRecord, 'result' | 'winners'> {
  if (game.status === 'cancelled') return { result: 'aborted', winners: [] };
  const winners = gameSessionWinners(game);
  return game.outcome === 'draw' || winners.length === 0
    ? { result: 'draw', winners: game.sides }
    : { result: 'won', winners };
}

function matchedResult(
  game: MultiplayerGame
): Pick<GameHistoryRecord, 'result' | 'winners'> {
  if (game.outcome === 'aborted') return { result: 'aborted', winners: [] };
  if (game.outcome === 'draw')
    return { result: 'draw', winners: multiplayerSides(game) };
  return game.outcome === 'ongoing'
    ? { result: 'aborted', winners: [] }
    : { result: 'won', winners: [game.outcome] };
}
