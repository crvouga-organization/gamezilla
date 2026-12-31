import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import type {
  SimulationRoomModule,
  SimulationRoomParts,
} from '@product/game-session-harness/room-module-changes';
import {
  passingOn,
  withRuntime,
  withSnapshots,
} from '@product/game-session-harness/room-module-changes';
import { connectSimulationRoomFixture } from '@product/game-session-harness/simulation-room-presentation';
import {
  LIGHT_CYCLES_NETWORK,
  LIGHT_CYCLES_NETWORK_TARGET,
  lightCyclesNetworkSystem,
} from '@product/light-cycles-harness/light-cycles-network-system';
import {
  PONG_NETWORK,
  PONG_NETWORK_TARGET,
  pongNetworkSystem,
} from '@product/pong-harness/pong-network-system';

type Connect = NonNullable<SimulationRoomParts['connect']>;
type View = Parameters<Parameters<Connect>[1]['changed']>[0];
type Actors = Parameters<
  NonNullable<
    ReturnType<
      NonNullable<SimulationRoomModule['live']>['start']
    >['presenceChanged']
  >
>[0];

const PONG_PEOPLE = 3;
const ARENAS_BETWEEN_REPEATS = 5;
const VIEWS_BETWEEN_JUMPS = 40;
const VIEWS_PER_JUMP = 10;

function withPresence(
  told: () => (actors: Actors) => Actors
): NonNullable<SimulationRoomParts['module']> {
  return (module) =>
    withRuntime(module, (start) => (ports) => {
      const runtime = passingOn(start(ports));
      const change = told();
      return {
        ...runtime,
        presenceChanged: (actors) => runtime.presenceChanged(change(actors)),
      };
    });
}

function withViews(shown: () => (view: View) => View): Connect {
  return (game, options) => {
    const change = shown();
    return connectSimulationRoomFixture(game, {
      ...options,
      changed: (view) => options.changed(change(view)),
    });
  };
}

function everybodySeenSoFar(): (actors: Actors) => Actors {
  const seen = new Map<string, Actors[number]>();
  return (actors) => {
    for (const actor of actors) seen.set(actor.id, actor);
    return [...seen.values()];
  };
}

function repeatsArenas(module: SimulationRoomModule): SimulationRoomModule {
  const told = { count: 0, state: '' };
  return withSnapshots(module, (snapshot) => {
    told.count += 1;
    const state =
      told.count % ARENAS_BETWEEN_REPEATS === 0 ? told.state : snapshot.state;
    told.state = state;
    return { ...snapshot, state };
  });
}

function staysWhereItWasLost(): (view: View) => View {
  const last: { position: string | null; lost: boolean } = {
    position: null,
    lost: false,
  };
  return (view) => {
    if (view.stale && last.position !== null) last.lost = true;
    if (!last.lost) last.position = view.position;
    return last.lost ? { ...view, position: last.position } : view;
  };
}

function jumpsBack(): (view: View) => View {
  const positions: string[] = [];
  return (view) => {
    if (view.position === null) return view;
    positions.push(view.position);
    if (positions.length % VIEWS_BETWEEN_JUMPS !== 0) return view;
    const position = positions.at(-VIEWS_PER_JUMP) ?? view.position;
    return { ...view, position };
  };
}

function staysBehind(): (view: View) => View {
  const once = { live: false, behind: false };
  return (view) => {
    if (!view.stale) once.live = true;
    else if (once.live) once.behind = true;
    return { ...view, stale: view.stale || once.behind };
  };
}

function pongDefect(
  name: string,
  breaks: 'interruptions' | 'recovery',
  parts: SimulationRoomParts
): KnownDefect {
  return {
    name,
    breaks: `pong-room.${breaks}`,
    faulty: systemTarget({
      ...PONG_NETWORK,
      id: `${PONG_NETWORK.id}@${breaks}`,
      system: pongNetworkSystem(parts),
    }),
    correct: PONG_NETWORK_TARGET,
  };
}

function lightCyclesDefect(
  name: string,
  breaks: string,
  parts: SimulationRoomParts
): KnownDefect {
  return {
    name,
    breaks,
    faulty: systemTarget({
      ...LIGHT_CYCLES_NETWORK,
      id: `${LIGHT_CYCLES_NETWORK.id}@${breaks}`,
      system: lightCyclesNetworkSystem(parts),
    }),
    correct: LIGHT_CYCLES_NETWORK_TARGET,
  };
}

export const ROOM_DEFECTS: readonly KnownDefect[] = [
  pongDefect('a court that waits for a missing watcher', 'interruptions', {
    module: withPresence(
      () => (actors) => (actors.length < PONG_PEOPLE ? [] : actors)
    ),
  }),
  pongDefect(
    'a screen that keeps the court it showed when its connection was lost',
    'recovery',
    { connect: withViews(staysWhereItWasLost) }
  ),
  lightCyclesDefect(
    'a room that tells an old arena as the next one',
    'authoritative-arena',
    { module: repeatsArenas }
  ),
  lightCyclesDefect(
    'a room that does not notice that a rider left',
    'absent-riders',
    { module: withPresence(everybodySeenSoFar) }
  ),
  lightCyclesDefect('a screen that jumps back', 'devices-stay-valid', {
    connect: withViews(jumpsBack),
  }),
  lightCyclesDefect(
    'a screen that says it is behind for good once it was',
    'devices-converge',
    { connect: withViews(staysBehind) }
  ),
];
