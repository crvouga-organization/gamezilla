export const QUORIDOR_SIZE = 9;
export const QUORIDOR_BOARD_SIZES = [5, 7, 9] as const;
export type QuoridorBoardSize = (typeof QUORIDOR_BOARD_SIZES)[number];
export type QuoridorMode = 'classic' | 'four' | 'hill';
export type QuoridorGoalDirection =
  | 'north'
  | 'south'
  | 'east'
  | 'west'
  | 'center';

export const QUORIDOR_MODES = {
  classic: { starts: [4, 76], walls: 10, maxWalls: 12, goal: 'opposite-row' },
  four: {
    starts: [4, 36, 76, 44],
    walls: 5,
    maxWalls: 8,
    goal: 'opposite-edge',
  },
  hill: { starts: [4, 36, 76, 44], walls: 5, maxWalls: 8, goal: 'center' },
} as const;

export function isQuoridorBoardSize(value: number): value is QuoridorBoardSize {
  return value === 5 || value === 7 || value === 9;
}

export function quoridorCenter(
  size: QuoridorBoardSize = QUORIDOR_SIZE
): number {
  const mid = Math.floor(size / 2);
  return mid * size + mid;
}

export function quoridorStarts(
  mode: QuoridorMode,
  size: QuoridorBoardSize = QUORIDOR_SIZE
): readonly number[] {
  const mid = Math.floor(size / 2);
  const south = mid;
  const north = (size - 1) * size + mid;
  if (mode === 'classic') return [south, north];
  const west = mid * size;
  const east = mid * size + (size - 1);
  return [south, west, north, east];
}

export function quoridorDefaultWalls(mode: QuoridorMode): number {
  return QUORIDOR_MODES[mode].walls;
}

export function quoridorMaxWalls(mode: QuoridorMode): number {
  return QUORIDOR_MODES[mode].maxWalls;
}

export function quoridorGoalDirection(
  mode: QuoridorMode,
  player: number
): QuoridorGoalDirection {
  if (mode === 'hill') return 'center';
  if (mode === 'classic') return player === 0 ? 'north' : 'south';
  if (player === 0) return 'north';
  if (player === 1) return 'east';
  if (player === 2) return 'south';
  return 'west';
}
