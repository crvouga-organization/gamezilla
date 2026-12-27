import { assert } from '@platform/assert-shared/singleton';

export const UTC_DAY_MS = 86_400_000;

export const FIRST_DAILY_DAY = Date.UTC(2026, 11, 1) / UTC_DAY_MS;

type DailyPuzzleSeason = {
  readonly firstNumber: number;
  readonly puzzleIds: readonly string[];
};

export type DailyPuzzles = readonly DailyPuzzleSeason[];

export function utcDayOf(ms: number): number {
  assert.ok(Number.isFinite(ms), 'a UTC day needs a finite time');
  return Math.floor(ms / UTC_DAY_MS);
}

export function dailyNumberOf(day: number): number {
  assert.ok(Number.isSafeInteger(day), 'a daily puzzle day must be whole');
  return day - FIRST_DAILY_DAY + 1;
}

export function dailyDayOf(number: number): number {
  assert.ok(
    Number.isSafeInteger(number),
    'a daily puzzle number must be whole'
  );
  return number + FIRST_DAILY_DAY - 1;
}

export function dailyPuzzleIdOf(
  daily: DailyPuzzles,
  day: number
): string | null {
  assert.ok(Number.isSafeInteger(day), 'a daily puzzle day must be whole');
  const number = dailyNumberOf(day);
  const season = daily.findLast((entry) => entry.firstNumber <= number);
  if (season === undefined) return null;
  assert.positiveInteger(
    season.puzzleIds.length,
    'a daily season needs puzzles'
  );
  const index = (number - season.firstNumber) % season.puzzleIds.length;
  return season.puzzleIds[index] ?? null;
}

type PlacedPuzzle = {
  readonly season: DailyPuzzleSeason;
  readonly until: number;
  readonly at: number;
};
type Places = ReadonlyMap<string, readonly PlacedPuzzle[]>;
const PLACES = new WeakMap<DailyPuzzles, Places>();

function placesOf(daily: DailyPuzzles): Places {
  const known = PLACES.get(daily);
  if (known !== undefined) return known;
  const places = new Map<string, PlacedPuzzle[]>();
  daily.forEach((season, index) => {
    const until = daily[index + 1]?.firstNumber ?? Number.POSITIVE_INFINITY;
    season.puzzleIds.forEach((id, at) => {
      const own = places.get(id) ?? [];
      own.push({ season, until, at });
      places.set(id, own);
    });
  });
  PLACES.set(daily, places);
  return places;
}

export function lastDailyDayOf(
  daily: DailyPuzzles,
  puzzleId: string,
  today: number
): number | null {
  assert.ok(Number.isSafeInteger(today), 'a daily puzzle day must be whole');
  const latest = dailyNumberOf(today);
  let found: number | null = null;
  for (const { season, until, at } of placesOf(daily).get(puzzleId) ?? []) {
    const first = season.firstNumber + at;
    const last = Math.min(latest, until - 1);
    if (first > last) continue;
    const length = season.puzzleIds.length;
    assert.positiveInteger(length, 'a daily season needs puzzles');
    const number = first + Math.floor((last - first) / length) * length;
    if (found === null || number > found) found = number;
  }
  return found === null ? null : dailyDayOf(found);
}

export function numberedShelf(pack: string, puzzles: number): string[] {
  assert.nonEmptyString(pack, 'a daily shelf needs its pack id');
  assert.positiveInteger(puzzles, 'a daily shelf needs puzzles');
  return Array.from(
    { length: puzzles },
    (_, index) => `${pack}-${String(index + 1).padStart(2, '0')}`
  );
}

export function dealShelves(
  shelves: readonly (readonly string[])[]
): readonly string[] {
  const longest = Math.max(0, ...shelves.map((shelf) => shelf.length));
  assert.positiveInteger(longest, 'a daily season needs puzzles');
  return Array.from({ length: longest }, (_, round) =>
    shelves.flatMap((shelf) => shelf[round] ?? [])
  ).flat();
}

export function assertDailyPuzzles(id: string, daily: DailyPuzzles): void {
  if (daily[0]?.firstNumber !== 1)
    throw new Error(`${id}: the first daily season starts at number 1`);
  daily.forEach((season, index) => {
    const previous = daily[index - 1];
    if (previous !== undefined && season.firstNumber <= previous.firstNumber)
      throw new Error(`${id}: daily seasons follow each other`);
    if (season.puzzleIds.length === 0)
      throw new Error(`${id}: a daily season needs puzzles`);
    if (new Set(season.puzzleIds).size !== season.puzzleIds.length)
      throw new Error(`${id}: a daily season names each puzzle once`);
  });
}
