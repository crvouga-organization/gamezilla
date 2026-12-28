export type ColdRuntimeBridgePorts<Intent, Runtime> = {
  readonly load: () => Promise<Runtime>;
  readonly prepare: (runtime: Runtime) => Promise<void>;
  readonly finishLoading: (runtime: Runtime) => Promise<void>;
  readonly beginIntent: (intent: Intent) => () => void;
  readonly beginFocus?: (() => (() => void) | undefined) | undefined;
  readonly pressReleased: () => Promise<void>;
  readonly show: (runtime: Runtime) => void;
  readonly shown: (acted: boolean) => void;
  readonly later: (run: () => void) => void;
  readonly onError: (error: unknown) => void;
};

export type ColdRuntimeBridge<Intent> = {
  readonly prepareAhead: () => void;
  readonly activate: () => void;
  readonly setIntent: (intent: Intent) => void;
  readonly dispose: () => void;
};

function failureOf(
  work: Promise<void>
): Promise<{ readonly error: unknown } | null> {
  return work.then(
    () => null,
    (error: unknown) => ({ error })
  );
}

export function createColdRuntimeBridge<Intent, Runtime>(
  ports: ColdRuntimeBridgePorts<Intent, Runtime>
): ColdRuntimeBridge<Intent> {
  let pending: { readonly intent: Intent } | null = null;
  let loading = false;
  let disposed = false;
  let needed = false;
  const whenNeeded = Promise.withResolvers<void>();

  const replace = async (): Promise<void> => {
    const runtime = await ports.load();
    if (disposed) return;
    await ports.prepare(runtime);
    if (!needed) {
      await Promise.race([ports.finishLoading(runtime), whenNeeded.promise]);
    }
    await ports.pressReleased();
    if (disposed) return;
    const held = pending;
    pending = null;
    const finish =
      held === null ? ports.beginFocus?.() : ports.beginIntent(held.intent);
    ports.show(runtime);
    if (finish !== undefined) {
      ports.later(() => {
        if (!disposed) finish();
      });
    }
    ports.shown(held !== null);
  };

  const load = async (): Promise<void> => {
    const ahead = !needed;
    const first = await failureOf(replace());
    const retry = first !== null && ahead && needed;
    const failed = retry ? await failureOf(replace()) : first;
    if (failed === null) return;
    loading = false;
    if (needed) ports.onError(failed.error);
  };

  const start = (): void => {
    if (loading || disposed) return;
    loading = true;
    void load();
  };

  const activate = (): void => {
    needed = true;
    whenNeeded.resolve();
    start();
  };

  return {
    prepareAhead: start,
    activate,
    setIntent: (intent) => {
      pending = { intent };
      activate();
    },
    dispose: () => {
      disposed = true;
    },
  };
}

type PressTarget = Pick<
  EventTarget,
  'addEventListener' | 'removeEventListener'
>;

export function watchPress(
  target: PressTarget,
  later: (run: () => void) => void
): { readonly released: () => Promise<void>; readonly stop: () => void } {
  let down = false;
  const waiting = new Set<() => void>();
  const press = (): void => {
    down = true;
  };
  const release = (): void => {
    down = false;
    later(() => {
      if (down) return;
      for (const run of waiting) run();
      waiting.clear();
    });
  };
  target.addEventListener('pointerdown', press, true);
  target.addEventListener('pointerup', release, true);
  target.addEventListener('pointercancel', release, true);
  return {
    released: () =>
      down ? new Promise((resolve) => waiting.add(resolve)) : Promise.resolve(),
    stop: () => {
      target.removeEventListener('pointerdown', press, true);
      target.removeEventListener('pointerup', release, true);
      target.removeEventListener('pointercancel', release, true);
      for (const run of waiting) run();
      waiting.clear();
    },
  };
}
