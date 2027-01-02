import type { Message } from '@platform/message-shared/message';
import { isMessageEnvelope } from '@platform/message-shared/message';
import { createComposedMessageRouter } from '@platform/message-shared/router';
import { defineRoom } from '@platform/room-shared/module';
import type {
  HandleResult,
  RoomCommand,
  RoomConnectionView,
  RoomEffect,
  RoomError,
  RoomModule,
  RoomModuleName,
  RoomState,
} from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import type { Random } from '@platform/uuid-shared/create-id';
import { SPACE_ROOM_SCHEMA_VERSION } from '@product/app-module-shared/room-schema';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  SpaceDeviceRosterChanged,
  spaceDeviceEventReducer,
  spaceDeviceEvtNs,
} from '@product/spaces-device-shared/space-device-state';
import {
  isPresentSpaceClient,
  isViewingSpaceClient,
} from '@product/spaces-device-shared/space-presence-client-id';
import {
  counterCmdNs,
  counterCommandRouter,
  counterEventReducer,
  counterEvtNs,
} from './counter';
import type { GameCommandContext, GameDefinition, HeldGame } from './game';
import { mergeGameRouterEntries } from './game';
import { gameModules } from './game-modules';
import {
  classroomCommands,
  classroomEvents,
  createGamesCommandRouter,
  createGamesEventReducer,
  GameScreenShown,
  GameSelected,
  GamesRoomAttr,
  gamesCmdNs,
  gamesEvtNs,
  heldGame,
} from './games';
import {
  ActivityNoted,
  spaceActivityCmdNs,
  spaceActivityCommandRouter,
  spaceActivityEventReducer,
  spaceActivityEvtNs,
} from './space-activity';
import {
  ReleaseSpaceDevice,
  releaseSpaceDevice,
  SpaceDeviceControlAttr,
  UseSpaceDevice,
  unwrapSpaceDeviceCommand,
  useSpaceDevice,
} from './space-device-control';
import { deviceControlledRuntime } from './space-device-runtime';
import type { SpaceFeedProjector } from './space-feed';
import {
  MemberJoined,
  spaceLogCmdNs,
  spaceLogCommandRouter,
  spaceLogEventReducer,
  spaceLogEvtNs,
} from './space-log-messages';
import {
  createSpaceMembersEventReducer,
  SpaceAwayChanged,
  SpaceMembersRoomAttr,
  spaceMemberArrived,
  spaceMembersEvtNs,
  spaceSeatMemberIds,
} from './space-members-messages';
import {
  QuietMarked,
  SpaceQuietRoomAttr,
  spaceQuietCmdNs,
  spaceQuietCommandRouter,
  spaceQuietEventReducer,
  spaceQuietEvtNs,
} from './space-quiet';
import {
  spacePresenceCommand,
  spaceServiceCmdNs,
  spaceServiceCommandRouter,
} from './space-service-command';

export type SpaceModule = RoomModule<RoomState, Message, Message, string> & {
  readonly recoverLocalEffects: (state: RoomState) => readonly RoomEffect[];
  readonly startScheduledCommand?: (
    state: RoomState,
    payload: Message,
    at: number,
    complete: (command: Message | null) => void
  ) => (() => void) | null;
  readonly prepareLocalCommand: (
    state: RoomState,
    payload: Message,
    now: number
  ) => Message;
  readonly feedProjectors: readonly SpaceFeedProjector[];
  readonly heldGame: (state: RoomState) => HeldGame | null;
};

export type SpaceModulePorts = {
  readonly now: () => number;
  readonly random: Random;
  readonly authority: boolean;
};

type SpaceEventReducer = (state: RoomState, event: Message) => RoomState;

type AvailabilityChange = NonNullable<
  RoomModule<
    RoomState,
    Message,
    Message,
    string
  >['connections']['availabilityChange']
>;

type SpaceCommandRoute = {
  readonly games: readonly GameDefinition[];
  readonly commandRouter: ReturnType<typeof buildCommandRouter>;
  readonly reduce: SpaceEventReducer;
  readonly random: Random;
  readonly authority: boolean;
};

function composedAudience(
  games: readonly GameDefinition[]
): Pick<RoomModule<RoomState, Message, Message, string>, 'audience'> {
  const deciders = games.flatMap((game) =>
    game.audience === undefined ? [] : [game.audience]
  );
  if (deciders.length === 0) return {};
  return {
    audience: (event) => {
      for (const decide of deciders) {
        const audience = decide(event);
        if (audience !== null) return audience;
      }
      return null;
    },
  };
}

function mayWaitSpacePresenceEvent(event: Message): boolean {
  return (
    QuietMarked.is(event) ||
    ActivityNoted.is(event) ||
    SpaceAwayChanged.is(event) ||
    SpaceDeviceRosterChanged.is(event) ||
    MemberJoined.is(event) ||
    GameSelected.is(event) ||
    GameScreenShown.is(event)
  );
}

function composedGroupedSaves(
  games: readonly GameDefinition[]
): Pick<RoomModule<RoomState, Message, Message, string>, 'groupedSaves'> {
  const saves = games.flatMap(({ groupedSaves }) => groupedSaves ?? []);
  return {
    groupedSaves: {
      mayWait: (event) =>
        mayWaitSpacePresenceEvent(event) ||
        saves.some(({ mayWait }) => mayWait(event)),
      keepers: (state) => {
        const gameKeepers = saves.flatMap(({ keepers }) => [...keepers(state)]);
        return gameKeepers.length > 0 ? gameKeepers : spaceSeatMemberIds(state);
      },
    },
  };
}

function reject(error: RoomError): HandleResult {
  return { ok: false, error };
}

function assertUniqueGameIds(games: readonly GameDefinition[]): void {
  const seen = new Set<string>();
  for (const game of games) {
    if (seen.has(game.id)) {
      throw new Error(`createSpaceModule: duplicate game id ${game.id}`);
    }
    seen.add(game.id);
  }
}

function buildCommandRouter(
  games: readonly GameDefinition[],
  modules: readonly GameDefinition[]
) {
  return createComposedMessageRouter<
    RoomState,
    GameCommandContext,
    HandleResult
  >([
    classroomCommands(GamesRoomAttr.selected.from),
    { namespace: spaceServiceCmdNs, router: spaceServiceCommandRouter },
    { namespace: spaceActivityCmdNs, router: spaceActivityCommandRouter },
    { namespace: spaceLogCmdNs, router: spaceLogCommandRouter },
    { namespace: spaceQuietCmdNs, router: spaceQuietCommandRouter },
    { namespace: counterCmdNs, router: counterCommandRouter },
    {
      namespace: gamesCmdNs,
      router: createGamesCommandRouter(games, modules),
    },
    ...mergeGameRouterEntries(modules.flatMap((game) => game.commandRouters)),
  ]);
}

function buildEventReducer(
  now: () => number,
  modules: readonly GameDefinition[]
) {
  return createComposedMessageRouter<RoomState, void, RoomState>([
    classroomEvents,
    { namespace: spaceDeviceEvtNs, router: spaceDeviceEventReducer },
    { namespace: spaceLogEvtNs, router: spaceLogEventReducer },
    { namespace: spaceActivityEvtNs, router: spaceActivityEventReducer },
    { namespace: spaceQuietEvtNs, router: spaceQuietEventReducer },
    {
      namespace: spaceMembersEvtNs,
      router: createSpaceMembersEventReducer(now),
    },
    { namespace: counterEvtNs, router: counterEventReducer },
    { namespace: gamesEvtNs, router: createGamesEventReducer() },
    ...mergeGameRouterEntries(modules.flatMap((game) => game.eventRouters)),
  ]);
}

function buildInitialState(games: readonly GameDefinition[]): RoomState {
  let state: RoomState = {
    ...SpaceMembersRoomAttr.seats({}),
    ...SpaceMembersRoomAttr.stopped(false),
    ...SpaceQuietRoomAttr.quiet({}),
  };
  for (const game of games) {
    if (game.initialState !== undefined) {
      state = { ...state, ...game.initialState() };
    }
  }
  return state;
}

function appendGameReactions(input: {
  readonly state: RoomState;
  readonly result: HandleResult;
  readonly ctx: GameCommandContext;
  readonly games: readonly GameDefinition[];
  readonly reduce: (state: RoomState, event: Message) => RoomState;
}): HandleResult {
  if (!input.result.ok) return input.result;
  const events: Message[] = [];
  const effects = [...(input.result.effects ?? [])];
  let state = input.state;
  for (const event of input.result.events) {
    events.push(event);
    state = input.reduce(state, event);
    for (const game of input.games) {
      const reaction = game.reactToSpaceEvent?.(state, input.ctx, event);
      if (reaction === null || reaction === undefined) continue;
      if (!reaction.ok) return reaction;
      effects.push(...(reaction.effects ?? []));
      for (const fact of reaction.events) {
        events.push(fact);
        state = input.reduce(state, fact);
      }
    }
  }
  return { ok: true, events, effects };
}

function composedRuntime(
  games: readonly GameDefinition[]
): Pick<SpaceModule, 'live'> {
  const live = games.flatMap((game) =>
    game.createRuntime === undefined ? [] : [game.createRuntime]
  );
  if (live.length > 1)
    throw new Error('one shared execution owns the space room');
  return { live: { start: deviceControlledRuntime(live[0]) } };
}

export function spaceConnectionView(
  grants: readonly string[]
): RoomConnectionView {
  if (grants.includes(PERMISSION.spacesRunRoom)) return { mode: 'authority' };
  return grants.includes(PERMISSION.spacesParticipate)
    ? { mode: 'dependent-read', reason: 'the host is offline' }
    : { mode: 'presence', reason: 'not in the space' };
}

function availabilityChangeOf(
  games: readonly GameDefinition[],
  reduce: SpaceEventReducer
): AvailabilityChange {
  return (state, available, at) => {
    const events: Message[] = [];
    const effects: RoomEffect[] = [];
    let current = state;
    for (const game of games) {
      const change = game.availabilityChange?.(current, available, at);
      if (change === null || change === undefined) continue;
      for (const event of change.events) {
        events.push(event);
        current = reduce(current, event);
      }
      effects.push(...(change.effects ?? []));
    }
    return events.length === 0 ? null : { events, effects };
  };
}

function handleSpaceCommand(
  route: SpaceCommandRoute,
  state: RoomState,
  command: RoomCommand,
  identity: string
): HandleResult {
  if (UseSpaceDevice.is(command.payload))
    return useSpaceDevice(state, command, identity);
  if (ReleaseSpaceDevice.is(command.payload))
    return releaseSpaceDevice(state, command, identity);
  const checked = unwrapSpaceDeviceCommand(state, command, identity, {
    allowUninitialized:
      !route.authority &&
      SpaceDeviceControlAttr.roster.from(state).length === 0,
  });
  if (checked.error !== null) return reject(checked.error);
  const msg = isMessageEnvelope(checked.command.payload)
    ? checked.command.payload
    : null;
  if (msg === null) {
    return reject({
      type: ROOM_ERROR_TYPE.invalidCommand,
      reason: 'not a message envelope',
    });
  }
  const ctx = {
    identity,
    ts: command.ts,
    ...(command.madeAt === undefined ? {} : { madeAt: command.madeAt }),
    commandId: command.id,
    random: route.random,
    authority: route.authority,
  };
  const result = route.commandRouter.dispatch(state, ctx, msg, (_s, _c, m) =>
    reject({
      type: ROOM_ERROR_TYPE.invalidCommand,
      reason: String(m.type),
    })
  );
  return appendGameReactions({
    state,
    result,
    ctx,
    games: route.games,
    reduce: route.reduce,
  });
}

function markViewingArrivals(state: RoomState, event: Message): RoomState {
  if (!SpaceDeviceRosterChanged.is(event)) return state;
  const seats = SpaceMembersRoomAttr.seats.from(state);
  let next = state;
  for (const actor of event.payload.roster) {
    if (isViewingSpaceClient(actor.clientId) && seats[actor.id] !== undefined) {
      next = spaceMemberArrived(next, actor.id);
    }
  }
  return next;
}

function createSpaceReducer(
  now: () => number,
  games: readonly GameDefinition[]
): SpaceEventReducer {
  const eventReducer = buildEventReducer(now, games);
  return (state, event) =>
    markViewingArrivals(
      eventReducer.dispatch(state, undefined, event, (s) => s),
      event
    );
}

export function createSpaceModule(
  name: RoomModuleName,
  definitions: readonly GameDefinition[],
  ports: SpaceModulePorts
): SpaceModule {
  const { now, random, authority } = ports;
  assertUniqueGameIds(definitions);
  const games = gameModules(definitions);
  const commandRouter = buildCommandRouter(definitions, games);
  const reduce = createSpaceReducer(now, games);
  const route: SpaceCommandRoute = {
    games,
    commandRouter,
    reduce,
    random,
    authority,
  };

  return {
    ...defineRoom<RoomState, Message, Message, string>({
      name,
      ...composedRuntime(games),
      ...composedAudience(games),
      ...composedGroupedSaves(games),
      initial: (): RoomState => buildInitialState(games),
      decide: (state, command, identity) =>
        handleSpaceCommand(route, state, command, identity),
      reduce(state: RoomState, event: Message): RoomState {
        const ev = isMessageEnvelope(event) ? event : null;
        if (ev === null) return state;
        return reduce(state, ev);
      },
      connections: {
        schemaVersion: SPACE_ROOM_SCHEMA_VERSION,
        view: spaceConnectionView,
        availabilityChange: availabilityChangeOf(games, reduce),
        presenceCommand: spacePresenceCommand,
        presentActor: (actor) => isPresentSpaceClient(actor.clientId),
      },
      effects: {
        recover: (state) =>
          games.flatMap((game) => [...game.recoverEffects(state)]),
      },
    }),
    feedProjectors: [
      ...new Set(games.flatMap((game) => (game.feed ? [game.feed] : []))),
    ],
    heldGame: (state) => heldGame(games, state),
    recoverLocalEffects: (state) =>
      games.flatMap((game) => [...(game.recoverLocalEffects?.(state) ?? [])]),
    startScheduledCommand: scheduledCommands(games, random),
    prepareLocalCommand: (state, payload, at) =>
      games.reduce(
        (command, game) =>
          game.prepareLocalCommand?.(state, command, at, random) ?? command,
        payload
      ),
  };
}

function scheduledCommands(
  games: ReturnType<typeof gameModules>,
  random: Random
): NonNullable<SpaceModule['startScheduledCommand']> {
  return (state, payload, at, complete) => {
    for (const game of games) {
      const stop = game.startScheduledCommand?.(state, payload, {
        at,
        random,
        complete,
      });
      if (stop) return stop;
    }
    return null;
  };
}
