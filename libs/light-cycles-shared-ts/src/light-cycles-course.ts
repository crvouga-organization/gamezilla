import { LIGHT_CYCLES_CONFIG } from './light-cycles-config';
import {
  type LightCyclesCell,
  type LightCyclesHeading,
  stepCell,
} from './light-cycles-heading';

export type ArenaPreset =
  | 'labyrinth'
  | 'portals'
  | 'storm'
  | 'speedway'
  | 'tour';

export type Course = {
  readonly circuit?: true | undefined;
  readonly arena?: ArenaPreset | undefined;
  readonly gates?: true | undefined;
  readonly torus?: true | undefined;
  readonly overtime?: true | undefined;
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

const { width, height } = LIGHT_CYCLES_CONFIG;
const STORM_GRACE_TICKS = 60;
const STORM_STEP_TICKS = 45;
const STORM_WARNING_TICKS = 15;
const PRESETS: readonly ArenaPreset[] = [
  'labyrinth',
  'portals',
  'storm',
  'speedway',
  'tour',
];

export const GATES = {
  column: width / 2 - 4,
  row: height / 2 - 4,
  length: 8,
} as const;

function mirrored(x: number, y: number, w: number, h: number): CourseBlock[] {
  return [x, width - x - w].flatMap((left) =>
    [y, height - y - h].map((top) => ({ x: left, y: top, width: w, height: h }))
  );
}

function solidCells(blocks: readonly CourseBlock[]): ReadonlySet<number> {
  const solid = new Set<number>();
  for (const block of blocks)
    for (let y = block.y; y < block.y + block.height; y++)
      for (let x = block.x; x < block.x + block.width; x++)
        solid.add(y * width + x);
  return solid;
}

function portalExitMap(
  portals: readonly PortalPair[]
): ReadonlyMap<number, LightCyclesCell> {
  const exits = new Map<number, LightCyclesCell>();
  for (const pair of portals) {
    exits.set(pair.a.y * width + pair.a.x, pair.b);
    exits.set(pair.b.y * width + pair.b.x, pair.a);
  }
  return exits;
}

function speedCellMap(
  pads: readonly SpeedPad[]
): ReadonlyMap<number, LightCyclesHeading> {
  const cells = new Map<number, LightCyclesHeading>();
  for (const pad of pads)
    for (let y = pad.y; y < pad.y + pad.height; y++)
      for (let x = pad.x; x < pad.x + pad.width; x++)
        cells.set(y * width + x, pad.heading);
  return cells;
}

function layout(
  name: CourseLayoutName,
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
    solid: solidCells(blocks),
    portals,
    portalExits: portalExitMap(portals),
    speedPads,
    speedCells: speedCellMap(speedPads),
    storm: options.storm === true,
  };
}

const islands = layout('islands', {
  blocks: [...mirrored(12, 8, 4, 3), ...mirrored(4, 4, 2, 2)],
});
const switchbacks = layout('switchbacks', {
  blocks: [...mirrored(11, 10, 6, 2), ...mirrored(18, 7, 1, 5)],
});
const vault = layout('vault', {
  blocks: [
    ...mirrored(13, 8, 5, 2),
    ...mirrored(13, 10, 2, 2),
    ...mirrored(5, 12, 3, 1),
  ],
});
const labyrinth = layout('labyrinth', {
  blocks: [
    ...mirrored(15, 11, 3, 1),
    ...mirrored(13, 10, 1, 3),
    ...mirrored(4, 3, 4, 1),
    ...mirrored(4, 8, 2, 4),
    ...mirrored(11, 2, 1, 3),
  ],
});
const portals = layout('portals', {
  blocks: mirrored(15, 10, 2, 2),
  portals: [
    { id: 'A', a: { x: 6, y: 13 }, b: { x: 33, y: 14 } },
    { id: 'B', a: { x: 19, y: 4 }, b: { x: 20, y: 23 } },
  ],
});
const speedway = layout('speedway', {
  blocks: mirrored(12, 12, 2, 1),
  speedPads: [
    { x: 16, y: 3, width: 8, height: 1, heading: 'right' },
    { x: 16, y: 24, width: 8, height: 1, heading: 'left' },
    { x: 35, y: 10, width: 1, height: 8, heading: 'down' },
    { x: 4, y: 10, width: 1, height: 8, heading: 'up' },
    { x: 17, y: 11, width: 6, height: 1, heading: 'left' },
    { x: 17, y: 16, width: 6, height: 1, heading: 'right' },
  ],
});
const storm = layout('storm', {
  blocks: mirrored(14, 10, 2, 1),
  storm: true,
});

const FIXED_LAYOUTS: Readonly<Partial<Record<ArenaPreset, CourseLayout>>> = {
  labyrinth,
  portals,
  speedway,
  storm,
};

const CIRCUIT_ROTATION: readonly CourseLayout[] = [vault, islands, switchbacks];
const TOUR_ROTATION: readonly CourseLayout[] = [
  islands,
  labyrinth,
  portals,
  speedway,
  storm,
  vault,
];

export function courseLayout(arena: Arena): CourseLayout | undefined {
  if (arena.arena === 'tour')
    return TOUR_ROTATION[((arena.round ?? 1) - 1) % TOUR_ROTATION.length];
  if (arena.arena !== undefined) return FIXED_LAYOUTS[arena.arena];
  if (!arena.circuit) return undefined;
  return CIRCUIT_ROTATION[(arena.round ?? 1) % CIRCUIT_ROTATION.length];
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
  const active = courseLayout(arena)?.storm === true;
  const maxInset = stormLimit(arena);
  const inset = arena.storm ?? 0;
  if (!active || arena.phase !== 'running')
    return { active, inset, maxInset, expectedInset: 0, warning: false };
  const tick = arena.phaseTick ?? 0;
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

function hasStandardSize(arena: Arena): boolean {
  return arena.width === width && arena.height === height;
}

export function validCourse(arena: Arena & { trails: string }): boolean {
  if (arena.circuit && arena.arena) return false;
  if (arena.gates && arena.torus) return false;
  if (!(arena.circuit || arena.arena || arena.gates)) return true;
  if (!hasStandardSize(arena)) return false;
  const current = courseLayout(arena);
  return current === undefined || layoutCellsEmpty(current, arena.trails);
}

function wrapCoordinate(value: number, limit: number): number {
  return ((value % limit) + limit) % limit;
}

function wrapGate(arena: Arena, cell: LightCyclesCell): LightCyclesCell {
  const { x, y } = cell;
  if (y >= GATES.row && y < GATES.row + GATES.length) {
    if (x === -1) return { x: arena.width - 1, y };
    if (x === arena.width) return { x: 0, y };
  }
  if (x >= GATES.column && x < GATES.column + GATES.length) {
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
  };
}

function isArenaPreset(value: string): value is ArenaPreset {
  return PRESETS.some((preset) => preset === value);
}

export function courseChoice(state: Course, choice: string): Course | null {
  const flags = courseOf(state);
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
      return /^[1-9]$/.test(choice) ? flags : null;
  }
}
