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
  readonly gates?: PromiseWithResolvers<undefined>[];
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

async function handleFindCall(ctx: RaceContext, args: unknown): Promise<void> {
  if (ctx.rawSearch()?.standing === 'waiting')
    throw new Error('You are already looking for an opponent.');
  const gate = ctx.options.gates?.shift();
  if (gate !== undefined) await gate.promise;
  if (ctx.options.failFind === true) throw new Error('Pool paused');
  if (
    typeof args !== 'object' ||
    args === null ||
    !('requestId' in args) ||
    typeof args.requestId !== 'string'
  )
    throw new Error('Missing Find request ID');
  const id = opponentSearchId('alice', args.requestId);
  if (ctx.options.matchOnFind === true) {
    ctx.state.search = searchRow(id, 'matched');
    ctx.setRawGame(makeGame({ id: 'matched-1', outcome: 'ongoing' }));
    return;
  }
  ctx.state.search = searchRow(id, 'waiting', readTimeControl(args));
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
      withdrawPending: (pendingFind: string, searchId: string) => {
        state.calls.push('stopFindingChessOpponent');
        if (opponentSearchId('alice', pendingFind) !== searchId)
          return Promise.reject(new Error('Invalid withdrawal target'));
        try {
          lostResponse.beforeWithdrawal?.();
        } catch (error) {
          return Promise.reject(
            error instanceof Error ? error : new Error(String(error))
          );
        }
        if (
          state.search?.search_id === searchId &&
          state.search.standing === 'waiting'
        )
          state.search = { ...state.search, standing: 'ended' };
        return Promise.resolve();
      },
    }),
  };
}

function buildRaceCommands(
  ctx: RaceContext,
  options: RaceOptions,
  optimistic: ReturnType<typeof createOptimisticMatchmaking>
): OptimisticCommandPort {
  let reqSeq = 0;
  return {
    ...raceTransport(ctx),
    spaceId: () => 'space-1',
    requestId: () => `req-${++reqSeq}`,
    online: () => true,
    now: () => 5_000,
    refresh: () => {
      ctx.syncLocal();
      return Promise.resolve();
    },
    clearError: options.clearError,
    optimistic,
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
    const syncLocal = (): void => {
      setRawSearch(state.search);
      flush();
    };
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
    const ctx: RaceContext = {
      state,
      options,
      rawSearch,
      setRawGame,
      syncLocal,
    };
    const reads: OptimisticReadPort = {
      myId: () => 'alice',
      rawGame,
      rawSearch,
    };
    const commands = buildRaceCommands(ctx, options, optimistic);
    return {
      reads,
      commands,
      optimistic,
      calls: state.calls,
      begin: (requestId: string, timeControl: string) =>
        runOptimisticBegin(reads, commands, { requestId, timeControl }),
      syncLocal,
      receive: (row: OptimisticSearchRow) => receive(ctx, row),
      search: () =>
        applyOptimisticSearch(rawSearch(), rawGame(), optimistic.search()),
      game: () => rawGame(),
      dispose,
    };
  });
}
