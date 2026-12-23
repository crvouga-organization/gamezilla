export const PEOPLE = ['alice', 'bob', 'carol', 'dan', 'erin'] as const;
export const PLACES = ['phone', 'laptop'] as const;
export const POOLS = [null, 'east', 'west'] as const;
export const GROUP_SIZES = [2, 3] as const;
const GROWING = -1;
export const RANGES = [10, 50, 100, 400, GROWING] as const;
export const RATINGS = [
  1000, 1010, 1050, 1051, 1060, 1100, 1200, 1400, 1401,
] as const;

const GROWTH = { from: 50, perSecond: 10, upTo: 400 };

export type Wish = {
  readonly rating: number | null;
  readonly range: number;
  readonly pool: string | null;
  readonly groupSize: number;
};

export type Wait = Wish & {
  readonly id: string;
  readonly person: string;
  readonly since: number;
};

export function pairOf(one: string, other: string): string {
  return [one, other].sort().join(' and ');
}

export function sameKindOfMatch(one: Wait, other: Wait): boolean {
  return one.pool === other.pool && one.groupSize === other.groupSize;
}

function rangeAt({ range, since }: Wait, now: number): number {
  if (range !== GROWING) return range;
  const waited = Math.max(now - since, 0) / 1000;
  return Math.min(GROWTH.from + waited * GROWTH.perSecond, GROWTH.upTo);
}

export function acceptEachOther(one: Wait, other: Wait, now: number): boolean {
  if (one.rating === null || other.rating === null) return false;
  const apart = Math.abs(one.rating - other.rating);
  return apart <= rangeAt(one, now) && apart <= rangeAt(other, now);
}
