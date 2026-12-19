import {
  newQuoridor,
  playQuoridor,
  type Quoridor,
  quoridorDistance,
  quoridorWall,
} from './quoridor';

export type WallChange = {
  readonly action: string;
  readonly before: Quoridor;
  readonly after: Quoridor;
  readonly routes: readonly {
    readonly seat: number;
    readonly from: number;
    readonly to: number;
  }[];
};

export function wallChanges(
  final: Quoridor,
  actions: readonly string[] | undefined,
  completedReplay = false
): readonly WallChange[] {
  if (
    (final.winner === null && !completedReplay) ||
    actions?.length !== final.actions.length ||
    final.actions.some((action, index) => actions[index] !== action)
  )
    return [];
  const changes: WallChange[] = [];
  let before = newQuoridor(final.mode);
  for (const action of actions) {
    const after = playQuoridor(before, action);
    if (!after) return [];
    if (quoridorWall(action)) {
      const routes = before.pawns.map((_, seat) => ({
        seat,
        from: quoridorDistance(before, seat),
        to: quoridorDistance(after, seat),
      }));
      if (routes.some(({ from, to }) => to > from))
        changes.push({ action, before, after, routes });
    }
    before = after;
  }
  return before.winner === final.winner ? changes : [];
}
