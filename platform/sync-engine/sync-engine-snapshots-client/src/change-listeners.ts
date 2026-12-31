export type ChangeListeners = {
  readonly add: (listener: () => void) => () => void;
  readonly emit: () => void;
};

export function createChangeListeners(
  onError: (error: unknown) => void
): ChangeListeners {
  const listeners = new Set<() => void>();
  return {
    add(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit() {
      for (const listener of [...listeners]) {
        try {
          listener();
        } catch (error) {
          onError(error);
        }
      }
    },
  };
}
