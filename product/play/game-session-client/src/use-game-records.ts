import sql, { type Sql } from '@platform/sql-shared/sql';
import {
  createQuery,
  type QueryResult,
} from '@platform/sync-engine-client/create-query';
import type {
  GameRecordMetadata,
  GameSide,
  RecordedMove,
} from '@platform/turn-game-shared/game-rules';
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
import { sameEntries, sameItems } from './history-identity';
import { type HistoryReplay, useHistoryReplays } from './history-replays';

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

function finishedSessions({ current, history }: GameSessions) {
  const sessions = current ? [...history, current] : history;
  return sessions.filter(finished);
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

function localRecord(
  replay: HistoryReplay<GameSession>,
  data: Pick<
    GameHistoryRecord,
    'setup' | 'hand' | 'privateChoices' | 'turnTimes'
  >
): GameHistoryRecord {
  const g = replay.game;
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
    ...data,
    endedAt: g.endedAt === null ? null : new Date(g.endedAt).toISOString(),
    matched: false,
    rewound: g.rewound,
    hadStandIn: g.hadStandIn,
    actions: replay.actions,
    ...sessionClock(g),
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
  const cache = new WeakMap<
    HistoryReplay<GameSession>,
    {
      owner: string;
      choices: ReturnType<typeof localHands>[string]['choices'];
      record: GameHistoryRecord;
    }
  >();
  function seatData(g: GameSession) {
    const owner = myId();
    const own = gameSessionPersonSide(g, owner);
    const hands = localHands();
    const setup = own === null ? null : (localSetups()[g.id]?.[own] ?? null);
    const hand = own === null ? null : (hands[g.id]?.hands[own] ?? null);
    return { owner, hands, setup, hand };
  }
  function spaceRecord(
    replay: HistoryReplay<GameSession>
  ): GameHistoryRecord | undefined {
    const g = replay.game;
    if (!finished(g)) return;
    const { owner, hands, setup, hand } = seatData(g);
    const choices = hands[g.id]?.choices;
    const turnTimes = g.minutes > 0 ? times()[g.id] : undefined;
    const previous = cache.get(replay);
    if (
      previous?.owner === owner &&
      previous.record.hand === hand &&
      previous.record.setup === setup &&
      sameEntries(previous.choices, choices) &&
      sameEntries(previous.record.turnTimes, turnTimes)
    )
      return previous.record;
    const record = localRecord(replay, {
      setup,
      hand,
      turnTimes,
      privateChoices: ownPrivateChoices(hands, g, owner),
    });
    cache.set(replay, { owner, choices, record });
    return record;
  }
  return {
    myId,
    rules,
    space: { bookmarks, spaceGames, spaceRecord },
  };
}

export function useTournamentRecords(gameId: () => string) {
  return useSpaceRecords(gameId).space;
}

function localRecords(
  replays: ReadonlyMap<string, HistoryReplay<GameSession>>,
  project: ReturnType<typeof useTournamentRecords>['spaceRecord']
) {
  const records: GameHistoryRecord[] = [];
  for (const replay of replays.values()) {
    const record = project(replay);
    if (record) records.push(record);
  }
  return records.reverse();
}

export function useGameRecords(gameId: () => string) {
  const { myId, rules, space } = useSpaceRecords(gameId);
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
  const selected = () => rules.byId(gameId());
  const local = useHistoryReplays(
    () => finishedSessions(space.spaceGames()),
    selected
  );
  const owned = createMemo(
    () => localRecords(local.replays(), space.spaceRecord),
    { equals: sameItems }
  );
  const matched = useHistoryReplays(matches.rows, selected);
  const project = matchedRecords();
  const remote = createMemo(
    () => project(matched.replays(), myId(), ownSetups(), ownHands()),
    { equals: sameItems }
  );
  const dates = new WeakMap<GameHistoryRecord, Dated<GameHistoryRecord>>();
  const records = createMemo(
    () => {
      const all = [...owned(), ...remote()];
      return sortByDate(
        bookmarks.active() ? all.filter(bookmarks.has) : all,
        dates
      );
    },
    { equals: sameItems }
  );
  const isLoading = createMemo(
    () =>
      matches.isLoading() ||
      loadingPrivate() ||
      local.loading() ||
      matched.loading()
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
  return sortByDate(records);
}

type Dated<T> = { record: T; time: number };

function sortByDate<T extends { readonly endedAt: string | null }>(
  records: T[],
  cache?: WeakMap<T, Dated<T>>
) {
  let ordered = true;
  let previous = Number.POSITIVE_INFINITY;
  const dated = records.map((record) => {
    let item = cache?.get(record);
    if (!item) {
      const time = Date.parse(record.endedAt ?? '');
      item = {
        record,
        time: Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY,
      };
      cache?.set(record, item);
    }
    if (item.time > previous) ordered = false;
    previous = item.time;
    return item;
  });
  if (ordered) return records;
  dated.sort((a, b) => b.time - a.time);
  for (const [index, item] of dated.entries()) records[index] = item.record;
  return records;
}

export function matchedResult(
  game: Pick<MultiplayerGame, 'outcome' | 'winners'>,
  sides: readonly GameSide[]
): Pick<GameHistoryRecord, 'result' | 'winners'> {
  if (game.outcome === 'aborted') return { result: 'aborted', winners: [] };
  if (matchDrawn(game)) return { result: 'draw', winners: sides };
  return { result: 'won', winners: matchWinners(game) };
}

function matchedRecords() {
  const cache = new WeakMap<
    HistoryReplay<FinishedMatch>,
    {
      owner: string;
      record: GameHistoryRecord;
    }
  >();
  return (
    matches: ReadonlyMap<string, HistoryReplay<FinishedMatch>>,
    owner: string,
    setups: ReadonlyMap<string, { setup: string }>,
    hands: ReadonlyMap<string, { hand: string }>
  ): GameHistoryRecord[] => {
    const records: GameHistoryRecord[] = [];
    for (const replay of matches.values()) {
      const setup = setups.get(replay.game.id)?.setup ?? null;
      const hand = hands.get(replay.game.id)?.hand ?? null;
      const previous = cache.get(replay);
      if (
        previous?.owner === owner &&
        previous.record.setup === setup &&
        previous.record.hand === hand
      ) {
        records.push(previous.record);
        continue;
      }
      const record = matchedRecord(replay, setup, hand);
      cache.set(replay, { owner, record });
      records.push(record);
    }
    return records;
  };
}

function matchedRecord(
  { game: g, moves, turnTimes }: HistoryReplay<FinishedMatch>,
  setup: string | null,
  hand: string | null
): GameHistoryRecord {
  const choice = matchChoiceOf(g.time_control);
  const sides = multiplayerSides(g);
  const started = bothHaveMoved(g);
  return {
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
    setup,
    hand,
    endedAt: g.updated_at ?? null,
    startedAt: g.created_at ?? null,
    ratingPool: choice?.ratingPool,
    matched: true,
    untimed: choice?.clock === null,
    pgn: g.pgn,
    timeControl: choice?.clock ?? null,
    clock: choice?.clock?.id.split('/').at(-1),
  };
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
