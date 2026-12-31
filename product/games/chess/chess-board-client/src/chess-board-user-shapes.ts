import type {
  BoardShape,
  ShapeBrush,
} from '@product/chess-board-core-shared/board-shapes';
import { toggleShape } from '@product/chess-board-core-shared/board-shapes';
import type {
  BoardArrow,
  Square,
} from '@product/chess-board-core-shared/types';
import { type Accessor, createMemo, createSignal } from 'solid-js';

export type ShapePreview = {
  readonly from: Square;
  readonly to: Square;
  readonly color: string;
};

export type UserShapes = {
  readonly shapes: Accessor<readonly BoardShape[]>;
  readonly arrows: Accessor<readonly BoardArrow[]>;
  readonly start: Accessor<Square | null>;
  readonly preview: Accessor<ShapePreview | null>;
  readonly toggle: (from: Square, to: Square, brush: ShapeBrush) => void;
  readonly begin: (from: Square, brush: ShapeBrush) => void;
  readonly hover: (square: Square | null) => void;
  readonly end: (to: Square | null) => void;
  readonly abort: () => void;
  readonly clear: () => void;
};

function shapesToArrows(shapes: readonly BoardShape[]): readonly BoardArrow[] {
  const out: BoardArrow[] = [];
  for (const s of shapes) {
    if (s.kind !== 'arrow') continue;
    const arrow: BoardArrow = {
      from: s.from,
      to: s.to,
      color: s.color,
      id: s.id ?? `${s.from}-${s.to}`,
    };
    out.push(s.knight === undefined ? arrow : { ...arrow, knight: s.knight });
  }
  return out;
}

type Stroke = {
  readonly from: Square;
  readonly brush: ShapeBrush;
  readonly to: Square | null;
};

export function createUserShapes(args?: {
  readonly onToggle?: UserShapes['toggle'] | undefined;
  readonly onChange?: ((shapes: readonly BoardShape[]) => void) | undefined;
}): UserShapes {
  const [shapes, setShapes] = createSignal<readonly BoardShape[]>([]);
  const [stroke, setStroke] = createSignal<Stroke | null>(null);

  const commit = (next: readonly BoardShape[]): void => {
    setShapes(next);
    args?.onChange?.(next);
  };

  const toggle = (from: Square, to: Square, brush: ShapeBrush): void => {
    if (args?.onToggle) {
      args.onToggle(from, to, brush);
      return;
    }
    const shape: BoardShape =
      from === to
        ? { kind: 'circle', square: from, color: brush, id: `c-${from}` }
        : { kind: 'arrow', from, to, color: brush, id: `${from}-${to}` };
    commit(toggleShape(shapes(), shape));
  };

  const preview = createMemo((): ShapePreview | null => {
    const s = stroke();
    if (s === null) return null;
    if (s.to === null || s.to === s.from) return null;
    return { from: s.from, to: s.to, color: s.brush };
  });
  const arrows = createMemo(() => shapesToArrows(shapes()));

  return {
    shapes,
    arrows,
    start: () => stroke()?.from ?? null,
    preview,
    toggle,
    begin(square, brush) {
      setStroke({ from: square, brush, to: square });
    },
    hover(square) {
      const s = stroke();
      if (s === null || s.to === square) return;
      setStroke({ ...s, to: square });
    },
    end(to) {
      const s = stroke();
      setStroke(null);
      if (s === null || to === null) return;
      toggle(s.from, to, s.brush);
    },
    abort() {
      setStroke(null);
    },
    clear() {
      setStroke(null);
      commit([]);
    },
  };
}
