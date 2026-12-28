export const PUZZLE_NAV_INTENT = {
  start: 'start',
  back: 'back',
  forward: 'forward',
  end: 'end',
} as const;

export type PuzzleNavIntent =
  (typeof PUZZLE_NAV_INTENT)[keyof typeof PUZZLE_NAV_INTENT];

export function compactPuzzleStepName(
  intent: PuzzleNavIntent,
  short: string,
  full: string
): string {
  return intent === PUZZLE_NAV_INTENT.back ? `${short} · ${full}` : full;
}

export function puzzleNavIntentFromKey(key: string): PuzzleNavIntent | null {
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowUp':
      return PUZZLE_NAV_INTENT.back;
    case 'ArrowRight':
    case 'ArrowDown':
      return PUZZLE_NAV_INTENT.forward;
    case 'Home':
      return PUZZLE_NAV_INTENT.start;
    case 'End':
      return PUZZLE_NAV_INTENT.end;
    default:
      return null;
  }
}

export const PUZZLE_SWIPE_THRESHOLD_PX = 24;

export function puzzleNavIntentFromSwipe(args: {
  dx: number;
  dy: number;
}): PuzzleNavIntent | null {
  const threshold = PUZZLE_SWIPE_THRESHOLD_PX;
  if (!Number.isFinite(args.dx) || !Number.isFinite(args.dy)) return null;
  if (Math.abs(args.dx) < threshold) return null;
  if (Math.abs(args.dx) <= Math.abs(args.dy)) return null;
  return args.dx < 0 ? PUZZLE_NAV_INTENT.forward : PUZZLE_NAV_INTENT.back;
}

export type PuzzleSwipeHandlers = {
  readonly onPointerDown: (event: PointerEvent) => void;
  readonly onPointerUp: (event: PointerEvent) => void;
  readonly onPointerCancel: () => void;
};

type Origin = { x: number; y: number } | null;

export function puzzleSwipeHandlers(
  onNavigate: (intent: PuzzleNavIntent) => void
): PuzzleSwipeHandlers {
  const origin: { current: Origin } = { current: null };
  return {
    onPointerDown(event) {
      origin.current = { x: event.clientX, y: event.clientY };
    },
    onPointerUp(event) {
      const from = origin.current;
      origin.current = null;
      if (from === null) return;
      const intent = puzzleNavIntentFromSwipe({
        dx: event.clientX - from.x,
        dy: event.clientY - from.y,
      });
      if (intent !== null) onNavigate(intent);
    },
    onPointerCancel() {
      origin.current = null;
    },
  };
}
