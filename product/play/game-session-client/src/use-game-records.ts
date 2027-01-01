import { createSteadyEffect } from '@platform/clock-client/steady';
import { createQuery } from '@platform/sync-engine-client/create-query';
import {
  type BotDifficulty,
  type GamePositionRules,
  type GameRecordMetadata,
  type GameSide,
  gameSides,
  type RecordedMove,
} from '@platform/turn-game-shared/game-rules';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  bothHaveMoved,
  isFinished,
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
import { matchResultFor } from '@product/game-matchmaking-shared/profile-match-standings';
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
import {
  useTurnGames,
  useTurnRules,
} from '@product/turn-game-client/turn-games-context';
import { createMemo, untrack } from 'solid-js';
import { useArchiveBookmarks } from './archive-bookmarks';
import type { GameType } from './history-filter';
import { sameEntries, sameItems } from './history-identity';
import {
  createFinishedMatches,
  type FinishedMatch,
} from './history-pagination';
import { type HistoryReplay, useHistoryReplays } from './history-replays';
import { useKeptSessions } from './use-kept-sessions';
import {
  type PrivateMatch,
  usePrivateMatchData,
} from './use-private-match-data';

export { finishedTurnTimes } from './history-replays';
export { createFinishedMatches };

export type GameHistoryRecord = {
  readonly fromFile?: true;
  readonly id: string;
  readonly spaceId?: string | undefined;
  readonly position: string;
  readonly participants: readonly {
    readonly side: GameSide;
    readonly person: string;
    readonly result?: ReturnType<typeof matchResultFor> | undefined;
    readonly remainingMs?: number | null | undefined;
    readonly rating?: string | null | undefined;
    readonly ratingChange?: number | null | undefined;
    readonly bot: boolean;
    readonly botLevel?: BotDifficulty;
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
  showBotLevels: boolean,
  data: Pick<
    GameHistoryRecord,
    'spaceId' | 'setup' | 'hand' | 'privateChoices' | 'turnTimes'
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
      ...(showBotLevels && g[side].kind === 'bot'
        ? { botLevel: g.difficulty[side] }
        : {}),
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
    replay: HistoryReplay<GameSession>,
    spaceId?: string
  ): GameHistoryRecord | undefined {
    const g = replay.game;
    if (!finished(g)) return;
    const { owner, hands, setup, hand } = seatData(g);
    const choices = hands[g.id]?.choices;
    const turnTimes = g.minutes > 0 ? times()[g.id] : undefined;
    const previous = cache.get(replay);
    if (
      previous?.owner === owner &&
      previous.record.spaceId === spaceId &&
      previous.record.hand === hand &&
      previous.record.setup === setup &&
      sameEntries(previous.choices, choices) &&
      sameEntries(previous.record.turnTimes, turnTimes)
    )
      return previous.record;
    const levels = rules.capability(gameId(), 'vs-bot')?.bots.difficulties;
    const record = localRecord(replay, (levels?.length ?? 0) > 1, {
      spaceId,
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
  elsewhere: ReadonlyMap<string, string>,
  project: ReturnType<typeof useTournamentRecords>['spaceRecord']
) {
  const records: GameHistoryRecord[] = [];
  for (const [id, replay] of replays) {
    const record = project(replay, elsewhere.get(id));
    if (record) records.push(record);
  }
  return records.reverse();
}

function withKeptSessions(
  here: readonly GameSession[],
  kept: ReturnType<ReturnType<typeof useKeptSessions>['rows']>
) {
  const shown = new Set(here.map((game) => game.id));
  const elsewhere = new Map<string, string>();
  const games: GameSession[] = [];
  for (const { spaceId, game } of kept) {
    if (game === null || shown.has(game.id)) continue;
    shown.add(game.id);
    elsewhere.set(game.id, spaceId);
    games.push(game);
  }
  return { elsewhere, games: [...games.reverse(), ...here] };
}

function sortedRecords(
  owned: () => readonly GameHistoryRecord[],
  remote: () => readonly GameHistoryRecord[],
  bookmarks?: ReturnType<typeof useSpaceRecords>['space']['bookmarks']
) {
  const dates = new WeakMap<GameHistoryRecord, Dated<GameHistoryRecord>>();
  return createMemo(
    () => {
      const all = [...owned(), ...remote()];
      return sortByDate(
        bookmarks?.active() ? all.filter(bookmarks.has) : all,
        dates
      );
    },
    { equals: sameItems }
  );
}

export function useDeviceGameRecords(gameId: () => string) {
  const local = useRecords(gameId, true);
  createSteadyEffect(
    () => !local.isLoading() && local.hasMore(),
    (more) => {
      if (more) untrack(local.loadMore);
    }
  );
  return local;
}
export function useGameRecords(gameId: () => string) {
  return useRecords(gameId, false);
}

function historyPages(
  matches: ReturnType<typeof createFinishedMatches>,
  kept: ReturnType<typeof useKeptSessions>,
  game: () => GamePositionRules
) {
  const mixedSeats = {
    hasMore: () => kept.hasMore() && gameSides(game()).length > 2,
    loadMore: kept.loadMore,
  };
  const sources = {
    all: [matches, kept],
    human: [matches, kept],
    rated: [matches],
    bots: [mixedSeats],
    local: [mixedSeats],
    takeback: [kept],
  };
  return {
    hasMore: (type: GameType = 'all') =>
      sources[type].some((source) => source.hasMore()),
    loadMore(type: GameType = 'all') {
      for (const source of sources[type]) {
        if (source.hasMore()) source.loadMore();
      }
    },
  };
}

function useRecords(gameId: () => string, deviceOnly: boolean) {
  const { myId, rules, space } = useSpaceRecords(gameId);
  const { bookmarks } = space;
  const matches = createFinishedMatches(
    myId,
    gameId,
    {
      namespace: () => rules.capability(gameId(), 'matchmaking')?.namespace,
      saved: deviceOnly ? () => null : bookmarks.matched,
    },
    createQuery
  );
  const selected = () => rules.byId(gameId());
  const catalogue = useTurnRules();
  const privateData = usePrivateMatchData(
    myId,
    deviceOnly ? () => [] : matches.rows
  );
  const kept = useKeptSessions(myId, gameId, deviceOnly);
  const sessions = createMemo(() =>
    withKeptSessions(finishedSessions(space.spaceGames()), kept.rows())
  );
  const local = useHistoryReplays(() => sessions().games, selected, catalogue);
  const owned = createMemo(
    () =>
      localRecords(local.replays(), sessions().elsewhere, space.spaceRecord),
    { equals: sameItems }
  );
  const matched = useHistoryReplays(matches.rows, selected, catalogue);
  const project = matchedRecords();
  const remote = createMemo(
    () => project(matched.replays(), myId(), privateData.byGame()),
    { equals: sameItems }
  );
  const records = sortedRecords(
    owned,
    remote,
    deviceOnly ? undefined : bookmarks
  );
  const isLoading = createMemo(
    () =>
      matches.isLoading() ||
      kept.isLoading() ||
      privateData.loading() ||
      local.loading() ||
      matched.loading()
  );
  const moreSessions = createMemo(
    () =>
      kept.hasMore() &&
      (!bookmarks.active() || bookmarks.hasUnloadedSessions(records()))
  );
  return {
    records,
    ...space,
    isLoading,
    ...historyPages(matches, { ...kept, hasMore: moreSessions }, selected),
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
    privateData: ReadonlyMap<string, PrivateMatch>
  ): GameHistoryRecord[] => {
    const records: GameHistoryRecord[] = [];
    for (const replay of matches.values()) {
      const secrets = privateData.get(replay.game.id);
      const setup = secrets?.setup ?? null;
      const hand = secrets?.hand ?? null;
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
    participants: sides.map((side) => {
      const person = multiplayerOwner(g, side);
      return {
        side,
        person,
        result:
          g.stand_ins && isFinished(g.outcome)
            ? matchResultFor(g, person)
            : undefined,
        remainingMs: started ? g[`${side}_ms`] : undefined,
        rating: g[`${side}_rating`],
        ratingChange: g[`${side}_rating_diff`],
        bot: false,
        local: false,
      };
    }),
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
