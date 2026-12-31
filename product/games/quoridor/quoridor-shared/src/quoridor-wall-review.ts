import {
  type Quoridor,
  quoridorDistance,
  quoridorWall,
} from './quoridor-geometry';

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

export function wallChange(
  before: Quoridor,
  action: string,
  after: Quoridor
): WallChange | null {
  if (!quoridorWall(action, before.size)) return null;
  const routes = before.pawns.map((_, seat) => ({
    seat,
    from: quoridorDistance(before, seat),
    to: quoridorDistance(after, seat),
  }));
  return routes.some(({ from, to }) => to > from)
    ? { action, before, after, routes }
    : null;
}
