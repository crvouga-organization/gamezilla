import {
  useClock,
  useOptionalFramePort,
  useOptionalVisibilityPort,
  useTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { GameSimulationControls } from '@platform/turn-game-shared/game-presentation';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { SimulationExecution } from '@platform/turn-game-shared/simulation-execution';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { matchRoomGame } from '@product/game-matchmaking-shared/match-room';
import {
  multiplayerOwner,
  multiplayerSideOf,
  multiplayerSides,
} from '@product/game-matchmaking-shared/multiplayer-roster';
import { createSettledConnectionLoss } from '@product/game-session-client/settled-connection-loss';
import {
  connectSimulationPresentation,
  type SimulationPresentation,
  samePresentation,
} from '@product/game-session-client/simulation-presentation-session';
import { MatchReaction } from '@product/game-session-shared/simulation-match-input';
import {
  simulationFrameMeasures,
  simulationReplicaMeasures,
} from '@product/game-session-shared/simulation-telemetry';
import type { SimulationReplica } from '@product/game-simulation-shared/simulation-replica';
import { useTurnRules } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo, createSignal, untrack } from 'solid-js';
import { matchingMultiplayerRoomGame } from './multiplayer-room-game';
import type { MatchRoomClient } from './use-match-room';

function executionGeneration(
  execution: SimulationExecution | undefined
): string | undefined {
  return execution === undefined
    ? undefined
    : `${execution.epoch}:${execution.inputGeneration}`;
}

function idlePresentation(): SimulationPresentation {
  return { position: null, paused: true, stale: true };
}

type PresentationLink = {
  replica: SimulationReplica | null;
  refresh: (() => void) | null;
  connected: boolean;
};

type PresentationWiring = {
  readonly live: MatchRoomClient;
  readonly current: Accessor<MultiplayerGame>;
  readonly rules: TurnGames;
  readonly clock: ReturnType<typeof useClock>;
  readonly timers: ReturnType<typeof useTimers>;
  readonly framePort: ReturnType<typeof useOptionalFramePort>;
  readonly visibilityPort: ReturnType<typeof useOptionalVisibilityPort>;
  readonly online: Accessor<boolean>;
  readonly link: PresentationLink;
  readonly setShown: (value: SimulationPresentation) => void;
  readonly watching: () => boolean;
};

function watchMatchRoom(room: MatchRoomClient, listener: () => void) {
  const stopState = room.state.watch(listener);
  const stopSync = room.status.watch((status) => status.isSynced, listener);
  return () => {
    stopState();
    stopSync();
  };
}

function connectPresentation(wiring: PresentationWiring): () => void {
  const {
    live,
    current,
    rules,
    clock,
    timers,
    framePort,
    visibilityPort,
    online,
    link,
    setShown,
    watching,
  } = wiring;
  const gameId = rules.forPosition(untrack(current).fen).id;
  const definition = rules.simulation(gameId);
  if (definition === undefined) {
    throw new Error('the matched game has no simulation for its position');
  }
  const acceptedRoom = () =>
    matchingMultiplayerRoomGame(
      untrack(current),
      matchRoomGame(live.state.read())
    );
  const connection = connectSimulationPresentation({
    gameId,
    simulation: definition,
    clock,
    timers,
    ...(framePort === undefined ? {} : { frames: framePort }),
    ...(visibilityPort === undefined ? {} : { visibility: visibilityPort }),
    generation: () => executionGeneration(acceptedRoom()?.execution),
    isReady: () =>
      untrack(online) && acceptedRoom() !== null && live.status.read().isSynced,
    send: live.live.send,
    subscribeSignal: (receive) =>
      live.live.watch((message) => {
        if (!MatchReaction.is(message)) receive(message);
      }),
    subscribeRoom: (listener) => watchMatchRoom(live, listener),
    watching,
    changed: setShown,
    measure: simulationReplicaMeasures('matched'),
    framed: simulationFrameMeasures('matched'),
  });
  link.replica = connection.replica;
  link.refresh = connection.refresh;
  if (link.connected) connection.refresh();
  return () => {
    connection.dispose();
    if (link.replica === connection.replica) link.replica = null;
    if (link.refresh === connection.refresh) link.refresh = null;
  };
}

function ownedMatchedSides(
  game: MultiplayerGame,
  myId: string,
  active: boolean
): GameSimulationControls['sides'] {
  if (!active) return [];
  return multiplayerSides(game).filter(
    (side) => multiplayerOwner(game, side) === myId
  );
}

function usePresentationPorts() {
  return {
    clock: useClock(),
    timers: useTimers(),
    framePort: useOptionalFramePort(),
    visibilityPort: useOptionalVisibilityPort(),
  };
}

export function useMatchedSimulation(
  current: Accessor<MultiplayerGame>,
  room: Accessor<MatchRoomClient | null>,
  myId: Accessor<string>,
  online: Accessor<boolean>
) {
  const registry = useTurnRules();
  const ports = usePresentationPorts();
  const [shown, setShown] = createSignal<SimulationPresentation>(
    idlePresentation(),
    { equals: samePresentation }
  );
  const link: PresentationLink = {
    replica: null,
    refresh: null,
    connected: false,
  };
  const key = createMemo(() =>
    current().outcome === 'ongoing' &&
    (room() !== null || multiplayerSideOf(current(), myId()) !== null) &&
    registry().simulation(registry().forPosition(current().fen).id) !==
      undefined
      ? current().id
      : ''
  );
  const sides = useMatchedSides(current, myId, () => online() && key() !== '');
  createSteadyEffect(online, (now) => {
    link.connected = now;
    if (now) link.refresh?.();
  });
  createSteadyEffect(
    () => [room(), key(), registry()] as const,
    ([live, id, rules]) => {
      setShown(idlePresentation());
      if (live === null || id === '') return;
      return connectPresentation({
        live,
        current,
        rules,
        ...ports,
        online,
        link,
        setShown,
        watching: () => untrack(sides).length === 0,
      });
    }
  );
  const stale = createSettledConnectionLoss(() => shown().stale || !online());
  const controls = createMemo<GameSimulationControls>(() =>
    matchedControls(sides(), shown(), stale(), () => link.replica)
  );
  return {
    active: () => key() !== '',
    position: () => shown().position,
    controls,
  };
}

function matchedControls(
  sides: GameSimulationControls['sides'],
  shown: SimulationPresentation,
  stale: boolean,
  replica: () => SimulationReplica | null
): GameSimulationControls {
  return {
    sides,
    paused: shown.paused,
    stale,
    onInput: (side, input) => {
      if (sides.includes(side)) replica()?.control(side, input);
    },
    onRelease: () => replica()?.release(),
  };
}

function useMatchedSides(
  current: Accessor<MultiplayerGame>,
  myId: Accessor<string>,
  active: Accessor<boolean>
) {
  const session = useSpaceSessionStatus();
  return createMemo(() =>
    ownedMatchedSides(current(), myId(), active() && !session?.readOnly)
  );
}
