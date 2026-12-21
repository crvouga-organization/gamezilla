export type BoardMove =
  | { kind: 'pawn'; from: string; to: string }
  | { kind: 'wall'; anchor: string; horizontal: boolean };

export type GridPitch = {
  readonly x: number;
  readonly y: number;
};

const MAX_OFFSET_PARENT_DEPTH = 4096;

function layoutPoint(cell: HTMLElement) {
  let x = 0;
  let y = 0;
  let element: Element | null = cell;
  for (
    let depth = 0;
    depth < MAX_OFFSET_PARENT_DEPTH && element instanceof HTMLElement;
    depth++
  ) {
    x += element.offsetLeft;
    y += element.offsetTop;
    element = element.offsetParent;
  }
  return { x, y };
}

function cellCoords(
  id: string
): { readonly col: number; readonly row: number } | null {
  if (id.length < 2) return null;
  const col = id.charCodeAt(0) - 97;
  const row = Number(id.slice(1)) - 1;
  if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || row < 0)
    return null;
  return { col, row };
}

export function measureGridPitch(board: HTMLElement): GridPitch | null {
  const origin = board.querySelector<HTMLElement>('[data-cell="a1"]');
  const right = board.querySelector<HTMLElement>('[data-cell="b1"]');
  const up = board.querySelector<HTMLElement>('[data-cell="a2"]');
  if (!origin || !right || !up) return null;
  const p0 = layoutPoint(origin);
  const px = layoutPoint(right);
  const py = layoutPoint(up);
  const x = px.x - p0.x;
  const y = p0.y - py.y;
  return x > 0 && y > 0 ? { x, y } : null;
}

function pawnTravel(
  from: HTMLElement,
  to: HTMLElement,
  move: { readonly from: string; readonly to: string },
  pitch: GridPitch | null | undefined
): { readonly x: number; readonly y: number } {
  if (pitch !== undefined && pitch !== null) {
    const start = cellCoords(move.from);
    const end = cellCoords(move.to);
    if (start !== null && end !== null) {
      return {
        x: (start.col - end.col) * pitch.x,
        y: (end.row - start.row) * pitch.y,
      };
    }
  }
  const origin = layoutPoint(from);
  const destination = layoutPoint(to);
  return { x: origin.x - destination.x, y: origin.y - destination.y };
}

export function paintMove(
  board: HTMLElement,
  move: BoardMove,
  size = 9,
  pitch?: GridPitch | null
) {
  const cell = (id: string) =>
    board.querySelector<HTMLElement>(`[data-cell="${id}"]`);
  if (move.kind === 'pawn') {
    const from = cell(move.from);
    const to = cell(move.to);
    if (!from || !to) return;
    const travel = pawnTravel(from, to, move, pitch);
    to.style.setProperty('--travel-x', `${travel.x}px`);
    to.style.setProperty('--travel-y', `${travel.y}px`);
    to.dataset['arriving'] = 'pawn';
    return () => {
      delete to.dataset['arriving'];
      to.style.removeProperty('--travel-x');
      to.style.removeProperty('--travel-y');
    };
  }
  const index = Number(cell(move.anchor)?.dataset['index']);
  const upRight = -(size - 1);
  const marked = [0, 1, -size, upRight].map((offset) => {
    const square = board.querySelector<HTMLElement>(
      `[data-index="${index + offset}"]`
    );
    if (square)
      square.dataset['arriving'] = move.horizontal
        ? offset < 0
          ? 'bottom'
          : 'top'
        : offset === 1 || offset === upRight
          ? 'left'
          : 'right';
    return square;
  });
  return () => {
    for (const square of marked) if (square) delete square.dataset['arriving'];
  };
}
