import type { GameSession } from '@product/game-session-shared/game-session-state';

export function sameItems<T>(before: readonly T[], after: readonly T[]) {
  return (
    before.length === after.length &&
    before.every((item, index) => item === after[index])
  );
}

function plainRow(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function sameFields(
  before: unknown,
  after: unknown,
  compare: (a: unknown, b: unknown, key: string) => boolean = Object.is
) {
  if (!plainRow(before) || !plainRow(after)) return false;
  const keys = Object.keys(before);
  if (keys.length !== Object.keys(after).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(after, key) || !compare(before[key], after[key], key))
      return false;
  }
  return true;
}

export function sameEntries(
  before: readonly unknown[] | undefined,
  after: readonly unknown[] | undefined
) {
  if (before === after) return true;
  return (
    before !== undefined &&
    after !== undefined &&
    before.length === after.length &&
    before.every(
      (value, index) =>
        Object.is(value, after[index]) || sameFields(value, after[index])
    )
  );
}

function sameMember(before: unknown, after: unknown) {
  if (Object.is(before, after)) return true;
  if (Array.isArray(before))
    return Array.isArray(after) && sameItems(before, after);
  return sameFields(before, after);
}

function sameGameField(before: unknown, after: unknown) {
  if (Object.is(before, after)) return true;
  if (Array.isArray(before))
    return Array.isArray(after) && sameEntries(before, after);
  return sameFields(before, after, sameMember);
}

function sameMoves(before: GameSession['moves'], after: GameSession['moves']) {
  return (
    before === after ||
    (before.length === after.length &&
      before.every(({ uci, san }, index) => {
        const move = after[index];
        return move?.uci === uci && move.san === san;
      }))
  );
}

type Game = GameSession | { readonly pgn: string };

export function sameGameSnapshot(before: Game, after: Game) {
  if (before === after) return true;
  if (!('moves' in before) || !('moves' in after))
    return sameFields(before, after);
  return sameFields(before, after, (a, b, key) =>
    key === 'moves' ? sameMoves(before.moves, after.moves) : sameGameField(a, b)
  );
}
