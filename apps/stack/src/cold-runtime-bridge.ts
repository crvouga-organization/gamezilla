export type ColdRuntimeBridgePorts<Intent, Runtime> = {
  readonly load: () => Promise<Runtime>;
  readonly prepare: (runtime: Runtime) => Promise<void>;
  readonly finishLoading: (runtime: Runtime) => Promise<void>;
  readonly actWhileAppearing: (intent: Intent) => boolean;
  readonly beginIntent: (intent: Intent) => () => void;
  readonly beginFocus?: (() => (() => void) | undefined) | undefined;
  readonly pressReleased: () => Promise<void>;
  readonly show: (runtime: Runtime) => Promise<void>;
  readonly shown: (acted: boolean) => void;
  readonly leave: () => void;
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

type Visit<Intent> = {
  pending: { readonly intent: Intent } | null;
  needed: boolean;
  disposed: boolean;
};

export function createColdRuntimeBridge<Intent, Runtime>(
  ports: ColdRuntimeBridgePorts<Intent, Runtime>
): ColdRuntimeBridge<Intent> {
  const visit: Visit<Intent> = {
    pending: null,
    needed: false,
    disposed: false,
  };
  let loading = false;
  const whenNeeded = Promise.withResolvers<void>();

  const replace = async (): Promise<void> => {
    const runtime = await ports.load();
    if (visit.disposed) return;
    await ports.prepare(runtime);
    if (!visit.needed) {
      await Promise.race([ports.finishLoading(runtime), whenNeeded.promise]);
    }
    await ports.pressReleased();
    if (!visit.disposed) await handOver(ports, visit, runtime);
  };

  const load = async (): Promise<void> => {
    const ahead = !visit.needed;
    const first = await failureOf(replace());
    const retry = first !== null && ahead && visit.needed;
    const failed = retry ? await failureOf(replace()) : first;
    if (failed === null) return;
    loading = false;
    if (visit.needed) ports.onError(failed.error);
  };

  const start = (): void => {
    if (loading || visit.disposed) return;
    loading = true;
    void load();
  };

  const activate = (): void => {
    visit.needed = true;
    whenNeeded.resolve();
    start();
  };

  return {
    prepareAhead: start,
    activate,
    setIntent: (intent) => {
      visit.pending = { intent };
      activate();
    },
    dispose: () => {
      visit.disposed = true;
    },
  };
}

async function handOver<Intent, Runtime>(
  ports: ColdRuntimeBridgePorts<Intent, Runtime>,
  visit: Visit<Intent>,
  runtime: Runtime
): Promise<void> {
  const early = visit.pending;
  const acting = early !== null && ports.actWhileAppearing(early.intent);
  const complete = ports.show(runtime);
  ports.shown(early !== null);
  await complete;
  await ports.pressReleased();
  if (visit.disposed) return;
  const held = visit.pending;
  const begin =
    held === null ? ports.beginFocus : () => ports.beginIntent(held.intent);
  const finish = acting ? undefined : begin?.();
  ports.leave();
  if (finish === undefined) return;
  ports.later(() => {
    if (!visit.disposed) finish();
  });
}
