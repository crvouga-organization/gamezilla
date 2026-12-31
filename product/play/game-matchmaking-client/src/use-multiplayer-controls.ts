import { useClock, useTimers } from '@platform/clock-client/solid';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import {
  useSyncEngine,
  useSyncEngineInstance,
} from '@platform/sync-engine-client/sync-engine-context';
import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { useCreateId } from '@platform/uuid-client/solid';
import { abortMultiplayerMutation } from '@product/game-matchmaking-shared/abort-multiplayer-mutation';
import { chooseMultiplayerSetupMutation } from '@product/game-matchmaking-shared/choose-multiplayer-setup-mutation';
import {
  defaultMatchChoice,
  type PlayStakes,
} from '@product/game-matchmaking-shared/match-choice';
import { computerPlays } from '@product/game-matchmaking-shared/match-turn-limit';
import {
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
import { resignMultiplayerMutation } from '@product/game-matchmaking-shared/resign-multiplayer-mutation';
import {
  renewOpponentSearchMutation,
  SEARCH_LEASE_MS,
} from '@product/game-matchmaking-shared/search-projection';
import { settleMultiplayerClockMutation } from '@product/game-matchmaking-shared/settle-multiplayer-clock-mutation';
import { stopFindingOpponentMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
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
import { useSpaceMutationControl } from '@product/spaces-client/use-space-mutation-control';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { createEffect, createSignal } from 'solid-js';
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

const SEARCH_LEASE_INTERVAL_MS = SEARCH_LEASE_MS / 3;
const SEARCH_LEASE_MAX_BACKOFF_MS = 120_000;
const MAX_SEARCH_LEASE_FAILURES = 6;
const MAX_SEARCH_LEASE_TURNS = 1_000_000;

function startSearchLeaseLoop(
  timers: ReturnType<typeof useTimers>,
  renew: () => Promise<void>
): () => void {
  let active = true;
  let timer: unknown | null = null;
  const waitTurn = (delayMs: number) =>
    new Promise<boolean>((resolve) => {
      if (!active) return resolve(false);
      timer = timers.setTimeout(() => {
        timer = null;
        resolve(active);
      }, delayMs);
    });
  const run = async () => {
    let failures = 0;
    let delayMs = SEARCH_LEASE_INTERVAL_MS;
    for (let turn = 0; turn < MAX_SEARCH_LEASE_TURNS; turn += 1) {
      if (!(await waitTurn(delayMs))) return;
      try {
        await renew();
        failures = 0;
        delayMs = SEARCH_LEASE_INTERVAL_MS;
      } catch {
        failures += 1;
        if (failures >= MAX_SEARCH_LEASE_FAILURES) return;
        delayMs = Math.min(
          SEARCH_LEASE_MAX_BACKOFF_MS,
          SEARCH_LEASE_INTERVAL_MS * 2 ** (failures - 1)
        );
      }
    }
  };
  void run();
  return () => {
    active = false;
    if (timer !== null) timers.clearTimeout(timer);
  };
}

function useSearchLease(data: MultiplayerData) {
  const timers = useTimers();
  const client = useMutationClient();
  const session = useSpaceSessionStatus();
  const sync = useSyncEngine();
  const capture = useSpaceMutationControl();
  const current = () => {
    const row = data.rawSearch();
    const spaceId = data.spaceId();
    return row?.standing === 'waiting' &&
      data.seeksForSpace() &&
      sync.status().online &&
      !session?.readOnly &&
      !session?.checking &&
      spaceId
      ? `${spaceId}\0${row.search_id}`
      : null;
  };
  createEffect(current, (key) => {
    if (!key) return;
    const separator = key.indexOf('\0');
    const spaceId = key.slice(0, separator);
    const searchId = key.slice(separator + 1);
    let active = true;
    const stop = startSearchLeaseLoop(timers, async () => {
      const args = await capture({ spaceId, searchId }, true);
      if (active && current() === key)
        await client.mutate(renewOpponentSearchMutation, args);
    });
    return () => {
      active = false;
      stop();
    };
  });
}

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
        await sync.refreshQueries('changed');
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
      now: () => clock.now() + sync.getStatus().serverAheadMs,
      refresh: () => sync.refreshQueries('changed'),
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
    () => sync.refreshQueries('changed'),
    () =>
      beginDecision().allowed &&
      unfinished.decision().allowed &&
      allowance.decision().allowed
  );
  useSearchLease(data);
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
