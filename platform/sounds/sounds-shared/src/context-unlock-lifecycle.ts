import type { AudioContextLike } from './web-audio-buffer-backend';

const ACTIVATION_EVENTS = ['pointerup', 'keydown'] as const;

function attachGestureUnlock(
  target: EventTarget,
  unlock: () => void
): () => void {
  for (const name of ACTIVATION_EVENTS) {
    target.addEventListener(name, unlock, { capture: true, passive: true });
  }
  return () => {
    for (const name of ACTIVATION_EVENTS) {
      target.removeEventListener(name, unlock, { capture: true });
    }
  };
}

function resumeSuspendedContext(
  context: AudioContextLike,
  onRunning: () => void
): void {
  if (context.state === 'running') {
    onRunning();
    return;
  }
  if (context.state === 'suspended' || context.state === 'interrupted') {
    void context
      .resume()
      .then(() => {
        if (context.state === 'running') onRunning();
      })
      .catch(() => undefined);
  }
}

function createResumeRegistry() {
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify(): void {
      for (const listener of [...listeners]) listener();
    },
    clear(): void {
      listeners.clear();
    },
  };
}

type StateCallbacks = {
  readonly onRunning: () => void;
  readonly onSuspended: () => void;
};

function createContextWatcher(callbacks: StateCallbacks) {
  let watched: AudioContextLike | null = null;
  const onChange = (): void => {
    if (watched === null) return;
    if (watched.state === 'running') callbacks.onRunning();
    else if (watched.state === 'suspended' || watched.state === 'interrupted') {
      callbacks.onSuspended();
    }
  };
  return {
    watch(context: AudioContextLike | undefined): void {
      if (context === undefined || watched === context) return;
      watched?.removeEventListener?.('statechange', onChange);
      watched = context;
      context.addEventListener?.('statechange', onChange);
    },
    dispose(): void {
      watched?.removeEventListener?.('statechange', onChange);
      watched = null;
    },
  };
}

function createGestureBinder(
  target: EventTarget | undefined,
  onUnlock: () => void
) {
  let stop: (() => void) | null = null;
  return {
    ensure(): void {
      if (target === undefined || stop !== null) return;
      stop = attachGestureUnlock(target, onUnlock);
    },
    detach(): void {
      stop?.();
      stop = null;
    },
  };
}

export type ContextUnlockOptions = {
  readonly getContext: () => AudioContextLike | undefined;
  readonly isMuted: () => boolean;
  readonly gestures: EventTarget | undefined;
};

export type ContextUnlockLifecycle = {
  readonly subscribeResume: (listener: () => void) => () => void;
  readonly setForeground: (active: boolean) => void;
  readonly dispose: () => void;
};

export function createContextUnlockLifecycle(
  options: ContextUnlockOptions
): ContextUnlockLifecycle {
  const resumes = createResumeRegistry();
  let disposed = false;
  const markRunning = (): void => {
    if (disposed) return;
    gestures.detach();
    resumes.notify();
  };
  const watcher = createContextWatcher({
    onRunning: markRunning,
    onSuspended: () => {
      if (!disposed) gestures.ensure();
    },
  });
  const gestures = createGestureBinder(options.gestures, () => {
    if (disposed || options.isMuted()) return;
    const context = options.getContext();
    if (context === undefined) return;
    watcher.watch(context);
    resumeSuspendedContext(context, markRunning);
  });
  gestures.ensure();
  return {
    subscribeResume: resumes.subscribe,
    setForeground(active) {
      const context = options.getContext();
      if (context === undefined) return;
      if (!active) {
        void context.suspend?.().catch(() => undefined);
      } else if (
        context.state === 'suspended' ||
        context.state === 'interrupted'
      ) {
        void context
          .resume()
          .then(() => {
            if (!disposed && context.state === 'running') resumes.notify();
          })
          .catch(() => undefined);
      }
    },
    dispose() {
      disposed = true;
      gestures.detach();
      resumes.clear();
      watcher.dispose();
    },
  };
}
