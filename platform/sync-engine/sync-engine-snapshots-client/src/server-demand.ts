import { assert } from '@platform/assert-shared/singleton';

export type ServerDemand = {
  readonly hasAccount: () => boolean;
  readonly isNeeded: () => boolean;
  readonly need: (reason: string) => void;
  readonly onNeeded: (listener: (reason: string) => void) => () => void;
  readonly needsLiveSocket: () => boolean;
  readonly holdLiveSocket: (reason: string) => () => void;
  readonly onLiveSocketChange: (
    listener: (needed: boolean) => void
  ) => () => void;
};

export function serverAlwaysNeeded(): ServerDemand {
  return {
    hasAccount: () => true,
    isNeeded: () => true,
    need: () => undefined,
    onNeeded: () => () => undefined,
    needsLiveSocket: () => true,
    holdLiveSocket: () => () => undefined,
    onLiveSocketChange: () => () => undefined,
  };
}

export function createServerDemand(): ServerDemand {
  const listeners = new Set<(reason: string) => void>();
  const liveListeners = new Set<(needed: boolean) => void>();
  const liveRefs = new Map<symbol, string>();
  let needed = false;
  const notifyLive = (live: boolean): void => {
    for (const listener of [...liveListeners]) listener(live);
  };
  return {
    hasAccount: () => needed,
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
    needsLiveSocket: () => liveRefs.size > 0,
    holdLiveSocket(reason) {
      assert.nonEmptyString(reason, 'a live socket hold must say why');
      const token = Symbol(reason);
      const wasLive = liveRefs.size > 0;
      liveRefs.set(token, reason);
      if (!wasLive) notifyLive(true);
      return () => {
        if (!liveRefs.delete(token)) return;
        assert.ok(
          liveRefs.size >= 0,
          'live socket refcount must stay non-negative'
        );
        if (liveRefs.size === 0) notifyLive(false);
      };
    },
    onLiveSocketChange(listener) {
      liveListeners.add(listener);
      return () => {
        liveListeners.delete(listener);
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
