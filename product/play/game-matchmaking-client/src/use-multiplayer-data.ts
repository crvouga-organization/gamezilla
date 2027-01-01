import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import sql, { idents } from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import { useLiveSocket } from '@product/app-env-client/server-need';
import { useMyId } from '@product/auth-client/use-current-user';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  isFinished,
  MULTIPLAYER_GAME_COLUMNS,
} from '@product/game-matchmaking-shared/game-state';
import type { MatchRoomGame } from '@product/game-matchmaking-shared/match-room';
import { computerPlays } from '@product/game-matchmaking-shared/match-turn-limit';
import { multiplayerSideOf } from '@product/game-matchmaking-shared/multiplayer-roster';
import { isDailyTimeControl } from '@product/game-matchmaking-shared/time-control';
import { createServerTimedValue } from '@product/game-session-client/server-time';
import { REACTION_POLICY } from '@product/game-session-shared/simulation-match-input';
import {
  useCan,
  useMatchedGameAllowance,
} from '@product/permissions-client/use-can';
import { begunGamesSql } from '@product/permissions-shared/matched-game-allowance';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useOptionalLocalSoloSpaces } from '@product/spaces-client/local-solo-spaces';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import { useShownInMode } from '@product/spaces-client/use-mode-visit';
import { useSpaceCan } from '@product/spaces-client/use-space-can';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import {
  awaitsMatchRoom,
  lastShownInRoom,
  matchingMultiplayerRoomGame,
  matchRoomToOpen,
  withRoom,
} from './multiplayer-room-game';
import {
  applyOptimisticGame,
  applyOptimisticSearch,
  isOptimisticGameSettled,
  isOptimisticSearchSettled,
  type OptimisticMatchmaking,
} from './optimistic-matchmaking';
import { useCurrentSearch } from './use-current-search';
import { useMatchRoom } from './use-match-room';
import { usePairedGameNavigation } from './use-paired-game-navigation';
import { useWatchedMatch } from './use-watched-match';

export type MultiplayerSearchRow = {
  readonly search_id: string;
  readonly space_id?: string | null;
  readonly match_id?: string | null;
  readonly standing: string;
  readonly time_control: string | null;
  readonly stakes?: string | null;
  readonly joined_at_ms: number | null;
  readonly lease_until_ms?: number | null;
};

export type MultiplayerRatingRow = {
  readonly speed: string;
  readonly rating: number;
  readonly games: number;
  readonly casual_games?: number | null;
};

const GAME_COLUMNS = idents(
  MULTIPLAYER_GAME_COLUMNS.map((column) => `g.${column}`)
);

function useMatchHost(spaceId: Accessor<string | null | undefined>) {
  const spaces = createQuery(
    () =>
      sql<{
        host_member_id: string;
      }>`SELECT host_member_id FROM spaces WHERE id = ${spaceId() ?? ''} AND deleted_at IS NULL AND (stopped_at IS NULL AND ended_at IS NULL)`
  );
  return spaces;
}

export function useMultiplayerStandalone(
  spaceId: Accessor<string | null | undefined>
): {
  readonly standalone: Accessor<boolean>;
  readonly ready: Accessor<boolean>;
} {
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const ready = () => {
    const id = spaceId();
    if (!id || localSoloSpaces === null) return true;
    return localSoloSpaces.ready();
  };
  const standalone = () => {
    const id = spaceId();
    if (!id) return true;
    return (
      localSoloSpaces !== null &&
      localSoloSpaces.ready() &&
      localSoloSpaces.isLocal(id)
    );
  };
  return { standalone, ready };
}

export function useMultiplayerScopeQueries(
  myId: Accessor<string>,
  spaceId: Accessor<string | null | undefined>,
  standalone: Accessor<boolean> = () => false
) {
  return {
    spaces: useMatchHost(spaceId),
    ...useMatchRows(myId, spaceId, standalone),
  };
}

function useMatchRows(
  myId: Accessor<string>,
  spaceId: Accessor<string | null | undefined>,
  standalone: Accessor<boolean>
) {
  const games = createQuery(() =>
    standalone()
      ? sql<MultiplayerGame>`SELECT ${GAME_COLUMNS} FROM chess_multiplayer_games AS g
    JOIN chess_multiplayer_players AS p ON p.game_id = g.id
    WHERE p.owner_id = ${myId()} AND p.deleted_at IS NULL AND g.deleted_at IS NULL`
      : sql<MultiplayerGame>`SELECT ${GAME_COLUMNS} FROM chess_multiplayer_games AS g
    JOIN chess_multiplayer_players AS p ON p.game_id = g.id
    JOIN spaces AS s ON s.host_member_id = p.owner_id
    WHERE s.id = ${spaceId() ?? ''} AND s.deleted_at IS NULL AND (s.stopped_at IS NULL AND s.ended_at IS NULL)
      AND p.deleted_at IS NULL AND g.deleted_at IS NULL`
  );
  const searches = createQuery(() =>
    standalone()
      ? sql<MultiplayerSearchRow>`
    SELECT c.search_id, c.space_id, c.match_id, c.standing, c.time_control, c.stakes, c.joined_at_ms, c.lease_until_ms
    FROM chess_opponent_searches AS c
    WHERE c.owner_id = ${myId()} AND c.deleted_at IS NULL`
      : sql<MultiplayerSearchRow>`
    SELECT c.search_id, c.space_id, c.match_id, c.standing, c.time_control, c.stakes, c.joined_at_ms, c.lease_until_ms
    FROM chess_opponent_searches AS c
    JOIN spaces AS s ON s.host_member_id = c.owner_id
    WHERE s.id = ${spaceId() ?? ''} AND s.deleted_at IS NULL AND (s.stopped_at IS NULL AND s.ended_at IS NULL)
      AND (c.space_id = s.id OR c.standing <> 'waiting') AND c.deleted_at IS NULL`
  );
  const ratings = createQuery(
    () => sql<MultiplayerRatingRow>`SELECT speed, rating, games, casual_games FROM chess_multiplayer_ratings
    WHERE owner_id = ${myId()} AND deleted_at IS NULL`
  );
  return { games, searches, ratings };
}

export function useMultiplayerSpaceWarming() {
  const spaceId = useSpaceRoomSessionId();
  const { standalone } = useMultiplayerStandalone(spaceId);
  const { games, searches } = useMatchRows(useMyId(), spaceId, standalone);
  const personal = () => Boolean(spaceId()) && standalone();
  const waitingUntil = createServerTimedValue(
    (now) => {
      const search = personal() ? searches.rows()[0] : undefined;
      const until = search?.lease_until_ms ?? 0;
      return search?.standing === 'waiting' && until > now ? until : null;
    },
    (until) => until
  );
  const liveMatch = (game: MultiplayerGame) =>
    game.outcome === 'ongoing' && !isDailyTimeControl(game.time_control);
  useLiveSocket(
    'return-to-game',
    () =>
      personal() && (waitingUntil() !== null || games.rows().some(liveMatch))
  );
  useMatchedGameToday();
  return { boards: games.rows, standalone };
}

export function useMultiplayerHost() {
  const myId = useMyId();
  const spaceId = useSpaceRoomSessionId();
  const sync = useSyncEngineInstance();
  const spaces = useMatchHost(spaceId);
  useSpaceSubscription(spaceId, sync);
  return () =>
    !spaces.isLoading() && spaces.rows()[0]?.host_member_id === myId();
}

function useSpaceSubscription(
  spaceId: Accessor<string | null | undefined>,
  sync: ReturnType<typeof useSyncEngineInstance>
): void {
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const canWatch = useSpaceCan(
    () => spaceId() ?? '',
    PERMISSION.gameMultiplayerWatch
  );
  createSteadyEffect(
    () => {
      const id = spaceId();
      if (!canWatch() || !id) return null;
      if (
        localSoloSpaces !== null &&
        (!localSoloSpaces.ready() || localSoloSpaces.isLocal(id))
      ) {
        return null;
      }
      return id;
    },
    (id) => {
      if (!id) return;
      const held = sync.subscribeQueries([
        { name: 'chessMultiplayerSpace', params: { spaceId: id } },
      ]);
      return () => held.unsubscribe();
    }
  );
}

function useOwnGame(
  games: ReturnType<typeof useMultiplayerScopeQueries>['games'],
  gameId: () => string
): () => MultiplayerGame | null {
  const rules = useTurnGames();
  return () =>
    games
      .rows()
      .find((row) => findPositionRules(rules, row.fen)?.id === gameId()) ??
    null;
}

function useOptimisticReconcile(
  rawSearch: Accessor<MultiplayerSearchRow | null>,
  rawGame: Accessor<MultiplayerGame | null>,
  optimistic: OptimisticMatchmaking | undefined
): void {
  if (optimistic === undefined) return;
  createSteadyEffect(
    () => {
      const current = optimistic.search();
      return isOptimisticSearchSettled(rawSearch(), rawGame(), current)
        ? (current?.token ?? null)
        : null;
    },
    (token) => {
      if (token !== null) optimistic.settleSearch(token);
    }
  );
  createSteadyEffect(
    () => isOptimisticGameSettled(rawGame(), optimistic.game()),
    (settled) => {
      if (settled) optimistic.settleGame();
    }
  );
}

export function useShownMultiplayerGame(
  current: Accessor<MultiplayerGame | null>,
  following: (game: MultiplayerGame) => boolean
): Accessor<MultiplayerGame | null> {
  return useShownInMode(
    current,
    (game) => game.id,
    (game) => game.outcome !== 'ongoing',
    (game) => isFinished(game.outcome) && following(game)
  );
}

export function useUnmatchedSearch(
  search: Accessor<MultiplayerSearchRow | null>,
  game: Accessor<MultiplayerGame | null>,
  optimistic?: OptimisticMatchmaking
): Accessor<MultiplayerSearchRow | null> {
  const matched = createMemo<string | undefined>((previous) => {
    const row = search();
    if (row && game()?.outcome === 'ongoing') return row.search_id;
    return previous;
  });
  return () => {
    const consumed = matched();
    const row = applyOptimisticSearch(
      search(),
      game(),
      optimistic?.search() ?? null
    );
    return row?.standing === 'waiting' && row.search_id === consumed
      ? null
      : row;
  };
}

export function usePlayingRoom(
  game: Accessor<Pick<MultiplayerGame, 'id' | 'outcome'> | null>
) {
  const timers = useTimers();
  const [expired, expire] = createSignal<string>();
  const finished = createMemo(() => {
    const row = game();
    return row && isFinished(row.outcome) ? row.id : undefined;
  });
  const id = createMemo<string | undefined>((previous) =>
    previous && previous === finished() && expired() !== previous
      ? previous
      : matchRoomToOpen(game())
  );
  createSteadyEffect(
    () => (finished() === id() ? finished() : undefined),
    (ended) => {
      if (!ended) return;
      const timer = timers.setTimeout(
        () => expire(ended),
        REACTION_POLICY.signOffMs
      );
      return () => timers.clearTimeout(timer);
    }
  );
  return id;
}

function useStoredMatch(
  games: ReturnType<typeof useMultiplayerScopeQueries>['games'],
  gameId: () => string
) {
  const rules = useTurnGames();
  const ownGame = useOwnGame(games, gameId);
  const myId = useMyId();
  const watching = () => {
    const game = ownGame();
    return game !== null && multiplayerSideOf(game, myId()) === null;
  };
  const watched = useWatchedMatch(
    () => (watching() ? matchRoomToOpen(ownGame()) : undefined),
    useSpaceRoomSessionId()
  );
  const roomGame = useMatchRoom(
    usePlayingRoom(() => (watching() ? null : ownGame()))
  );
  const lastShown = createMemo<MatchRoomGame | null>((before = null) =>
    lastShownInRoom(roomGame.game(), before, ownGame()?.id)
  );
  const awaitingRoom = () =>
    watching()
      ? ownGame()?.outcome === 'ongoing' && watched() === undefined
      : awaitsMatchRoom(ownGame(), roomGame.opening(), rules);
  const rawGame = () => {
    const row = ownGame();
    if (row === null || awaitingRoom()) return null;
    if (watching()) {
      if (row.outcome !== 'ongoing') return row;
      const board = watched();
      if (!board || board.id !== row.id) return null;
      return board.revision >= row.revision ? board : row;
    }
    return withRoom(row, lastShown());
  };
  return { ownGame, roomGame, awaitingRoom, rawGame };
}

function useSeekPermission(
  spaceId: Accessor<string | null | undefined>,
  standalone: Accessor<boolean>
) {
  const spaceSeek = useSpaceCan(
    () => spaceId() ?? '',
    PERMISSION.matchmakingSeekForSpace
  );
  const canUse = useCan(PERMISSION.matchmakingUse);
  return () => (standalone() ? canUse() : spaceSeek());
}

function heldByPlayer(current: MultiplayerGame | null, player: string) {
  return current?.outcome === 'ongoing' && computerPlays(current, player)
    ? null
    : current;
}

export function useMultiplayerData(
  gameId: () => string,
  optimistic?: OptimisticMatchmaking
) {
  const myId = useMyId();
  const spaceId = useSpaceRoomSessionId();
  const sync = useSyncEngineInstance();
  const { standalone, ready: standaloneReady } =
    useMultiplayerStandalone(spaceId);
  const scope = useMultiplayerScopeQueries(myId, spaceId, standalone);
  const { searches, ratings, spaces, games } = scope;
  const seeksForSpace = useSeekPermission(spaceId, standalone);
  useSpaceSubscription(spaceId, sync);
  const match = useStoredMatch(games, gameId);
  const { ownGame, roomGame, awaitingRoom, rawGame } = match;
  const heldGame = () => heldByPlayer(rawGame(), myId());
  const rawSearch = useCurrentSearch(searches.rows);
  useOptimisticReconcile(rawSearch, rawGame, optimistic);
  const current = () =>
    applyOptimisticGame(rawGame(), optimistic?.game() ?? null);
  const game = useShownMultiplayerGame(
    current,
    (match) => !seeksForSpace() && multiplayerSideOf(match, myId()) === null
  );
  const search = useUnmatchedSearch(rawSearch, heldGame, optimistic);
  const data = {
    gameId,
    myId,
    spaceId,
    standalone,
    seeksForSpace,
    game,
    current,
    rawGame,
    stored: ownGame,
    room: roomGame.room,
    presence: roomGame.presence,
    execution: () =>
      matchingMultiplayerRoomGame(ownGame(), roomGame.game())?.execution,
    search,
    rawSearch,
    ratings: ratings.rows,
    participant: () => {
      const current = game();
      return current !== null && multiplayerSideOf(current, myId()) !== null;
    },
    scopeLoading: () =>
      !standaloneReady() ||
      (!standalone() && spaces.isLoading()) ||
      games.isLoading(),
    loading: () =>
      searches.isLoading() || ratings.isLoading() || awaitingRoom(),
  };
  usePairedGameNavigation(data, games.rows, optimistic);
  return data;
}

export type MultiplayerData = ReturnType<typeof useMultiplayerData>;

export function useMatchedGameToday() {
  const myId = useMyId();
  const begun = createQuery(() => begunGamesSql(myId()));
  const allowance = useMatchedGameAllowance(() =>
    begun.rows().map((row) => row.created_at)
  );
  const isLoading = () => begun.isLoading() || allowance.isLoading();
  return {
    decision: allowance.decision,
    left: () => (isLoading() ? null : allowance.left()),
    isLoading,
  };
}
