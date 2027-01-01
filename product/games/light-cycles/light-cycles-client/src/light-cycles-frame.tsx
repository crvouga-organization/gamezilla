import { plural, t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import { deferredComponent } from '@platform/async-client/deferred-component';
import {
  type GameFrame,
  type GameFrameAction,
  type GameFrameBoardProps,
  type GameFrameBoardSession,
  standingsByScore,
} from '@platform/turn-game-shared/game-frame';
import type { GameSimulationControls } from '@platform/turn-game-shared/game-presentation';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { TrailPreview } from '@product/game-board-ui-client/race';
import {
  LIGHT_CYCLES_CONFIG,
  LIGHT_CYCLES_RIDERS,
  LIGHT_CYCLES_SEATS,
  type LightCyclesRiderCount,
} from '@product/light-cycles-shared/light-cycles-config';
import {
  courseChoice,
  courseLayout,
  stormSnapshot,
} from '@product/light-cycles-shared/light-cycles-course';
import {
  lightCyclesDuelShared,
  lightCyclesQuadShared,
  lightCyclesTrioShared,
} from '@product/light-cycles-shared/light-cycles-game';
import {
  arenaGates,
  arenaSizeOf,
  CIRCUIT_NAMES,
  lightCyclesSpawn,
  TOUR_NAMES,
} from '@product/light-cycles-shared/light-cycles-spawns';
import type { LightCyclesState } from '@product/light-cycles-shared/light-cycles-state';
import type { JSX } from '@solidjs/web';
import { createMemo, merge } from 'solid-js';
import { winsText } from './light-cycles-course-label';
import { decodeLightCycles, sameArena } from './light-cycles-decode';
import { roundStatus, steeringLine } from './light-cycles-view';

export const DeferredLightCyclesBoardView = deferredComponent(
  () => import('./light-cycles-board-view'),
  'LightCyclesBoardView'
);

type PositionReader = (position: string) => LightCyclesState | null;

function roundWins(state: LightCyclesState | null, side: GameSide): number {
  if (state === null) return 0;
  return state.scores[state.seats.indexOf(side)] ?? 0;
}

function arenaStatus(state: LightCyclesState): string {
  return roundStatus(state);
}

function rideHere(
  controls: GameSimulationControls | undefined
): GameFrameAction[] {
  const claim = controls?.claim;
  const own = controls?.sides[0] ?? controls?.elsewhere?.[0];
  if (claim === undefined || own === undefined) return [];
  if (controls?.elsewhere?.includes(own) !== true) return [];
  return [
    {
      id: 'ride-here',
      intent: 'take-control',
      label: t`Ride from this device`,
      enabled: true,
      run: () => claim(),
    },
  ];
}

function roomBoard(source: GameFrameBoardProps) {
  const room = useSpaceSessionStatus();
  if (!room) return source;
  const waiting = () => room.paused === true && source.simulation !== undefined;
  const position = createMemo<string>((last) =>
    waiting() && last !== undefined ? last : source.position
  );
  return merge(source, {
    get position() {
      return position();
    },
    get simulation() {
      const controls = source.simulation;
      if (!waiting() || !controls) return controls;
      return { ...controls, paused: true, sides: [] };
    },
  });
}

function lightCyclesBoard(
  source: GameFrameBoardProps,
  readPosition: PositionReader
): GameFrameBoardSession<JSX.Element> {
  const props = roomBoard(source);
  const board = createMemo(() => readPosition(props.position), {
    equals: (a, b) =>
      a === b ||
      (a !== null && b !== null && a.phase !== 'round-over' && sameArena(a, b)),
  });
  const line = createMemo(() => {
    if (props.simulation?.paused || props.simulation?.stale)
      return props.viewer
        ? t`${LIGHT_CYCLES_RIDERS[props.viewer].name} · Reconnecting…`
        : t`Reconnecting…`;
    const state = board();
    return state === null ? null : steeringLine(state, props.simulation);
  });
  return {
    Board: () => DeferredLightCyclesBoardView(props),
    actions: () => (props.simulation?.paused ? [] : rideHere(props.simulation)),
    line,
  };
}

function positionReader(): PositionReader {
  let latest: { position: string; state: LightCyclesState | null } | undefined;
  return (position: string): LightCyclesState | null => {
    if (latest === undefined || latest.position !== position)
      latest = { position, state: decodeLightCycles(position) };
    return latest.state;
  };
}

function lightCyclesPlayers(
  count: LightCyclesRiderCount
): GameFrame<JSX.Element>['players'] {
  return {
    min: 2,
    max: 4,
    default: count,
    modes: {
      2: lightCyclesDuelShared.id,
      3: lightCyclesTrioShared.id,
      4: lightCyclesQuadShared.id,
    },
  };
}

function coursePreview(read: PositionReader, key: string) {
  return (position: string) => {
    const state = read(position);
    const { width, height } = state ?? LIGHT_CYCLES_CONFIG;
    const course = courseChoice({}, key) ?? {};
    const count = state?.riders.length ?? 2;
    const rotation =
      course.arena === 'tour'
        ? TOUR_NAMES
        : course.circuit
          ? CIRCUIT_NAMES
          : ['single'];
    return rotation.map((_, index) => {
      const arena = { width, height, ...course, round: index + 1 };
      const layout = courseLayout(arena);
      assert.inRange(count, 2, 4, 'preview rider count');
      const starts = Array.from({ length: count }, (_, seat) =>
        lightCyclesSpawn(arena, count, seat, index + 1)
      );
      return (
        <TrailPreview
          starts={starts}
          course={{
            width,
            height,
            barriers: layout?.blocks,
            portals: layout?.portals,
            speedPads: layout?.speedPads,
            storm: layout?.storm
              ? stormSnapshot({ ...arena, storm: 3 })
              : undefined,
            gates: state?.gates ? arenaGates(arena) : undefined,
            torus: state?.torus,
          }}
        />
      );
    });
  };
}
function arenaOption(readPosition: PositionReader) {
  return {
    kind: 'choice' as const,
    id: 'arena',
    label: () => t`Arena`,
    default: 'open',
    options: [
      {
        value: 'open',
        preview: coursePreview(readPosition, 'open'),
        label: () => t`Open grid`,
      },
      {
        value: 'labyrinth',
        preview: coursePreview(readPosition, 'labyrinth'),
        label: () => t`Labyrinth`,
      },
      {
        value: 'portals',
        preview: coursePreview(readPosition, 'portals'),
        label: () => t`Warp portals`,
      },
      {
        value: 'speedway',
        preview: coursePreview(readPosition, 'speedway'),
        label: () => t`Speedway`,
      },
      {
        value: 'storm',
        preview: coursePreview(readPosition, 'storm'),
        label: () => t`Storm zone`,
      },
      {
        value: 'circuit',
        preview: coursePreview(readPosition, 'circuit'),
        label: () => t`Circuit`,
      },
      {
        value: 'tour',
        preview: coursePreview(readPosition, 'tour'),
        label: () => t`Grand tour`,
      },
    ],
    read: (position: string) => {
      const state = readPosition(position);
      return state?.arena ?? (state?.circuit ? 'circuit' : 'open');
    },
    encode: String,
  };
}

function edgesOption(readPosition: PositionReader) {
  return {
    kind: 'choice' as const,
    id: 'edges',
    label: () => t`Edges`,
    default: 'walls',
    options: [
      { value: 'walls', label: () => t`Solid walls` },
      { value: 'gates', label: () => t`Gates · cross to opposite edge` },
      { value: 'torus', label: () => t`Torus · wrap around every edge` },
    ],
    read: (position: string) => {
      const state = readPosition(position);
      return state?.torus ? 'torus' : state?.gates ? 'gates' : 'walls';
    },
    encode: String,
  };
}

function speedOption(readPosition: PositionReader) {
  return {
    kind: 'choice' as const,
    id: 'speed',
    label: () => t`Speed`,
    default: 'classic',
    options: [
      { value: 'chill', label: () => t`Chill · tactical pace` },
      { value: 'classic', label: () => t`Classic · 10 steps/s` },
      { value: 'hyper', label: () => t`Hyper · 15 steps/s` },
    ],
    read: (position: string) => readPosition(position)?.speed ?? 'classic',
    encode: String,
  };
}

function trailsOption(readPosition: PositionReader) {
  return {
    kind: 'choice' as const,
    id: 'trails',
    label: () => t`Trails`,
    default: 'infinite',
    options: [
      { value: 'infinite', label: () => t`Infinite · classic walls` },
      { value: 'finite', label: () => t`Decaying · 24-cell tails` },
    ],
    read: (position: string) =>
      readPosition(position)?.trailLimit === undefined ? 'infinite' : 'finite',
    encode: String,
  };
}

function sizeOption(readPosition: PositionReader) {
  return {
    kind: 'choice' as const,
    id: 'size',
    label: () => t`Arena size`,
    default: 'standard-size',
    options: [
      { value: 'compact', label: () => t`Compact · 28×20` },
      { value: 'standard-size', label: () => t`Standard · 40×28` },
      { value: 'grand', label: () => t`Grand · 52×36` },
    ],
    read: (position: string) => {
      const state = readPosition(position);
      const size = state === null ? null : arenaSizeOf(state);
      return size === 'compact'
        ? 'compact'
        : size === 'grand'
          ? 'grand'
          : 'standard-size';
    },
    encode: String,
  };
}

function lightCyclesOptions(
  readPosition: PositionReader
): GameFrame<JSX.Element>['options'] {
  return [
    {
      kind: 'count',
      id: 'target-score',
      label: () => t`Rounds to win`,
      min: 1,
      max: 9,
      default: LIGHT_CYCLES_CONFIG.targetScore,
      read: (position) =>
        readPosition(position)?.targetScore ?? LIGHT_CYCLES_CONFIG.targetScore,
      encode: String,
    },
    {
      kind: 'choice',
      id: 'finish',
      label: () => t`Match rule`,
      default: 'standard',
      options: [
        { value: 'standard', label: () => t`First to target` },
        { value: 'overtime', label: () => t`Win by two` },
      ],
      read: (position) =>
        readPosition(position)?.overtime ? 'overtime' : 'standard',
      encode: String,
    },
    arenaOption(readPosition),
    edgesOption(readPosition),
    speedOption(readPosition),
    trailsOption(readPosition),
    sizeOption(readPosition),
    {
      kind: 'choice',
      id: 'powers',
      label: () => t`Power-ups`,
      default: 'powers-off',
      options: [
        { value: 'powers-off', label: () => t`Off` },
        {
          value: 'powers-standard',
          label: () => t`Standard · pickups and boost`,
        },
        {
          value: 'powers-overdrive',
          label: () => t`Overdrive · faster pickup rotation`,
        },
      ],
      read: (position) => 'powers-' + (readPosition(position)?.powers ?? 'off'),
      encode: String,
    },
  ];
}

function lightCyclesSeats(
  readPosition: PositionReader
): GameFrame<JSX.Element>['seats'] {
  return {
    stat: (position, side) => ({
      label: t`Wins`,
      value: String(roundWins(readPosition(position), side)),
    }),
    facts: (position, side) => roundFacts(readPosition(position), side),
    out: (position, side) => {
      const state = readPosition(position);
      return (
        state !== null &&
        state.phase !== 'completed' &&
        state.riders.find((rider) => rider.seat === side)?.alive === false
      );
    },
  };
}

export function lightCyclesFrame(
  count: LightCyclesRiderCount
): GameFrame<JSX.Element> {
  const sides = LIGHT_CYCLES_SEATS[count];
  const readPosition = positionReader();
  return {
    drawOffers: false,
    playfield: 'arena',
    players: lightCyclesPlayers(count),
    presets: [
      { id: 'open', label: () => t`Open` },
      {
        id: 'labyrinth',
        label: () => t`Labyrinth`,
        option: { group: 'arena', value: 'labyrinth' },
      },
      {
        id: 'portals',
        label: () => t`Portals`,
        option: { group: 'arena', value: 'portals' },
      },
    ],
    options: lightCyclesOptions(readPosition),
    seats: lightCyclesSeats(readPosition),
    target: (position) => {
      const state = readPosition(position);
      return state?.overtime
        ? t`${winsText(state.targetScore)} · lead by two`
        : t`First to ${state?.targetScore ?? LIGHT_CYCLES_CONFIG.targetScore}`;
    },
    createBoard: (props) => lightCyclesBoard(props, readPosition),
    turnStatus: (position) => {
      const state = readPosition(position);
      return state === null ? null : arenaStatus(state);
    },
    result: (position, winner) => {
      const state = readPosition(position);
      return {
        scoreLabel: t`Round wins`,
        standings: standingsByScore({
          winner,
          sides,
          score: (side) => roundWins(state, side),
          best: 'highest',
        }),
      };
    },
  };
}

function roundFacts(state: LightCyclesState | null, side: GameSide) {
  if (!state || !(state.phase === 'completed' || state.phase === 'round-over'))
    return [];
  const index = state.seats.indexOf(side);
  const rider = state.riders[index];
  if (!rider) return [];
  const mark = String(index);
  let cells = 0;
  for (const cell of state.trails) if (cell === mark) cells++;
  const stats = [
    plural(cells, { one: '# trail cell', other: '# trail cells' }),
  ];
  const drive = rider.drive;
  if (drive) {
    assert.positive(
      LIGHT_CYCLES_CONFIG.tickRate,
      'light cycles tickRate must be positive'
    );
    const seconds = (drive.ticks / LIGHT_CYCLES_CONFIG.tickRate).toFixed(1);
    stats.push(
      t`${seconds} s survived`,
      plural(drive.cutoffs, { one: '# cutoff', other: '# cutoffs' }),
      plural(drive.used, { one: '# pickup', other: '# pickups' })
    );
  }
  return stats;
}
