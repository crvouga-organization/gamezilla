import { newQuoridor, playQuoridor, type Quoridor } from './quoridor';

function same<T>(a: readonly T[], b: readonly T[]) {
  return a.length === b.length && a.every((value, i) => b[i] === value);
}

export function collectReview<T>(
  final: Quoridor,
  actions: readonly string[] | undefined,
  completedReplay: boolean | undefined,
  inspect: (before: Quoridor, action: string, after: Quoridor) => T | null
): readonly T[] {
  if (
    !(completedReplay ?? final.winner !== null) ||
    !actions ||
    !same(final.actions, actions)
  )
    return [];
  const results: T[] = [];
  let before = newQuoridor(final.mode);
  for (const action of actions) {
    const after = playQuoridor(before, action);
    if (!after) return [];
    const result = inspect(before, action, after);
    if (result !== null) results.push(result);
    before = after;
  }
  return samePosition(before, final) ? results : [];
}

function samePosition(before: Quoridor, final: Quoridor) {
  return (
    before.winner === final.winner &&
    before.turn === final.turn &&
    same(before.pawns, final.pawns) &&
    same(before.walls, final.walls) &&
    same(before.remaining, final.remaining)
  );
}
