import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { LoggerProvider } from '@platform/logger-client/solid';
import type { Logger } from '@platform/logger-shared/logger';
import { InMemoryClientStorage } from '@platform/room-adapter-memory-shared/client-storage';
import { RoomClient } from '@platform/room-client/room-client';
import { createTimerScheduleStack } from '@platform/room-shared/timer-schedule-stack';
import type { ClientTransport } from '@platform/room-shared/transport';
import { assertRoomModuleName } from '@platform/room-shared/types';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { IdProvider } from '@platform/uuid-client/solid';
import {
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import {
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRoomsRegistry,
} from '@product/spaces-client/space-open-rooms-store';
import { SpaceRoomProvider } from '@product/spaces-client/space-room-context';
import { GamesRoomAttr } from '@product/spaces-shared/games';
import {
  SpaceDeviceCommand,
  SpaceDeviceControlAttr,
} from '@product/spaces-shared/space-device-control';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { onSettled } from 'solid-js';
import { raceGame } from './reference-race-game';

export async function localFailure(opponent: 'local' | 'bot' = 'local') {
  const time = createHarnessClock();
  const failure = new Error('saved race temporarily unreadable');
  const storage = new InMemoryClientStorage();
  storage.loadLiveState = () => Promise.reject(failure);
  const definition = raceGame;
  const readySides: ('white' | 'black')[] = ['white', 'black'];
  const game = {
    ...newGameSession({
      id: 'race-1',
      creator: 'alice',
      position: definition.registration.rules.initial(),
    }),
    black: { kind: opponent, person: '' },
    ready: readySides,
    status: 'active' as const,
    startedAt: 0,
    turnStartedAt: 0,
  };
  const module = localModule(game, time.clock.now);
  const transport = offlineTransport();
  let ids = 0;
  const createId = () => `race-input-${++ids}`;
  const schedules = createTimerScheduleStack({
    ...time,
    topic: 'space:race',
    createId,
  });
  const room = await RoomClient.open({
    topic: 'space:race',
    module: {
      ...module,
      decide: (state, command, actor) =>
        module.decide(state, { ...command, clientId: 'alice-tab' }, actor),
    },
    prepareCommand: (_state, command) =>
      SpaceDeviceCommand({ clientId: 'alice-tab', token: 'initial', command }),
    storage,
    transport,
    identity: 'alice',
    ...time,
    createId,
    effectHandlers: [schedules.handler],
    onClose: schedules.dispose,
    onError: () => {},
  });
  return {
    ...time,
    room,
    storage,
    game,
    failure,
    createId,
    rules: createTurnGames([definition.registration]),
  };
}

function localModule(game: GameSession, now: () => number) {
  const base = createSpaceModule(assertRoomModuleName('space'), [raceGame], {
    now,
    random: () => 0,
    authority: false,
  });
  return {
    ...base,
    initial: () => ({
      ...base.initial(),
      ...SpaceDeviceControlAttr.roster([
        { id: 'alice', clientId: 'alice-tab' },
      ]),
      ...SpaceDeviceControlAttr.controls({
        alice: { clientId: 'alice-tab', token: 'initial' },
      }),
      ...GamesRoomAttr.selected(raceGame.id),
      ...SpaceMembersRoomAttr.seats({ alice: { joinedAt: '2026-10-24' } }),
      ...GameSessionsAttr({ current: game, history: [] }),
    }),
  };
}

function offlineTransport(): ClientTransport {
  return {
    isConnected: false,
    connect: () => {},
    sendJson: () => {},
    subscribe: () => () => {},
    onHandlers: () => () => {},
    destroy: () => {},
  };
}

type LocalFailure = Awaited<ReturnType<typeof localFailure>>;

function RegisteredRoom(props: {
  readonly rig: LocalFailure;
  readonly children: JSX.Element;
}) {
  const register = useSpaceOpenRoomsRegistry();
  onSettled(() => {
    register('race', {
      room: props.rig.room,
      clientId: 'alice-tab',
      admitted: true,
      isCurrent: () => true,
    });
    return () => register('race', null);
  });
  return <SpaceRoomProvider spaceId="race">{props.children}</SpaceRoomProvider>;
}

export function LocalFailureProviders(props: {
  readonly rig: LocalFailure;
  readonly logger: Logger;
  readonly frame?: FramePort;
  readonly children: JSX.Element;
}) {
  return (
    <ClockProvider
      clock={props.rig.clock}
      timers={props.rig.timers}
      frame={props.frame}
    >
      <IdProvider createId={props.rig.createId} random={() => 0}>
        <LoggerProvider value={props.logger}>
          <TurnGamesProvider rules={props.rig.rules} presentations={[]}>
            <SpaceOpenRoomsStoreProvider>
              <RegisteredRoom rig={props.rig}>{props.children}</RegisteredRoom>
            </SpaceOpenRoomsStoreProvider>
          </TurnGamesProvider>
        </LoggerProvider>
      </IdProvider>
    </ClockProvider>
  );
}
