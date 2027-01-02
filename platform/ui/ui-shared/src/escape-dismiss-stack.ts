type EscapeDismissHandler = () => void;

type EscapeDismissEntry = {
  readonly handler: EscapeDismissHandler;
  readonly isActive?: (() => boolean) | undefined;
};

function createEscapeDismissStack() {
  const stack: EscapeDismissEntry[] = [];
  let listening = false;

  function onDocumentKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      const entry = stack[i];
      if (entry === undefined) continue;
      if (entry.isActive !== undefined && !entry.isActive()) continue;
      event.preventDefault();
      event.stopPropagation();
      entry.handler();
      return;
    }
  }

  function ensureListener(): void {
    if (listening || typeof document === 'undefined') return;
    document.addEventListener('keydown', onDocumentKeyDown, true);
    listening = true;
  }

  function teardownListenerIfIdle(): void {
    if (!listening || stack.length > 0) return;
    document.removeEventListener('keydown', onDocumentKeyDown, true);
    listening = false;
  }

  return {
    push(handler: EscapeDismissHandler, isActive?: () => boolean): () => void {
      const entry: EscapeDismissEntry = { handler, isActive };
      stack.push(entry);
      ensureListener();
      return () => {
        const index = stack.lastIndexOf(entry);
        if (index >= 0) stack.splice(index, 1);
        teardownListenerIfIdle();
      };
    },
  };
}

const escapeDismissStack = createEscapeDismissStack();

export function pushEscapeDismissHandler(
  handler: EscapeDismissHandler,
  isActive?: () => boolean
): () => void {
  return escapeDismissStack.push(handler, isActive);
}

export type {
  SwipeAxis,
  SwipeDismissConfig,
  SwipeDismissDirection,
  SwipeDismissState,
  SwipeMoveContext,
  SwipePoint,
} from './swipe-gesture';

function clampOpacity(progress: number): number {
  const faded = 1 - Math.min(1, Math.max(0, progress)) * 0.85;
  return Math.min(1, Math.max(0.15, faded));
}

export function swipeBackdropOpacity(progress: number): number {
  return clampOpacity(progress);
}

export function swipeItemOpacity(progress: number): number {
  return clampOpacity(progress);
}
