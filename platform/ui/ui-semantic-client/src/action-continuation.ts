import {
  createFocusContinuation,
  type FocusTarget,
} from '@platform/ui-client/focus';

export const destination = Symbol('continuation');
export type Continuation = {
  readonly [destination]: FocusTarget;
  readonly resume: () => void;
};

export function useContinuation(options?: { reveal: true }): Continuation {
  return createContinuation('idle', options?.reveal);
}

export function createContinuation(
  initial: 'idle' | 'pending',
  reveal = false
): Continuation {
  const entry = createFocusContinuation(initial, reveal);
  return { [destination]: entry.target, resume: entry.resume };
}

export function useStepNavigation(count: () => number) {
  const previous = useContinuation({ reveal: true });
  const next = useContinuation({ reveal: true });
  const goTo = (index: number, select: (index: number) => void) => {
    const total = count();
    if (index < 0 || index >= total || total < 2) return;
    select(index);
    if (index === 0) next.resume();
    else if (index === total - 1) previous.resume();
  };
  return { previous, next, goTo };
}
