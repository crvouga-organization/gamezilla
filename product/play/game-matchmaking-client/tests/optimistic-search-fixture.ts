import {
  type OptimisticCommandPort,
  type OptimisticReadPort,
  runOptimisticBegin,
} from '@libs/game-matchmaking-client-ts/optimistic-commands';
import {
  applyOptimisticSearch,
  createOptimisticMatchmaking,
  isOptimisticSearchSettled,
  type OptimisticSearchRow,
} from '@libs/game-matchmaking-client-ts/optimistic-matchmaking';
import { opponentSearchId } from '@libs/game-matchmaking-search-shared-ts/search-config';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import type { PlayStakes } from '@libs/game-matchmaking-shared-ts/match-choice';
import { createEffect, createRoot, createSignal, flush } from 'solid-js';

function makeGame(overrides: Partial<MultiplayerGame> = {}): MultiplayerGame {
  return {
    id: 'game-1',
    white_id: 'alice',
    black_id: 'bob',
    red_id: null,
    blue_id: null,
    fen: 'turn:white:0',
    pgn: '',
    revision: 0,
    turn: 'alice',
    outcome: 'ongoing',
    reason: null,
    time_control: 'fixture/5+0',
    white_ms: 300_000,
    black_ms: 300_000,
    red_ms: null,
    blue_ms: null,
    clock_at_ms: 1_000,
    paused_at_ms: null,
    draw_offer_by: '',
    rematch_offer_by: '',
    draw_votes: null,
    rematch_votes: null,
    rematch_of: null,
    white_rating: '1500?',
    black_rating: '1500?',
    red_rating: null,
    blue_rating: null,
    white_rating_diff: null,
    black_rating_diff: null,
    red_rating_diff: null,
    blue_rating_diff: null,
    setup_ready: null,
    ...overrides,
  };
}

export function searchRow(
  id: string,
  standing: string,
  timeControl = 'fixture/5+0'
): OptimisticSearchRow {
  return {
    search_id: id,
    standing,
    time_control: timeControl,
    joined_at_ms: 5_000,
  };
}

function readTimeControl(args: unknown): string {
  if (
    typeof args === 'object' &&
    args !== null &&
    'timeControl' in args &&
    typeof args.timeControl === 'string'
  ) {
    return args.timeControl;
  }
  return 'fixture/5+0';
}

type RaceOptions = {
  readonly onSend?: (step: number) => void;
  readonly initialSearch?: OptimisticSearchRow | null;
  readonly clearError?: () => void;
  readonly gates?: PromiseWithResolvers<void>[];
  readonly failFind?: boolean;
  readonly matchOnFind?: boolean;
  readonly syncOnFind?: boolean;
  readonly lostResponse?: {
    readonly committed: () => void;
    readonly beforeWithdrawal?: () => void;
  };
};

type RaceServerState = {
  search: OptimisticSearchRow | null;
  readonly calls: string[];
};

type RaceContext = {
  readonly state: RaceServerState;
  readonly options: RaceOptions;
  readonly rawSearch: () => OptimisticSearchRow | null;
  readonly setRawGame: (game: MultiplayerGame | null) => void;
  readonly syncLocal: () => void;
};

function readRequestId(args: unknown): string {
  if (
    typeof args !== 'object' ||
    args === null ||
    !('requestId' in args) ||
    typeof args.requestId !== 'string'
  )
    throw new Error('Missing Find request ID');
  return args.requestId;
}

function readStakes(args: unknown): Pick<OptimisticSearchRow, 'stakes'> {
  return typeof args === 'object' &&
    args !== null &&
    'stakes' in args &&
    typeof args.stakes === 'string'
    ? { stakes: args.stakes }
    : {};
}

async function handleFindCall(ctx: RaceContext, args: unknown): Promise<void> {
  if (ctx.rawSearch()?.standing === 'waiting')
    throw new Error('You are already looking for an opponent.');
  const gate = ctx.options.gates?.shift();
  if (gate !== undefined) await gate.promise;
  if (ctx.options.failFind === true) throw new Error('Pool paused');
  const id = opponentSearchId('alice', readRequestId(args));
  if (ctx.options.matchOnFind === true) {
    ctx.state.search = searchRow(id, 'matched');
    ctx.setRawGame(makeGame({ id: 'matched-1', outcome: 'ongoing' }));
    return;
  }
  ctx.state.search = {
    ...searchRow(id, 'waiting', readTimeControl(args)),
    ...readStakes(args),
  };
  if (ctx.options.syncOnFind === true) ctx.syncLocal();
}

async function handleStopCall(ctx: RaceContext): Promise<void> {
  if (ctx.rawSearch()?.standing !== 'waiting')
    throw new Error('You have no opponent search to stop.');
  const gate = ctx.options.gates?.shift();
  if (gate !== undefined) await gate.promise;
  ctx.state.search = ctx.state.search
    ? { ...ctx.state.search, standing: 'ended' }
    : null;
}

function attachReconcile(
  rawSearch: () => OptimisticSearchRow | null,
  rawGame: () => MultiplayerGame | null,
  optimistic: ReturnType<typeof createOptimisticMatchmaking>
): void {
  createEffect(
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
}

function receive(ctx: RaceContext, row: OptimisticSearchRow) {
  ctx.state.search = row;
  if (row.match_id) ctx.setRawGame(makeGame({ id: row.match_id }));
  ctx.syncLocal();
}

function raceTransport(
  ctx: RaceContext
): Pick<OptimisticCommandPort, 'send' | 'withdrawPending'> {
  const { state, options } = ctx;
  const { lostResponse } = options;
  return {
    send: async (mutation, args, retryWhile) => {
      state.calls.push(mutation.name);
      options.onSend?.(state.calls.length);
      if (mutation.name !== 'findChessOpponent') return handleStopCall(ctx);
      await handleFindCall(ctx, args);
      if (lostResponse && state.calls.length === 1) {
        if (!retryWhile) throw new Error('Missing Find retry signal');
        lostResponse.committed();
        if (!retryWhile.aborted)
          await new Promise<void>((resolve) =>
            retryWhile.addEventListener('abort', () => resolve(), {
              once: true,
            })
          );
        throw new Error('Retry cancelled.');
      }
    },
    ...(lostResponse && {
      withdrawPending: async (pendingFind: string, searchId: string) => {
        state.calls.push('stopFindingChessOpponent');
        if (opponentSearchId('alice', pendingFind) !== searchId)
          throw new Error('Invalid withdrawal target');
        lostResponse.beforeWithdrawal?.();
        if (
          state.search?.search_id === searchId &&
          state.search.standing === 'waiting'
        )
          state.search = { ...state.search, standing: 'ended' };
      },
    }),
  };
}

export function createRaceHarness(options: RaceOptions) {
  return createRoot((dispose) => {
    const state: RaceServerState = {
      search: options.initialSearch ?? null,
      calls: [],
    };
    const [rawGame, setRawGame] = createSignal<MultiplayerGame | null>(null);
    const [rawSearch, setRawSearch] = createSignal(state.search);
    const optimistic = createOptimisticMatchmaking();
    attachReconcile(rawSearch, rawGame, optimistic);
    const syncLocal = (): void => {
      setRawSearch(state.search);
      flush();
    };
    const ctx: RaceContext = {
      state,
      options,
      rawSearch,
      setRawGame,
      syncLocal,
    };
    let reqSeq = 0;
    const reads: OptimisticReadPort = {
      myId: () => 'alice',
      rawGame,
      rawSearch,
    };
    const commands: OptimisticCommandPort = {
      ...raceTransport(ctx),
      spaceId: () => 'space-1',
      requestId: () => `req-${++reqSeq}`,
      online: () => true,
      now: () => 5_000,
      refresh: async () => syncLocal(),
      clearError: options.clearError,
      optimistic,
    };
    return {
      reads,
      commands,
      optimistic,
      calls: state.calls,
      begin: (requestId: string, timeControl: string, stakes?: PlayStakes) =>
        runOptimisticBegin(reads, commands, {
          requestId,
          timeControl,
          stakes,
        }),
      syncLocal,
      receive: (row: OptimisticSearchRow) => receive(ctx, row),
      search: () =>
        applyOptimisticSearch(rawSearch(), rawGame(), optimistic.search()),
      game: () => rawGame(),
      dispose,
    };
  });
}
