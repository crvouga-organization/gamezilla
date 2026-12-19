import { type Quoridor, quoridorDistance, quoridorWall } from './quoridor';
import { collectReview } from './quoridor-review';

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
  completedReplay?: boolean
): readonly WallChange[] {
  return collectReview(
    final,
    actions,
    completedReplay,
    (before, action, after) => {
      if (!quoridorWall(action)) return null;
      const routes = before.pawns.map((_, seat) => ({
        seat,
        from: quoridorDistance(before, seat),
        to: quoridorDistance(after, seat),
      }));
      return routes.some(({ from, to }) => to > from)
        ? { action, before, after, routes }
        : null;
    }
  );
}
