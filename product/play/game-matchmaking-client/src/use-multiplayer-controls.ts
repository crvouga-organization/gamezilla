import { useClock } from '@platform/clock-client/solid';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import {
  useSyncEngine,
  useSyncEngineInstance,
} from '@platform/sync-engine-client/sync-engine-context';
import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { useCreateCompactId } from '@platform/uuid-client/solid';
import { searchIntentId } from '@product/game-matchmaking-search-shared/search-config';
import { chooseMultiplayerSetupMutation } from '@product/game-matchmaking-shared/choose-multiplayer-setup-mutation';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  defaultMatchChoice,
  type PlayStakes,
} from '@product/game-matchmaking-shared/match-choice';
import { computerPlays } from '@product/game-matchmaking-shared/match-turn-limit';
import {
  claimDrawMutation,
  claimWinMutation,
  takeSeatBackMutation,
} from '@product/game-matchmaking-shared/multiplayer-absence-mutations';
import {
  acceptMultiplayerDrawMutation,
  declineMultiplayerDrawMutation,
  offerMultiplayerDrawMutation,
} from '@product/game-matchmaking-shared/multiplayer-draw-mutations';
import {
  acceptMultiplayerRematchMutation,
  declineMultiplayerRematchMutation,
  offerMultiplayerRematchMutation,
} from '@product/game-matchmaking-shared/multiplayer-rematch';
import { multiplayerSideOf } from '@product/game-matchmaking-shared/multiplayer-roster';
import {
  abortMultiplayerMutation,
  resignMultiplayerMutation,
} from '@product/game-matchmaking-shared/quit-match-mutations';
import { settleMultiplayerClockMutation } from '@product/game-matchmaking-shared/settle-multiplayer-clock-mutation';
import {
  GameSessionsAttr,
  gameSessionActiveParticipant,
} from '@product/game-session-shared/game-session-state';
import {
  useDecision,
  useUnfinishedGamesDecision,
} from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { unfinishedGamesOffer } from '@product/permissions-shared/unfinished-games-permission';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { createSignal } from 'solid-js';
import { createMultiplayerRefusals } from './multiplayer-refusals';
import {
  isMoveAnswered,
  type OptimisticCommandPort,
  runOptimisticBegin,
  runOptimisticMatchDecision,
  runOptimisticMove,
  runOptimisticNewOpponent,
  runOptimisticStop,
  sendWithGamePatch,
} from './optimistic-commands';
import type { OptimisticMatchmaking } from './optimistic-matchmaking';
import { sendFromThisDevice } from './send-from-this-device';
import { useConnectedSearch, useSearchLease } from './use-kept-search';
import { spaceArg, useMultiplayerControlCapture } from './use-match-room';
import type { MultiplayerData } from './use-multiplayer-data';
import { useMatchedGameToday } from './use-multiplayer-data';
import {
  startsOpponentSearch,
  useSearchAdmission,
} from './use-search-admission';
import {
  holdsBack,
  type UnfinishedGame,
  useUnfinishedGame,
} from './use-unfinished-game';

type GameCommandArgs = {
  readonly spaceId?: string | undefined;
  readonly gameId: string;
  readonly requestId: string;
};

type Refusals = ReturnType<typeof createMultiplayerRefusals>;

function createControlReader(deps: {
  readonly session: ReturnType<typeof useSpaceSessionStatus>;
  readonly captureControl: ReturnType<typeof useMultiplayerControlCapture>;
  readonly data: MultiplayerData;
  readonly sync: ReturnType<typeof useSyncEngine>;
}): NonNullable<OptimisticCommandPort['control']> {
  return async () => {
    if (deps.session?.readOnly)
      throw new Error('Use this device before changing the game.');
    const id = deps.data.standalone() ? undefined : deps.data.spaceId();
    return deps.captureControl(
      spaceArg(id ?? undefined),
      deps.sync.status().online
    );
  };
}

function createCommandSender(
  deps: {
    readonly client: ReturnType<typeof useMutationClient>;
    readonly admission: ReturnType<typeof useSearchAdmission>;
    readonly session: ReturnType<typeof useSpaceSessionStatus>;
    readonly captureControl: ReturnType<typeof useMultiplayerControlCapture>;
    readonly sync: ReturnType<typeof useSyncEngine>;
  },
  data: MultiplayerData,
  refusals: Refusals,
  origin?: string
): OptimisticCommandPort['send'] {
  return async (mutation, args, retryWhile) => {
    if (deps.session?.readOnly)
      throw new Error('Use this device before changing the game.');
    const gameId = origin ?? data.gameId();
    const controlled = await deps.captureControl(
      args,
      deps.sync.status().online
    );
    if (retryWhile?.aborted) throw new Error('Search interrupted.');
    const result = startsOpponentSearch(mutation.name)
      ? await deps.admission.find(controlled, retryWhile)
      : await sendFromThisDevice(deps.client, mutation, controlled, retryWhile);
    if (!result.ok && result.failures[0]?.code === 'RETRY_WITHDRAWN') {
      await deps.sync.refreshQueries('changed');
      throw new Error('Retry cancelled.');
    }
    if (
      !result.ok &&
      result.failures[0]?.code === 'limit_reached' &&
      startsOpponentSearch(mutation.name)
    ) {
      deps.sync
        .subscribeQuery('chessMultiplayerSession', {}, { asksAgain: true })
        .unsubscribe();
    }
    await refusals.accept(result, gameId);
  };
}

function useCommands(
  data: MultiplayerData,
  refusals: Refusals,
  optimistic: OptimisticMatchmaking | undefined
) {
  const client = useMutationClient();
  const createId = useCreateCompactId();
  const sync = useSyncEngine();
  const clock = useClock();
  const session = useSpaceSessionStatus();
  const captureControl = useMultiplayerControlCapture(data);
  const admission = useSearchAdmission();
  const control = createControlReader({ session, captureControl, data, sync });
  const now = () => clock.now() + sync.getStatus().serverAheadMs;
  const nextSearch = () => searchIntentId(now(), createId());
  const commandsFor = (origin?: string): OptimisticCommandPort => {
    const send = createCommandSender(
      { client, session, captureControl, sync, admission },
      data,
      refusals,
      origin
    );
    return {
      send,
      withdrawPending: admission.withdrawPending,
      spaceId: () =>
        data.standalone() ? undefined : (data.spaceId() ?? undefined),
      requestId: origin === undefined ? createId : nextSearch,
      online: () => sync.status().online,
      now,
      refresh: () => sync.refreshQueries('changed'),
      clearError: () => {
        if (origin !== undefined && origin !== data.gameId()) return;
        refusals.clearError();
        refusals.clearDenial();
      },
      reportRefusal: (message, gameId) => refusals.reportError(message, gameId),
      control,
      room: data.room,
      optimistic,
    };
  };
  return {
    ...commandsFor(),
    nextSearch,
    forSearch: () => commandsFor(data.gameId()),
  };
}

function useMoves(data: MultiplayerData, commands: OptimisticCommandPort) {
  const session = useSpaceSessionStatus();
  const cues = useGameCuePort();
  const rules = useTurnGames();
  const [boardSync, setBoardSync] = createSignal(0);
  const [sent, setSent] = createSignal<MultiplayerGame | null>(null);
  const moving = () => {
    const from = sent();
    return from !== null && !isMoveAnswered(from, data.rawGame());
  };
  const play = async (uci: string) => {
    const from = data.rawGame();
    if (session?.readOnly || from === null || moving()) return;
    setSent(from);
    try {
      const outcome = await runOptimisticMove(data, commands, rules, uci);
      if (!outcome.ok) cues.play('refused');
      if (!outcome.ok || !outcome.optimisticApplied) setBoardSync((n) => n + 1);
    } finally {
      setSent((latest) => (latest === from ? null : latest));
    }
  };
  return { play, boardSync, moving };
}

function useUnfinishedGamesGate(data: MultiplayerData) {
  const gameSessions = useSpaceRoomSelector(GameSessionsAttr.from);
  const { game: unfinished, isLoading } = useUnfinishedGame();
  const playing = () => {
    const game = data.game();
    return game?.outcome === 'ongoing' && !computerPlays(game, data.myId());
  };
  const unfinishedDecision = useUnfinishedGamesDecision(() => ({
    multiplayer:
      playing() || (unfinished()?.kind === 'matched' && holdsBack(unfinished()))
        ? 1
        : 0,
    gameSessions:
      gameSessionActiveParticipant(gameSessions(), data.myId()) ||
      unfinished()?.kind === 'custom'
        ? 1
        : 0,
  }));
  return {
    decision: unfinishedDecision,
    isLoading,
    returnInstead: (): UnfinishedGame | null =>
      unfinishedGamesOffer(unfinishedDecision()) === 'seek an opponent'
        ? null
        : unfinished(),
  };
}

type SearchGate = {
  readonly beginDecision: ReturnType<typeof useDecision>;
  readonly unfinished: ReturnType<typeof useUnfinishedGamesGate>;
  readonly allowance: ReturnType<typeof useMatchedGameToday>;
};

function canBeginSearch(gate: SearchGate, refusals: Refusals) {
  const { beginDecision, unfinished, allowance } = gate;
  if (unfinished.isLoading()) return false;
  const decisions = allowance.isLoading()
    ? [beginDecision(), unfinished.decision()]
    : [beginDecision(), unfinished.decision(), allowance.decision()];
  const decision = decisions.find((next) => !next.allowed);
  if (decision !== undefined) {
    refusals.clearError();
    refusals.setDenial(decision);
    return false;
  }
  return true;
}

function useSearchCommands(
  data: MultiplayerData,
  commands: ReturnType<typeof useCommands>,
  refusals: Refusals,
  gate: SearchGate
) {
  const rules = useTurnGames();
  const connected = useConnectedSearch();
  const [quickSearch, setQuickSearch] = createSignal(false);
  const searchAt = async (
    qualified: string,
    stakes: PlayStakes,
    quick = false
  ) => {
    if (!canBeginSearch(gate, refusals)) return;
    setQuickSearch(quick);
    await refusals.search(
      'begin',
      () =>
        connected((retries) =>
          runOptimisticBegin(data, commands.forSearch(), {
            timeControl: qualified,
            retries,
            stakes,
            requestId: commands.nextSearch(),
          })
        ),
      qualified,
      stakes
    );
  };
  const begin = async (
    timeControl: string | undefined,
    stakes: PlayStakes,
    quick = false
  ) => {
    const matchmaking = rules.capability(data.gameId(), 'matchmaking');
    if (matchmaking === undefined)
      throw new Error('The selected game does not support matchmaking');
    const qualified =
      timeControl === undefined
        ? defaultMatchChoice(matchmaking)
        : matchmaking.namespace + timeControl;
    await searchAt(qualified, stakes, quick);
  };
  return {
    newOpponent: () =>
      connected((retries) =>
        runOptimisticNewOpponent(data, commands.forSearch(), retries)
      ),
    quickSearch,
    begin,
    searchAt,
    stop: () =>
      refusals.search('stop', () =>
        runOptimisticStop(data, commands.forSearch())
      ),
  };
}

function withDrawPatch(
  data: MultiplayerData,
  commands: OptimisticCommandPort,
  kind: 'offer-draw' | 'decline-draw',
  run: () => Promise<void>
): () => Promise<void> {
  return () =>
    sendWithGamePatch(
      commands,
      () => {
        const raw = data.rawGame();
        return raw === null || commands.optimistic === undefined
          ? null
          : commands.optimistic.applyGame({
              kind,
              gameId: raw.id,
              baseRevision: raw.revision,
              actorId: data.myId(),
            });
      },
      run
    );
}

function withRematchPatch(
  data: MultiplayerData,
  commands: OptimisticCommandPort,
  kind: 'offer-rematch' | 'decline-rematch',
  run: () => Promise<void>
): () => Promise<void> {
  return () =>
    sendWithGamePatch(
      commands,
      () => {
        const raw = data.rawGame();
        return raw === null || commands.optimistic === undefined
          ? null
          : commands.optimistic.applyGame({
              kind,
              gameId: raw.id,
              actorId: data.myId(),
            });
      },
      run
    );
}

function chooseSetupCommand(
  data: MultiplayerData,
  commands: OptimisticCommandPort,
  setup: string
): Promise<void> {
  return sendWithGamePatch(
    commands,
    () => {
      const raw = data.rawGame();
      const side = raw === null ? null : multiplayerSideOf(raw, data.myId());
      return raw === null || side === null || commands.optimistic === undefined
        ? null
        : commands.optimistic.applyGame({
            kind: 'setup',
            gameId: raw.id,
            side,
          });
    },
    () =>
      commands.send(chooseMultiplayerSetupMutation, {
        ...spaceArg(commands.spaceId()),
        gameId: data.rawGame()?.id ?? 'no-game',
        requestId: commands.requestId(),
        setup,
      })
  );
}

function createOnGame(
  data: MultiplayerData,
  commands: ReturnType<typeof useCommands>
) {
  return (mutation: Mutation<GameCommandArgs>) => async () => {
    const gameId = data.rawGame()?.id;
    await commands.send(mutation, {
      ...spaceArg(commands.spaceId()),
      gameId: gameId ?? 'no-game',
      requestId: commands.requestId(),
    });
    if (
      (mutation === abortMultiplayerMutation ||
        mutation === resignMultiplayerMutation) &&
      data.rawGame()?.id === gameId &&
      data.rawGame()?.outcome === 'ongoing'
    )
      await commands.refresh();
  };
}

function gameCommandsFor(
  data: MultiplayerData,
  commands: ReturnType<typeof useCommands>
) {
  const rules = useTurnGames();
  const onGame = createOnGame(data, commands);
  const onDecision = (
    kind: Parameters<typeof runOptimisticMatchDecision>[3]['kind'],
    mutation: Mutation<GameCommandArgs>
  ) => {
    const fallback = onGame(mutation);
    return () =>
      runOptimisticMatchDecision(data, commands, rules, { kind, fallback });
  };
  return {
    chooseSetup: (setup: string) => chooseSetupCommand(data, commands, setup),
    resign: onDecision('resign', resignMultiplayerMutation),
    abort: onDecision('abort', abortMultiplayerMutation),
    takeSeatBack: onGame(takeSeatBackMutation),
    claimWin: onGame(claimWinMutation),
    claimDraw: onGame(claimDrawMutation),
    offerDraw: withDrawPatch(
      data,
      commands,
      'offer-draw',
      onDecision('offer-draw', offerMultiplayerDrawMutation)
    ),
    acceptDraw: onDecision('accept-draw', acceptMultiplayerDrawMutation),
    declineDraw: withDrawPatch(
      data,
      commands,
      'decline-draw',
      onDecision('decline-draw', declineMultiplayerDrawMutation)
    ),
    offerRematch: withRematchPatch(
      data,
      commands,
      'offer-rematch',
      onGame(offerMultiplayerRematchMutation)
    ),
    acceptRematch: onGame(acceptMultiplayerRematchMutation),
    declineRematch: withRematchPatch(
      data,
      commands,
      'decline-rematch',
      onGame(declineMultiplayerRematchMutation)
    ),
  };
}

export function useMultiplayerControls(
  data: MultiplayerData,
  optimistic?: OptimisticMatchmaking
) {
  const client = useMutationClient();
  const createId = useCreateCompactId();
  const unfinished = useUnfinishedGamesGate(data);
  const allowance = useMatchedGameToday();
  const beginDecision = useDecision(PERMISSION.matchmakingUse);
  const sync = useSyncEngineInstance();
  const refusals = createMultiplayerRefusals(
    data,
    () => sync.refreshQueries('changed'),
    () =>
      beginDecision().allowed &&
      unfinished.decision().allowed &&
      allowance.decision().allowed
  );
  useSearchLease(data, optimistic);
  const commands = useCommands(data, refusals, optimistic);
  return {
    ...useMoves(data, commands),
    ...useSearchCommands(data, commands, refusals, {
      beginDecision,
      unfinished,
      allowance,
    }),
    ...gameCommandsFor(data, commands),
    returnInstead: unfinished.returnInstead,
    matchedGamesLeft: allowance.left,
    unfinishedLoading: unfinished.isLoading,
    loading: () => unfinished.isLoading() || allowance.isLoading(),
    settle: async (gameId: string) => {
      if (!data.participant()) return;
      await client.mutate(settleMultiplayerClockMutation, {
        ...spaceArg(commands.spaceId()),
        gameId,
        requestId: createId(),
      });
    },
    denial: refusals.denial,
    clearDenial: refusals.clearDenial,
    error: refusals.error,
    clearError: refusals.clearError,
  };
}

export type MultiplayerControlsModel = ReturnType<
  typeof useMultiplayerControls
>;
