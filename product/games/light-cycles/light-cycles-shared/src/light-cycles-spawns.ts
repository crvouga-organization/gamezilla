import { assert } from '@platform/assert-shared/singleton';
import type {
  LightCyclesCell,
  LightCyclesHeading,
} from './light-cycles-heading';

export type LightCyclesSpawn = LightCyclesCell & {
  readonly heading: LightCyclesHeading;
};

export function lightCyclesStarts(arena: {
  readonly width: number;
  readonly height: number;
}): readonly LightCyclesSpawn[] {
  const x = Math.max(0, Math.floor(arena.width / 4) - 1);
  const y = Math.max(0, Math.floor(arena.height / 4) - 1);
  const right = arena.width - 1 - x;
  const bottom = arena.height - 1 - y;
  return [
    { x, y, heading: 'right' },
    { x: right, y: bottom, heading: 'left' },
    { x: right, y, heading: 'down' },
    { x, y: bottom, heading: 'up' },
  ];
}

export function lightCyclesSpawn(
  arena: { readonly width: number; readonly height: number },
  count: number,
  seatIndex: number,
  round: number
): LightCyclesSpawn {
  assert.positiveInteger(
    count,
    'light cycles rider count must be a positive integer'
  );
  const spawn = lightCyclesStarts(arena)[(seatIndex + round - 1) % count];
  if (spawn === undefined) throw new Error('unknown Light Cycles spawn');
  return spawn;
}
export const ARENA_SIZES = Object.freeze({
  compact: Object.freeze({ width: 28, height: 20 }),
  standard: Object.freeze({ width: 40, height: 28 }),
  grand: Object.freeze({ width: 52, height: 36 }),
});

export type LightCyclesArenaSize = keyof typeof ARENA_SIZES;

export function arenaSizeOf(arena: {
  readonly width: number;
  readonly height: number;
}): LightCyclesArenaSize | null {
  if (arena.width === 28 && arena.height === 20) return 'compact';
  if (arena.width === 40 && arena.height === 28) return 'standard';
  if (arena.width === 52 && arena.height === 36) return 'grand';
  return null;
}

export function arenaGates(arena: {
  readonly width: number;
  readonly height: number;
}) {
  const length = Math.max(4, Math.min(8, Math.round((arena.height * 8) / 28)));
  return {
    column: Math.floor((arena.width - length) / 2),
    row: Math.floor((arena.height - length) / 2),
    length,
  };
}

export const CIRCUIT_NAMES = ['vault', 'islands', 'switchbacks'] as const;
export const TOUR_NAMES = [
  'islands',
  'labyrinth',
  'portals',
  'speedway',
  'storm',
  'vault',
] as const;
