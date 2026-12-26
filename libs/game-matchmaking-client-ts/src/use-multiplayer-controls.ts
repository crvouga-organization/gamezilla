import { abortMultiplayerMutation } from '@libs/game-matchmaking-shared-ts/abort-multiplayer-mutation';
import { chooseMultiplayerSetupMutation } from '@libs/game-matchmaking-shared-ts/choose-multiplayer-setup-mutation';
import { claimWinMutation } from '@libs/game-matchmaking-shared-ts/resign-multiplayer-mutation';
import type { PlayStakes } from '@libs/game-matchmaking-shared-ts/game-state';
import { defaultMatchChoice } from '@libs/game-matchmaking-shared-ts/match-choice';
import { computerPlays } from '@libs/game-matchmaking-shared-ts/multiplayer-clock';
import {
  acceptMultiplayerDrawMutation,
  declineMultiplayerDrawMutation,
  offerMultiplayerDrawMutation,
} from '@libs/game-matchmaking-shared-ts/multiplayer-draw-mutations';
import {
  acceptMultiplayerRematchMutation,
  declineMultiplayerRematchMutation,
  offerMultiplayerRematchMutation,
} from '@libs/game-matchmaking-shared-ts/multiplayer-rematch-mutations';
import { multiplayerSideOf } from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import { resignMultiplayerMutation } from '@libs/game-matchmaking-shared-ts/resign-multiplayer-mutation';
import { settleMultiplayerClockMutation } from '@libs/game-matchmaking-shared-ts/settle-multiplayer-clock-mutation';
import { stopFindingOpponentMutation } from '@libs/game-matchmaking-shared-ts/stop-finding-opponent-mutation';
import { takeSeatBackMutation } from '@libs/game-matchmaking-shared-ts/resign-multiplayer-mutation';
import {
  GameSessionsAttr,
  gameSessionActiveParticipant,
} from '@libs/game-session-shared-ts/game-session-state';
import {
  useDecision,
  useUnfinishedGamesDecision,
} from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { unfinishedGamesOffer } from '@libs/permissions-shared-ts/unfinished-games-permission';
import { useSpaceMutationControl } from '@libs/spaces-client-ts/use-space-mutation-control';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import { useClock } from '@pkgs/clock-client-ts/solid';
import { useMutationClient } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import {
  useSyncEngine,
  useSyncEngineInstance,
} from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { Mutation } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import { useTurnGames } from '@pkgs/turn-game-client-ts/turn-games-context';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { useCreateId } from '@pkgs/uuid-client-ts/solid';
import { createSignal } from 'solid-js';
import { createMultiplayerRefusals } from './multiplayer-refusals';
import {
  type OptimisticCommandPort,
  runOptimisticBegin,
  runOptimisticMove,
  runOptimisticNewOpponent,
  runOptimisticStop,
  sendWithGamePatch,
} from './optimistic-commands';
import type { OptimisticMatchmaking } from './optimistic-matchmaking';
import { useMatchedGameToday } from './use-matched-game-today';
import type { MultiplayerData } from './use-multiplayer-data';
import {
  holdsBack,
  type UnfinishedGame,
  useUnfinishedGame,
} from './use-unfinished-game';

type GameCommandArgs = {
  readonly spaceId: string;
  readonly gameId: string;
  readonly requestId: string;
};

type Refusals = ReturnType<typeof createMultiplayerRefusals>;

function useCommands(
  data: MultiplayerData,
  refusals: Refusals,
  optimistic: OptimisticMatchmaking | undefined
) {
  const client = useMutationClient();
  const createId = useCreateId();
  const sync = useSyncEngine();
  const clock = useClock();
  const session = useSpaceSessionStatus();
  const captureControl = useSpaceMutationControl();
  const commandsFor = (origin?: string): OptimisticCommandPort => {
    const send: OptimisticCommandPort['send'] = async (
      mutation,
      args,
      retryWhile
    ) => {
      if (session?.readOnly)
        throw new Error('Use this device before changing the game.');
      const gameId = origin ?? data.gameId();
      const result = await client.mutate(
        mutation,
        await captureControl(args, sync.status().online),
        retryWhile
      );
      if (!result.ok && result.failures[0]?.code === 'RETRY_WITHDRAWN') {
        await sync.refreshQueries();
        throw new Error('Retry cancelled.');
      }
      await refusals.accept(result, gameId);
    };
    return {
      send,
      withdrawPending: (pendingFind, searchId) =>
        send(stopFindingOpponentMutation, {
          pendingFind,
          searchId,
          requestId: createId(),
        }),
      spaceId: () => data.spaceId() ?? '',
      requestId: createId,
      online: () => sync.status().online,
      now: () => clock.now(),
      refresh: sync.refreshQueries,
      clearError: () => {
        if (origin !== undefined && origin !== data.gameId()) return;
        refusals.clearError();
        refusals.clearDenial();
      },
      room: data.room,
      optimistic,
    };
  };
  return { ...commandsFor(), forSearch: () => commandsFor(data.gameId()) };
}

function useMoves(data: MultiplayerData, commands: OptimisticCommandPort) {
  const session = useSpaceSessionStatus();
  const cues = useGameCuePort();
  const rules = useTurnGames();
  const [boardSync, setBoardSync] = createSignal(0);
  const [moving, setMoving] = createSignal(false);
  const play = async (uci: string) => {
    if (session?.readOnly || data.rawGame() === null || moving()) return;
    setMoving(true);
    try {
      const outcome = await runOptimisticMove(data, commands, rules, uci);
      if (!outcome.ok) cues.play('refused');
      if (!outcome.ok || !outcome.optimisticApplied) setBoardSync((n) => n + 1);
    } finally {
      setMoving(false);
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

function useSearchCommands(
  data: MultiplayerData,
  commands: ReturnType<typeof useCommands>,
  refusals: Refusals,
  gate: SearchGate
) {
  const rules = useTurnGames();
  const searchAt = async (qualified: string, stakes: PlayStakes) => {
    const { beginDecision, unfinished, allowance } = gate;
    if (unfinished.isLoading()) return;
    const decisions = allowance.isLoading()
      ? [beginDecision(), unfinished.decision()]
      : [beginDecision(), unfinished.decision(), allowance.decision()];
    const decision = decisions.find((next) => !next.allowed);
    if (decision !== undefined) {
      refusals.clearError();
      refusals.setDenial(decision);
      return;
    }
    await refusals.search(
      'begin',
      () =>
        runOptimisticBegin(data, commands.forSearch(), {
          timeControl: qualified,
          stakes,
          requestId: commands.requestId(),
        }),
      qualified
    );
  };
  const begin = async (timeControl: string | undefined, stakes: PlayStakes) => {
    const matchmaking = rules.capability(data.gameId(), 'matchmaking');
    if (matchmaking === undefined)
      throw new Error('The selected game does not support matchmaking');
    await searchAt(
      timeControl === undefined
        ? defaultMatchChoice(matchmaking)
        : matchmaking.namespace + timeControl,
      stakes
    );
  };
  return {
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
        spaceId: commands.spaceId(),
        gameId: data.rawGame()?.id ?? 'no-game',
        requestId: commands.requestId(),
        setup,
      })
  );
}

function gameCommandsFor(
  data: MultiplayerData,
  commands: ReturnType<typeof useCommands>
) {
  const onGame = (mutation: Mutation<GameCommandArgs>) => async () => {
    const gameId = data.rawGame()?.id;
    await commands.send(mutation, {
      spaceId: commands.spaceId(),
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
  return {
    chooseSetup: (setup: string) => chooseSetupCommand(data, commands, setup),
    newOpponent: () => runOptimisticNewOpponent(data, commands.forSearch()),
    resign: onGame(resignMultiplayerMutation),
    abort: onGame(abortMultiplayerMutation),
    takeSeatBack: onGame(takeSeatBackMutation),
    claimWin: onGame(claimWinMutation),
    offerDraw: withDrawPatch(
      data,
      commands,
      'offer-draw',
      onGame(offerMultiplayerDrawMutation)
    ),
    acceptDraw: onGame(acceptMultiplayerDrawMutation),
    declineDraw: withDrawPatch(
      data,
      commands,
      'decline-draw',
      onGame(declineMultiplayerDrawMutation)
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
  const createId = useCreateId();
  const unfinished = useUnfinishedGamesGate(data);
  const allowance = useMatchedGameToday();
  const beginDecision = useDecision(PERMISSION.matchmakingUse);
  const sync = useSyncEngineInstance();
  const refusals = createMultiplayerRefusals(
    data,
    () => sync.refreshQueries(),
    () =>
      beginDecision().allowed &&
      unfinished.decision().allowed &&
      allowance.decision().allowed
  );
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
    unfinishedLoading: unfinished.isLoading,
    loading: () => unfinished.isLoading() || allowance.isLoading(),
    settle: async (gameId: string) => {
      if (!data.participant()) return;
      await client.mutate(settleMultiplayerClockMutation, {
        spaceId: commands.spaceId(),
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
