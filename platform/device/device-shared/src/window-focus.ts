export type WindowFocusPort = {
  readonly subscribe: (onChange: (focused: boolean) => void) => () => void;
};

export function createControllableWindowFocus(): {
  readonly windowFocus: WindowFocusPort;
  readonly setFocused: (focused: boolean) => void;
} {
  const listeners = new Set<(focused: boolean) => void>();
  let focused = true;
  return {
    windowFocus: {
      subscribe(onChange) {
        listeners.add(onChange);
        return () => {
          listeners.delete(onChange);
        };
      },
    },
    setFocused(next) {
      if (next === focused) return;
      focused = next;
      for (const listener of [...listeners]) listener(next);
    },
  };
}
