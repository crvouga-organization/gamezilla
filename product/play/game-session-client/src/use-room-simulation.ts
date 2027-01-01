import { present } from '@platform/assert-shared/present';
import {
  useClock,
  useOptionalFramePort,
  useOptionalVisibilityPort,
  useTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLogger } from '@platform/logger-client/solid';
import type { GameSimulationControls } from '@platform/turn-game-shared/game-presentation';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { useCreateId } from '@platform/uuid-client/solid';
import type { GameSessionChoice } from '@product/game-session-shared/game-session-choice';
import { gameSessionCreatorCan } from '@product/game-session-shared/game-session-creator-permission';
import { soloGameSession } from '@product/game-session-shared/game-session-local';
import {
  type GameSession,
  gameSessionPersonSide,
} from '@product/game-session-shared/game-session-state';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  type SpaceOpenRoomEntry,
  useSpaceOpenRoomEntry,
} from '@product/spaces-client/space-open-rooms-store';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import { useTurnRules } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo, createSignal, untrack } from 'solid-js';
import { createConfirmedSimulation } from './confirmed-simulation';
import { connectRoomSimulation } from './room-simulation-session';
import { createSettledConnectionLoss } from './settled-connection-loss';

function createSimulationSignals() {
  const [position, setPosition] = createSignal<string | null>(null);
  const [paused, setPaused] = createSignal(true);
  const [stale, setStale] = createSignal(true);
  const [error, setError] = createSignal(false);
  const [steering, setSteering] = createSignal<Steering>({});
  const [elsewhere, setElsewhere] = createSignal(false);
  const [attempt, setAttempt] = createSignal(0);
  return {
    position,
    setPosition,
    paused,
    setPaused,
    stale,
    setStale,
    error,
    setError,
    steering,
    setSteering,
    elsewhere,
    setElsewhere,
    attempt,
    setAttempt,
  };
}

type SimulationSignals = ReturnType<typeof createSimulationSignals>;

type RoomConnection = ReturnType<typeof connectRoomSimulation>;

function confirmedRoom(
  game: GameSession,
  signals: SimulationSignals,
  connection: RoomConnection | null
): boolean {
  if (signals.error()) return false;
  if (game.status === 'completed') return game.execution?.phase === 'completed';
  return (
    game.status === 'active' &&
    !signals.stale() &&
    !signals.paused() &&
    connection?.runsElsewhere() === false
  );
}

function recordingSeat(
  game: GameSession | null,
  owner: string,
  here: GameSimulationControls['sides'],
  source: { signals: SimulationSignals; connection: RoomConnection | null }
) {
  if (
    !game ||
    here.length !== 1 ||
    !confirmedRoom(game, source.signals, source.connection)
  )
    return null;
  const side = gameSessionPersonSide(game, owner);
  return side && here[0] === side && !game.standIns.includes(side)
    ? { id: game.id, owner, side }
    : null;
}

function useRoomPorts() {
  const frames = useOptionalFramePort();
  const visibility = useOptionalVisibilityPort();
  return {
    clock: useClock(),
    timers: useTimers(),
    createId: useCreateId(),
    ...(frames === undefined ? {} : { frames }),
    ...(visibility === undefined ? {} : { visibility }),
  };
}

function useSimulationLink(
  current: Accessor<GameSession | null>,
  myId: Accessor<string>,
  signals: SimulationSignals,
  here: ReturnType<typeof useSteeredSides>['here']
) {
  const ports = useRoomPorts();
  const logger = useLogger('local-simulation');
  let connection: RoomConnection | null = null;
  const confirmed = createConfirmedSimulation(() =>
    recordingSeat(current(), myId(), here(), { signals, connection })
  );
  const connect = (
    entry: SpaceOpenRoomEntry,
    rules: TurnGames
  ): (() => void) => {
    const game = present(untrack(current), 'untrack(current)');
    const owner = untrack(myId);
    const next = connectRoomSimulation({
      room: entry.room,
      clientId: entry.clientId,
      game,
      owner,
      rules,
      ...ports,
      changed: (next) => {
        signals.setPosition(next.position);
        signals.setPaused(next.paused);
        signals.setStale(next.stale);
        signals.setElsewhere(connection?.runsElsewhere() ?? false);
      },
      steered: signals.setSteering,
      seated: () => untrack(here).length > 0,
      accepted: confirmed.accepting(game.id, owner),
      failed: (error) => {
        signals.setError(true);
        reportStopped(logger, error);
      },
    });
    connection = next;
    return () => {
      next.dispose();
      if (connection === next) connection = null;
    };
  };
  return {
    confirmed,
    connect,
    connection: () => connection,
    chooseLocal: (choice: GameSessionChoice) =>
      connection?.chooseLocal(choice) ?? null,
  };
}

export function useRoomSimulation(
  current: Accessor<GameSession | null>,
  myId: Accessor<string>,
  allowed: Accessor<boolean>
) {
  const spaceId = useSpaceRoomSessionId();
  const entry = useSpaceOpenRoomEntry(() => spaceId() ?? '');
  const signals = createSimulationSignals();
  const sides = useSteeredSides(current, myId, allowed, {
    steering: signals.steering,
    elsewhere: signals.elsewhere,
    clientId: () => entry()?.clientId,
  });
  const link = useSimulationLink(current, myId, signals, sides.here);
  const rules = useTurnRules();
  const key = useSimulationKey(current, myId, rules);
  createSteadyEffect(
    () => ({
      attempt: signals.attempt(),
      entry: entry(),
      id: key(),
      rules: rules(),
    }),
    (now) => {
      if (now.entry && !now.id) link.confirmed.checkpoint(untrack(current));
      else link.confirmed.reset();
      signals.setPosition(null);
      signals.setError(false);
      signals.setSteering({});
      signals.setElsewhere(false);
      if (now.entry == null || now.id === '') return;
      return link.connect(now.entry, now.rules);
    }
  );
  const controls = useSimulationControls(link.connection, sides, {
    paused: signals.paused,
    stale: createSettledConnectionLoss(signals.stale),
    elsewhere: signals.elsewhere,
  });
  return {
    confirmed: link.confirmed.source,
    position: signals.position,
    controls,
    error: signals.error,
    restart: () => signals.setAttempt((n) => n + 1),
    active: () => key() !== '',
    chooseLocal: link.chooseLocal,
  };
}

type Steering = Readonly<Record<string, string>>;

function useSimulationControls(
  connection: () => RoomConnection | null,
  sides: ReturnType<typeof useSteeredSides>,
  state: {
    readonly paused: Accessor<boolean>;
    readonly stale: Accessor<boolean>;
    readonly elsewhere: Accessor<boolean>;
  }
): Accessor<GameSimulationControls> {
  return createMemo<GameSimulationControls>(() => {
    const here = sides.here();
    return {
      paused: state.paused(),
      stale: state.stale(),
      sides: here,
      elsewhere: sides.elsewhere(),
      onInput: (side, input) => {
        if (here.includes(side)) connection()?.replica.control(side, input);
      },
      onRelease: () => connection()?.replica.release(),
    };
  });
}

function useSimulationKey(
  current: Accessor<GameSession | null>,
  myId: Accessor<string>,
  registry: ReturnType<typeof useTurnRules>
): Accessor<string> {
  return createMemo(() => {
    const rules = registry();
    const game = current();
    return game?.status === 'active' &&
      rules.simulation(rules.forPosition(game.fen).id) !== undefined
      ? `${game.id}:${soloGameSession(game, rules) ? myId() : 'shared'}`
      : '';
  });
}

function reportStopped(
  logger: ReturnType<typeof useLogger>,
  error: unknown
): void {
  try {
    logger.error('The local simulation stopped', { error });
  } catch (sinkFailure) {
    console.error(
      'The local simulation stopped and the logger failed',
      error,
      sinkFailure
    );
  }
}

function useSteeredSides(
  current: Accessor<GameSession | null>,
  myId: Accessor<string>,
  allowed: Accessor<boolean>,
  device: {
    readonly steering: Accessor<Steering>;
    readonly elsewhere: Accessor<boolean>;
    readonly clientId: Accessor<string | undefined>;
  }
) {
  const mine = createMemo(() => {
    const game = current();
    return game === null || !allowed()
      ? []
      : game.sides.filter((side) =>
          game[side].kind === 'person'
            ? game[side].person === myId()
            : game[side].kind === 'local' &&
              gameSessionCreatorCan(
                game,
                myId(),
                PERMISSION.gameSessionRunLocal
              )
        );
  });
  const here = createMemo(() =>
    device.elsewhere()
      ? []
      : mine().filter((side) => {
          const steering = device.steering()[side];
          return steering === undefined || steering === device.clientId();
        })
  );
  return {
    here,
    elsewhere: () => mine().filter((side) => !here().includes(side)),
  };
}
