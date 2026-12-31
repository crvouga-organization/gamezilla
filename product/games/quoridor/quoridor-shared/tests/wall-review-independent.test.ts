import { expect, test } from 'bun:test';
import { replayQuoridor } from '@product/quoridor-shared/quoridor';
import type { QuoridorMode } from '@product/quoridor-shared/quoridor-config';
import type { Quoridor } from '@product/quoridor-shared/quoridor-geometry';
import { collectReview } from '@product/quoridor-shared/quoridor-review';

function recorded(action: string) {
  return { action };
}

const games = [
  {
    mode: 'classic',
    winner: 0,
    moves:
      'd7h e8 f8v e7v e2 f3v c6h e9 c3h c5h f2 e1h d3v f9 d1v e5v f3 f4h e3 f8 e4 f7 e5 g7 e6 g6 e7 h6 d7 h5 c7 h4 c8 h3 c9',
  },
  {
    mode: 'classic',
    winner: 1,
    moves:
      'f5h e8 c3v d8h d6h f8 g8v b3h e3h f7 a7h g2v d1h f6 f8h h6h f2v g6 e2h h8v f1 h6 f2 h5 e2 h4 d2 h3 d3 h2 d4 h1',
  },
  {
    mode: 'hill',
    winner: 3,
    moves:
      'd5h b5 e3h c4v e2 e2v e6h h5 d2h f8h e8 e5v c8h b4 f1v d7h d2 f7v d8 g5 c2 c4 c8 g4 c3 c2 c7 f4 d3 c3 c6 e4 d4 d3 c5 e5',
  },
] as const;

function canCross(walls: Set<string>, a: number, b: number): boolean {
  if (b < 0 || b > 80) return false;
  const lower = Math.min(a, b);
  const file = String.fromCharCode(97 + (lower % 9));
  const rank = 1 + Math.floor(lower / 9);
  if (Math.abs(a - b) === 1) {
    if (file === 'i') return false;
    return !walls.has(`${file}${rank}v`) && !walls.has(`${file}${rank - 1}v`);
  }
  const left = String.fromCharCode(file.charCodeAt(0) - 1);
  return !walls.has(`${file}${rank}h`) && !walls.has(`${left}${rank}h`);
}

function reachedGoal(mode: QuoridorMode, seat: number, cell: number) {
  if (mode === 'hill') return cell === 40;
  return seat === 0 ? cell >= 72 : cell < 9;
}

function steps(game: Quoridor, seat: number, start: number): number {
  const walls = new Set(game.walls);
  const visited = new Set([start]);
  const frontier = [{ cell: start, depth: 0 }];
  for (const { cell, depth } of frontier) {
    if (reachedGoal(game.mode, seat, cell)) return depth;
    for (const to of [cell - 1, cell + 1, cell - 9, cell + 9]) {
      if (visited.has(to) || !canCross(walls, cell, to)) continue;
      visited.add(to);
      frontier.push({ cell: to, depth: depth + 1 });
    }
  }
  throw new Error('No route to the goal in a legal game');
}

for (const { mode, winner, moves } of games) {
  test(`${mode} won by seat ${winner} reports every detour at its exact ply only after the goal`, () => {
    const actions = moves.split(' ');
    const final = replayQuoridor(mode, actions);
    expect(final.winner).toBe(winner);
    const changes = collectReview(final, actions.map(recorded)).changes;
    const affected = new Set<number>();
    let index = 0;
    for (const [ply, action] of actions.entries()) {
      const before = replayQuoridor(mode, actions, ply);
      expect(collectReview(before, actions.map(recorded)).changes).toEqual([]);
      expect(
        collectReview(before, before.actions.map(recorded)).changes
      ).toEqual([]);
      if (action.length !== 3) continue;
      const after = replayQuoridor(mode, actions, ply + 1);
      const routes = before.pawns.map((pawn, seat) => ({
        seat,
        from: steps(before, seat, pawn),
        to: steps(after, seat, pawn),
      }));
      const detours = routes.filter(({ from, to }) => to > from);
      if (detours.length === 0) continue;
      for (const { seat } of detours) affected.add(seat);
      expect(changes[index]).toEqual({ action, before, after, routes });
      index++;
    }
    expect(affected.size).toBe(final.pawns.length);
    expect(index).toBeGreaterThan(0);
    expect(index).toBeLessThan(final.walls.length);
    expect(changes).toHaveLength(index);
  });
}
