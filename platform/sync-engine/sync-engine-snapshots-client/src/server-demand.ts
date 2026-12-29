import { assert } from '@platform/assert-shared/singleton';

export type ServerDemand = {
  readonly isNeeded: () => boolean;
  readonly need: (reason: string) => void;
  readonly onNeeded: (listener: (reason: string) => void) => () => void;
};

export function serverAlwaysNeeded(): ServerDemand {
  return {
    isNeeded: () => true,
    need: () => undefined,
    onNeeded: () => () => undefined,
  };
}

export function createServerDemand(): ServerDemand {
  const listeners = new Set<(reason: string) => void>();
  let needed = false;
  return {
    isNeeded: () => needed,
    need(reason) {
      assert.nonEmptyString(reason, 'a need for the server must say why');
      if (needed) return;
      needed = true;
      const told = [...listeners];
      listeners.clear();
      for (const listener of told) listener(reason);
    },
    onNeeded(listener) {
      if (needed) return () => undefined;
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function whenServerNeeded(demand: ServerDemand): Promise<void> {
  if (demand.isNeeded()) return Promise.resolve();
  return new Promise((resolve) => {
    demand.onNeeded(() => resolve());
  });
}
