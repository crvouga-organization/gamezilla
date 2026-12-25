import sql, { type Sql } from '@platform/sql-shared/sql';
import {
  createQuery,
  type QueryResult,
} from '@platform/sync-engine-client/create-query';
import type {
  GamePositionRules,
  GameRecordMetadata,
  GameSide,
  RecordedMove,
} from '@platform/turn-game-shared/game-rules';
import { isTurnRules } from '@platform/turn-game-shared/game-rules';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  bothHaveMoved,
  type MultiplayerGame,
} from '@product/game-matchmaking-shared/game-state';
import { matchChoiceOf } from '@product/game-matchmaking-shared/match-choice';
import {
  matchDrawn,
  matchWinners,
} from '@product/game-matchmaking-shared/match-winners';
import {
  multiplayerOwner,
  multiplayerSides,
} from '@product/game-matchmaking-shared/multiplayer-roster';
import {
  GameSessionHandsAttr,
  ownPrivateChoices,
} from '@product/game-session-shared/game-session-hands';
import { gameSessionWinners } from '@product/game-session-shared/game-session-outcome';
import { GameSessionSetupsAttr } from '@product/game-session-shared/game-session-setup';
import {
  type GameSession,
  type GameSessions,
  GameSessionsAttr,
  gameSessionPersonSide,
} from '@product/game-session-shared/game-session-state';
import {
  GameSessionTimesAttr,
  type TurnTime,
} from '@product/game-session-shared/game-session-times';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import { useArchiveBookmarks } from './archive-bookmarks';

import { type HistoryReplay, historyReplays } from './history-replays';

export { finishedTurnTimes } from './history-replays';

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
  readonly privateChoices?: ReturnType<typeof ownPrivateChoices>;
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

function finished(game: GameSession) {
  return game.status === 'completed' || game.status === 'cancelled';
}

type FinishedMatch = MultiplayerGame & {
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
  return sql`AND id IN (SELECT saved.atom FROM json_each(${JSON.stringify(ids)}) AS saved)`;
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

function indexByGame<T extends { game_id: string }>(
  rows: Accessor<readonly T[]>
) {
  return createMemo(() => {
    const index = new Map<string, T>();
    for (const row of rows()) {
      if (!index.has(row.game_id)) index.set(row.game_id, row);
    }
    return index;
  });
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
  return {
    ownSetups: indexByGame(ownSetups.rows),
    ownHands: indexByGame(ownHands.rows),
    loadingPrivate: () => ownSetups.isLoading() || ownHands.isLoading(),
  };
}

function useFinishedSessions() {
  const local = useSpaceRoomSelector(GameSessionsAttr.from);
  return createMemo<GameSessions>(
    () => {
      const { history, current } = local();
      return {
        history,
        current: current && finished(current) ? current : null,
      };
    },
    {
      equals: (prev, next) =>
        prev.history === next.history && prev.current === next.current,
    }
  );
}

function localReplays() {
  const localMoves = new WeakMap<
    GameSession,
    {
      rules: GamePositionRules;
      actions: readonly string[];
      moves: readonly RecordedMove[];
    }
  >();
  return (g: GameSession, gameRules: GamePositionRules) => {
    let replay = localMoves.get(g);
    if (replay?.rules !== gameRules) {
      const actions = g.moves.map((move) => move.uci);
      const moves = isTurnRules(gameRules)
        ? gameRules.moves(g.fen, '', actions)
        : [];
      replay = { rules: gameRules, moves, actions };
      localMoves.set(g, replay);
    }
    return replay;
  };
}

function useSpaceRecords(gameId: () => string) {
  const myId = useMyId();
  const rules = useTurnGames();
  const spaceGames = useFinishedSessions();
  const localSetups = useSpaceRoomSelector(GameSessionSetupsAttr.from);
  const localHands = useSpaceRoomSelector(GameSessionHandsAttr.from);
  const times = useSpaceRoomSelector(GameSessionTimesAttr.from);
  const bookmarks = useArchiveBookmarks(myId, gameId);
  function privateData(g: GameSession) {
    const owner = myId();
    const own = gameSessionPersonSide(g, owner);
    const hands = localHands();
    return {
      setup: own === null ? null : (localSetups()[g.id]?.[own] ?? null),
      privateChoices: ownPrivateChoices(hands, g, owner),
      hand: own === null ? null : (hands[g.id]?.hands[own] ?? null),
    };
  }
  const replayFor = localReplays();
  function localRecord(
    g: GameSession,
    gameRules: GamePositionRules
  ): GameHistoryRecord | undefined {
    if (!finished(g) || !gameRules.recognizes(g.fen)) return;
    const replay = replayFor(g, gameRules);
    return {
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
      moves: replay.moves,
      ...privateData(g),
      endedAt: g.endedAt === null ? null : new Date(g.endedAt).toISOString(),
      matched: false,
      rewound: g.rewound,
      hadStandIn: g.hadStandIn,
      actions: replay.actions,
      turnTimes: g.minutes > 0 ? times()[g.id] : undefined,
      ...sessionClock(g),
    };
  }
  const spaceRecord = (game: GameSession) =>
    localRecord(game, rules.forPosition(game.fen));
  return {
    myId,
    rules,
    localRecord,
    space: { bookmarks, spaceGames, spaceRecord },
  };
}

export function useTournamentRecords(gameId: () => string) {
  return useSpaceRecords(gameId).space;
}

export function useGameRecords(gameId: () => string) {
  const { myId, rules, localRecord, space } = useSpaceRecords(gameId);
  const { bookmarks } = space;
  const { ownSetups, ownHands, loadingPrivate } = usePrivateMatchData(myId);
  const matches = createFinishedMatches(
    myId,
    gameId,
    {
      namespace: () => rules.capability(gameId(), 'matchmaking')?.namespace,
      saved: bookmarks.matched,
    },
    createQuery
  );
  const owned = createMemo(() => {
    const { current, history } = space.spaceGames();
    const gameRules = rules.byId(gameId());
    const sessions = current ? [...history, current] : history;
    return sessions
      .flatMap((game) => localRecord(game, gameRules) ?? [])
      .reverse();
  });
  const reconstruct = historyReplays<FinishedMatch>();
  const replays = createMemo(() =>
    reconstruct(matches.rows(), rules.byId(gameId()))
  );
  const remote = createMemo(() =>
    matchedRecords(replays(), ownSetups(), ownHands())
  );
  const records = createMemo(() => {
    const all = [...owned(), ...remote()];
    return newestFirst(bookmarks.active() ? all.filter(bookmarks.has) : all);
  });
  const isLoading = createMemo(() => matches.isLoading() || loadingPrivate());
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

export function matchedResult(
  game: Pick<MultiplayerGame, 'outcome' | 'winners'>,
  sides: readonly GameSide[]
): Pick<GameHistoryRecord, 'result' | 'winners'> {
  if (game.outcome === 'aborted') return { result: 'aborted', winners: [] };
  if (matchDrawn(game)) return { result: 'draw', winners: sides };
  return { result: 'won', winners: matchWinners(game) };
}

function matchedRecords(
  matches: ReadonlyMap<string, HistoryReplay<FinishedMatch>>,
  setups: ReadonlyMap<string, { setup: string }>,
  hands: ReadonlyMap<string, { hand: string }>
): GameHistoryRecord[] {
  const records: GameHistoryRecord[] = [];
  for (const { game: g, moves, turnTimes } of matches.values()) {
    const choice = matchChoiceOf(g.time_control);
    const sides = multiplayerSides(g);
    const started = bothHaveMoved(g);
    records.push({
      id: g.id,
      position: g.fen,
      participants: sides.map((side) => ({
        side,
        person: multiplayerOwner(g, side),
        remainingMs: started ? g[`${side}_ms`] : undefined,
        rating: g[`${side}_rating`],
        ratingChange: g[`${side}_rating_diff`],
        bot: false,
        local: false,
      })),
      ...matchedResult(g, sides),
      reason: g.reason ?? '',
      moves,
      turnTimes,
      setup: setups.get(g.id)?.setup ?? null,
      hand: hands.get(g.id)?.hand ?? null,
      endedAt: g.updated_at ?? null,
      startedAt: g.created_at ?? null,
      ratingPool: choice?.ratingPool,
      matched: true,
      untimed: choice?.clock === null,
      pgn: g.pgn,
      timeControl: choice?.clock ?? null,
      clock: choice?.clock?.id.split('/').at(-1),
    });
  }
  return records;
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

function customResult(
  game: GameSession
): Pick<GameHistoryRecord, 'result' | 'winners'> {
  if (game.status === 'cancelled') return { result: 'aborted', winners: [] };
  const winners = gameSessionWinners(game);
  return game.outcome === 'draw' || winners.length === 0
    ? { result: 'draw', winners: game.sides }
    : { result: 'won', winners };
}
