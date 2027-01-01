import { stepCell } from './sokoban-notation';
import {
  applySokobanMove,
  decodeSokobanAction,
  encodeSokobanAction,
  SOKOBAN_MOVE_LIMIT,
  sokobanComplete,
  walkingRoute,
} from './sokoban-position';
import {
  type Cell,
  isStandable,
  sameCell,
  type SokobanBoard,
  type SokobanPosition,
  squareAt,
} from './sokoban-types';

type Push = {
  readonly stand: Cell;
  readonly from: Cell;
  readonly to: Cell;
  readonly onGoal: boolean;
  readonly action: string;
};

export type SokobanHint = Push & { readonly walk: number };
export type SokobanGuide = (position: SokobanPosition) => SokobanHint | null;

function crateKey(crates: readonly Cell[]): string {
  return crates.map(({ x, y }) => `${x},${y}`).sort().join(';');
}

function reachPush(
  board: SokobanBoard,
  position: SokobanPosition,
  push: Push
): SokobanHint | null {
  if (sameCell(position.worker, push.stand)) return { ...push, walk: 0 };
  const index = (cell: Cell) => cell.y * board.width + cell.x;
  const occupied = new Set(position.crates.map(index));
  const path = walkingRoute(
    board.width,
    index(position.worker),
    index(push.stand),
    (at) => !occupied.has(at) && isStandable(board.squares[at] ?? null)
  );
  const next = path[0];
  return next === undefined
    ? null
    : { ...push, action: encodeSokobanAction(next), walk: path.length };
}

function indexPushes(
  board: SokobanBoard,
  start: SokobanPosition,
  moves: Iterable<string>
) {
  const pushes = new Map<string, Push[]>();
  let position = start;
  for (const action of moves) {
    const direction = decodeSokobanAction(action);
    if (!direction.valid) return null;
    const next = applySokobanMove(board, position, direction.value);
    if (!next.valid) return null;
    if (next.value.pushes > position.pushes) {
      const from = next.value.worker;
      const to = stepCell(from, direction.value);
      const key = crateKey(position.crates);
      const push = {
        stand: position.worker,
        from,
        to,
        onGoal: squareAt(board, to) === 'goal',
        action,
      };
      pushes.set(key, [push, ...(pushes.get(key) ?? [])]);
    }
    position = next.value;
  }
  return sokobanComplete(board, position) ? pushes : null;
}

/** A walk can change sides without changing any crates. Only resume at a reachable push. */
export function sokobanGuide(
  board: SokobanBoard,
  start: SokobanPosition,
  moves: Iterable<string>
): SokobanGuide | null {
  const pushes = indexPushes(board, start, moves);
  if (!pushes) return null;
  return (position) => {
    if (position.moves >= SOKOBAN_MOVE_LIMIT) return null;
    const options = pushes.get(crateKey(position.crates));
    if (!options) return null;
    for (const push of options) {
      const hint = reachPush(board, position, push);
      if (hint) return hint;
    }
    return null;
  };
}
