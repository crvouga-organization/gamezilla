import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  LIGHT_CYCLES_CONFIG,
  type LightCyclesSpeed,
} from './light-cycles-config';
import {
  type LightCyclesCell,
  type LightCyclesHeading,
  stepCell,
} from './light-cycles-heading';
import { arenaGates, arenaSizeOf } from './light-cycles-spawns';

export type ArenaPreset = (typeof PRESETS)[number];

export type Course = {
  readonly powers?: 'standard' | 'overdrive' | undefined;
  readonly circuit?: true | undefined;
  readonly arena?: ArenaPreset | undefined;
  readonly gates?: true | undefined;
  readonly torus?: true | undefined;
  readonly overtime?: true | undefined;
  readonly speed?: LightCyclesSpeed | undefined;
  readonly trailLimit?: number | undefined;
};

type Arena = Course & {
  readonly width: number;
  readonly height: number;
  readonly round?: number;
  readonly storm?: number | undefined;
};

export type CourseBlock = LightCyclesCell & {
  readonly width: number;
  readonly height: number;
};

export type PortalPair = {
  readonly id: 'A' | 'B';
  readonly a: LightCyclesCell;
  readonly b: LightCyclesCell;
};

export type SpeedPad = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly heading: LightCyclesHeading;
};

export type CourseLayoutName =
  | 'islands'
  | 'switchbacks'
  | 'vault'
  | 'labyrinth'
  | 'portals'
  | 'speedway'
  | 'storm';

export type CourseLayout = {
  readonly name: CourseLayoutName;
  readonly blocks: readonly CourseBlock[];
  readonly solid: ReadonlySet<number>;
  readonly portals: readonly PortalPair[];
  readonly portalExits: ReadonlyMap<number, LightCyclesCell>;
  readonly speedPads: readonly SpeedPad[];
  readonly speedCells: ReadonlyMap<number, LightCyclesHeading>;
  readonly storm: boolean;
};

export type StormSnapshot = {
  readonly active: boolean;
  readonly inset: number;
  readonly maxInset: number;
  readonly expectedInset: number;
  readonly warning: boolean;
};

const BASE_W = LIGHT_CYCLES_CONFIG.width;
const BASE_H = LIGHT_CYCLES_CONFIG.height;
const STORM_GRACE_TICKS = 60;
const STORM_STEP_TICKS = 45;
const STORM_WARNING_TICKS = 15;
const FINITE_TRAIL_LIMIT = 24;
const PRESETS = ['labyrinth', 'portals', 'storm', 'speedway', 'tour'] as const;

export const GATES = arenaGates(LIGHT_CYCLES_CONFIG);

function scaleX(value: number, w: number): number {
  return w === BASE_W ? value : Math.round((value * w) / BASE_W);
}

function scaleY(value: number, h: number): number {
  return h === BASE_H ? value : Math.round((value * h) / BASE_H);
}

function mirrored(
  w: number,
  h: number,
  [x, y, bw, bh]: readonly [number, number, number, number]
): CourseBlock[] {
  const sx = scaleX(x, w);
  const sy = scaleY(y, h);
  const sw = Math.max(1, scaleX(bw, w));
  const sh = Math.max(1, scaleY(bh, h));
  return [sx, w - sx - sw].flatMap((left) =>
    [sy, h - sy - sh].map((top) => ({ x: left, y: top, width: sw, height: sh }))
  );
}

function solidCells(
  blocks: readonly CourseBlock[],
  w: number
): ReadonlySet<number> {
  const solid = new Set<number>();
  for (const block of blocks)
    for (let y = block.y; y < block.y + block.height; y++)
      for (let x = block.x; x < block.x + block.width; x++)
        solid.add(y * w + x);
  return solid;
}

function portalExitMap(
  portals: readonly PortalPair[],
  w: number
): ReadonlyMap<number, LightCyclesCell> {
  const exits = new Map<number, LightCyclesCell>();
  for (const pair of portals) {
    exits.set(pair.a.y * w + pair.a.x, pair.b);
    exits.set(pair.b.y * w + pair.b.x, pair.a);
  }
  return exits;
}

function speedCellMap(
  pads: readonly SpeedPad[],
  w: number
): ReadonlyMap<number, LightCyclesHeading> {
  const cells = new Map<number, LightCyclesHeading>();
  for (const pad of pads)
    for (let y = pad.y; y < pad.y + pad.height; y++)
      for (let x = pad.x; x < pad.x + pad.width; x++)
        cells.set(y * w + x, pad.heading);
  return cells;
}

function buildLayout(
  name: CourseLayoutName,
  w: number,
  options: {
    readonly blocks?: readonly CourseBlock[];
    readonly portals?: readonly PortalPair[];
    readonly speedPads?: readonly SpeedPad[];
    readonly storm?: boolean;
  }
): CourseLayout {
  const blocks = options.blocks ?? [];
  const portals = options.portals ?? [];
  const speedPads = options.speedPads ?? [];
  return {
    name,
    blocks,
    solid: solidCells(blocks, w),
    portals,
    portalExits: portalExitMap(portals, w),
    speedPads,
    speedCells: speedCellMap(speedPads, w),
    storm: options.storm === true,
  };
}

function portalPair(
  id: 'A' | 'B',
  w: number,
  h: number,
  [x, y]: readonly [number, number]
): PortalPair {
  const ax = scaleX(x, w);
  const ay = scaleY(y, h);
  return { id, a: { x: ax, y: ay }, b: { x: w - 1 - ax, y: h - 1 - ay } };
}

function speedwayPads(w: number, h: number): readonly SpeedPad[] {
  const hLen = Math.max(4, scaleX(8, w));
  const hLeft = Math.floor((w - hLen) / 2);
  const vLen = Math.max(4, scaleY(8, h));
  const vTop = Math.floor((h - vLen) / 2);
  const innerLen = Math.max(4, scaleX(6, w));
  const innerLeft = Math.floor((w - innerLen) / 2);
  const topY = scaleY(3, h);
  const sideX = scaleX(4, w);
  const innerY = scaleY(11, h);
  return [
    { x: hLeft, y: topY, width: hLen, height: 1, heading: 'right' },
    { x: hLeft, y: h - 1 - topY, width: hLen, height: 1, heading: 'left' },
    { x: w - 1 - sideX, y: vTop, width: 1, height: vLen, heading: 'down' },
    { x: sideX, y: vTop, width: 1, height: vLen, heading: 'up' },
    { x: innerLeft, y: innerY, width: innerLen, height: 1, heading: 'left' },
    {
      x: innerLeft,
      y: h - 1 - innerY,
      width: innerLen,
      height: 1,
      heading: 'right',
    },
  ];
}

function createNamedLayout(
  name: CourseLayoutName,
  w: number,
  h: number
): CourseLayout {
  switch (name) {
    case 'islands':
      return buildLayout(name, w, {
        blocks: [
          ...mirrored(w, h, [12, 8, 4, 3]),
          ...mirrored(w, h, [4, 4, 2, 2]),
        ],
      });
    case 'switchbacks':
      return buildLayout(name, w, {
        blocks: [
          ...mirrored(w, h, [11, 10, 6, 2]),
          ...mirrored(w, h, [18, 7, 1, 5]),
        ],
      });
    case 'vault':
      return buildLayout(name, w, {
        blocks: [
          ...mirrored(w, h, [13, 8, 5, 2]),
          ...mirrored(w, h, [13, 10, 2, 2]),
          ...mirrored(w, h, [5, 12, 3, 1]),
        ],
      });
    case 'labyrinth':
      return buildLayout(name, w, {
        blocks: [
          ...mirrored(w, h, [15, 11, 3, 1]),
          ...mirrored(w, h, [13, 10, 1, 3]),
          ...mirrored(w, h, [4, 3, 4, 1]),
          ...mirrored(w, h, [4, 8, 2, 4]),
          ...mirrored(w, h, [11, 2, 1, 3]),
        ],
      });
    case 'portals':
      return buildLayout(name, w, {
        blocks: mirrored(w, h, [15, 10, 2, 2]),
        portals: [
          portalPair('A', w, h, [6, 13]),
          portalPair('B', w, h, [19, 4]),
        ],
      });
    case 'speedway':
      return buildLayout(name, w, {
        blocks: mirrored(w, h, [12, 12, 2, 1]),
        speedPads: speedwayPads(w, h),
      });
    case 'storm':
      return buildLayout(name, w, {
        blocks: mirrored(w, h, [14, 10, 2, 1]),
        storm: true,
      });
  }
}

const LAYOUT_CACHE = new Map<string, CourseLayout>();

function cachedLayout(
  name: CourseLayoutName,
  w: number,
  h: number
): CourseLayout {
  const key = `${w}x${h}:${name}`;
  let found = LAYOUT_CACHE.get(key);
  if (found === undefined) {
    found = createNamedLayout(name, w, h);
    LAYOUT_CACHE.set(key, found);
  }
  return found;
}

const CIRCUIT_NAMES: readonly CourseLayoutName[] = [
  'vault',
  'islands',
  'switchbacks',
];
const TOUR_NAMES: readonly CourseLayoutName[] = [
  'islands',
  'labyrinth',
  'portals',
  'speedway',
  'storm',
  'vault',
];

function layoutNameFor(arena: Arena): CourseLayoutName | undefined {
  if (arena.arena === 'tour') {
    assert.positiveInteger(TOUR_NAMES.length, 'tour catalog non-empty');
    return TOUR_NAMES[((arena.round ?? 1) - 1) % TOUR_NAMES.length];
  }
  if (arena.arena !== undefined) return arena.arena;
  if (!arena.circuit) return undefined;
  assert.positiveInteger(CIRCUIT_NAMES.length, 'circuit catalog non-empty');
  return CIRCUIT_NAMES[(arena.round ?? 1) % CIRCUIT_NAMES.length];
}

export function courseLayout(arena: Arena): CourseLayout | undefined {
  const name = layoutNameFor(arena);
  return name === undefined
    ? undefined
    : cachedLayout(name, arena.width, arena.height);
}

function stormLimit(arena: {
  readonly width: number;
  readonly height: number;
}) {
  return Math.max(
    0,
    Math.min(
      Math.floor((arena.width - 10) / 2),
      Math.floor((arena.height - 8) / 2)
    )
  );
}

function stormTicksWarning(
  phaseTick: number,
  inset: number,
  maxInset: number
): boolean {
  if (inset >= maxInset) return false;
  if (phaseTick < STORM_GRACE_TICKS)
    return phaseTick >= STORM_GRACE_TICKS - STORM_WARNING_TICKS;
  const elapsed = (phaseTick - STORM_GRACE_TICKS) % STORM_STEP_TICKS;
  return elapsed >= STORM_STEP_TICKS - STORM_WARNING_TICKS;
}

export function stormSnapshot(
  arena: Arena & { readonly phase?: string; readonly phaseTick?: number }
): StormSnapshot {
  const stormCourse = courseLayout(arena)?.storm === true;
  const finite = arena.trailLimit !== undefined;
  const active = stormCourse || finite;
  const maxInset = finite
    ? Math.ceil(Math.min(arena.width, arena.height) / 2)
    : stormLimit(arena);
  const inset = arena.storm ?? 0;
  if (!active || arena.phase !== 'running')
    return { active, inset, maxInset, expectedInset: 0, warning: false };
  const tick =
    (arena.phaseTick ?? 0) -
    (stormCourse ? 0 : 60 * LIGHT_CYCLES_CONFIG.tickRate - STORM_GRACE_TICKS);
  const expectedInset =
    tick < STORM_GRACE_TICKS
      ? 0
      : Math.min(
          maxInset,
          Math.floor((tick - STORM_GRACE_TICKS) / STORM_STEP_TICKS) + 1
        );
  return {
    active,
    inset,
    maxInset,
    expectedInset,
    warning: stormTicksWarning(tick, inset, maxInset),
  };
}

export function inStorm(arena: Arena, cell: LightCyclesCell): boolean {
  const inset = arena.storm ?? 0;
  if (inset <= 0) return false;
  return (
    cell.x < inset ||
    cell.y < inset ||
    cell.x >= arena.width - inset ||
    cell.y >= arena.height - inset
  );
}

function layoutCellsEmpty(current: CourseLayout, trails: string): boolean {
  for (const index of current.solid) if (trails[index] !== '.') return false;
  for (const index of current.portalExits.keys())
    if (trails[index] !== '.') return false;
  return true;
}

function validFlags(arena: Arena): boolean {
  if (arena.circuit && arena.arena) return false;
  if (arena.gates && arena.torus) return false;
  if (
    arena.trailLimit !== undefined &&
    (!Number.isSafeInteger(arena.trailLimit) ||
      arena.trailLimit < 6 ||
      arena.trailLimit > 80)
  )
    return false;
  return true;
}
export function validCourse(arena: Arena & { trails: string }): boolean {
  if (!validFlags(arena)) return false;
  if (!(arena.circuit || arena.arena || arena.gates)) return true;
  if (arenaSizeOf(arena) === null) return false;
  const current = courseLayout(arena);
  return current === undefined || layoutCellsEmpty(current, arena.trails);
}

function wrapCoordinate(value: number, limit: number): number {
  assert.positiveInteger(limit, 'wrap limit must be positive int');
  return ((value % limit) + limit) % limit;
}

function wrapGate(arena: Arena, cell: LightCyclesCell): LightCyclesCell {
  const gates = arenaGates(arena);
  const { x, y } = cell;
  if (y >= gates.row && y < gates.row + gates.length) {
    if (x === -1) return { x: arena.width - 1, y };
    if (x === arena.width) return { x: 0, y };
  }
  if (x >= gates.column && x < gates.column + gates.length) {
    if (y === -1) return { x, y: arena.height - 1 };
    if (y === arena.height) return { x, y: 0 };
  }
  return cell;
}

export function gateExit(arena: Arena, cell: LightCyclesCell): LightCyclesCell {
  if (arena.torus)
    return {
      x: wrapCoordinate(cell.x, arena.width),
      y: wrapCoordinate(cell.y, arena.height),
    };
  return arena.gates ? wrapGate(arena, cell) : cell;
}

function insideBounds(arena: Arena, cell: LightCyclesCell): boolean {
  return (
    cell.x >= 0 && cell.y >= 0 && cell.x < arena.width && cell.y < arena.height
  );
}

export function stepDestination(
  arena: Arena,
  cell: LightCyclesCell,
  heading: LightCyclesHeading
): LightCyclesCell {
  const next = gateExit(arena, stepCell(cell, heading));
  if (!insideBounds(arena, next)) return next;
  const paired = courseLayout(arena)?.portalExits.get(
    next.y * arena.width + next.x
  );
  return paired === undefined
    ? next
    : gateExit(arena, stepCell(paired, heading));
}

export function speedPadHeading(
  arena: Arena,
  cell: LightCyclesCell
): LightCyclesHeading | undefined {
  if (!insideBounds(arena, cell)) return undefined;
  return courseLayout(arena)?.speedCells.get(cell.y * arena.width + cell.x);
}

export function courseOf(state: Course): Course {
  return {
    ...(state.circuit ? { circuit: true } : {}),
    ...(state.arena ? { arena: state.arena } : {}),
    ...(state.gates ? { gates: true } : {}),
    ...(state.torus ? { torus: true } : {}),
    ...(state.overtime ? { overtime: true } : {}),
    ...(state.powers ? { powers: state.powers } : {}),
    ...(state.speed ? { speed: state.speed } : {}),
    ...(state.trailLimit !== undefined ? { trailLimit: state.trailLimit } : {}),
  };
}

function isArenaPreset(value: string): value is ArenaPreset {
  return PRESETS.some((preset) => preset === value);
}

function paceOrTrailChoice(flags: Course, choice: string): Course | null {
  switch (choice) {
    case 'chill':
      return courseOf({ ...flags, speed: 'chill' });
    case 'classic':
      return courseOf({ ...flags, speed: undefined });
    case 'hyper':
      return courseOf({ ...flags, speed: 'hyper' });
    case 'finite':
      return courseOf({ ...flags, trailLimit: FINITE_TRAIL_LIMIT });
    case 'infinite':
      return courseOf({ ...flags, trailLimit: undefined });
    case 'compact':
    case 'standard-size':
    case 'grand':
      return flags;
    default:
      return /^[1-9]$/.test(choice) ? flags : null;
  }
}

export function courseChoice(state: Course, choice: string): Course | null {
  const flags = courseOf(state);
  if (choice.startsWith('powers-')) return powerChoice(flags, choice);
  if (isArenaPreset(choice))
    return courseOf({ ...flags, circuit: undefined, arena: choice });
  switch (choice) {
    case 'circuit':
      return courseOf({ ...flags, circuit: true, arena: undefined });
    case 'open':
      return courseOf({ ...flags, circuit: undefined, arena: undefined });
    case 'gates':
      return courseOf({ ...flags, gates: true, torus: undefined });
    case 'torus':
      return courseOf({ ...flags, torus: true, gates: undefined });
    case 'walls':
      return courseOf({ ...flags, gates: undefined, torus: undefined });
    case 'overtime':
      return courseOf({ ...flags, overtime: true });
    case 'standard':
      return courseOf({ ...flags, overtime: undefined });
    default:
      return paceOrTrailChoice(flags, choice);
  }
}

function powerChoice(flags: Course, choice: string): Course | null {
  switch (choice) {
    case 'powers-off':
      return courseOf({ ...flags, powers: undefined });
    case 'powers-standard':
      return { ...flags, powers: 'standard' };
    case 'powers-overdrive':
      return { ...flags, powers: 'overdrive' };
    default:
      return null;
  }
}
