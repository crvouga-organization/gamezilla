import type { Timers } from '@platform/clock-shared/types';
import { type JSX, render } from '@solidjs/web';
import { createContext, onCleanup, useContext } from 'solid-js';

type LoadUiAgent = () => Promise<typeof import('@ui-sdk/solid/agent')>;
type DeferUiAgent = (load: LoadUiAgent) => { readonly load: LoadUiAgent };

const deferOnDemand: DeferUiAgent = (load) => ({ load });

export function registerUiAgentTools(): () => void {
  return startUiAgentTools(deferOnDemand);
}

function startUiAgentTools(deferredModule: DeferUiAgent): () => void {
  if (typeof document === 'undefined' || !('modelContext' in document))
    return () => undefined;
  const agent = deferredModule(() => import('@ui-sdk/solid/agent'));
  let disposed = false;
  let unregister: (() => void) | undefined;
  void agent.load().then(({ createAgent, registerTools }) => {
    if (!disposed)
      unregister = registerTools(createAgent(), {
        allow: (step) => !step.confirm,
      });
  });
  return () => {
    disposed = true;
    unregister?.();
  };
}

export function renderApplication(
  root: () => JSX.Element,
  host: HTMLElement,
  deferUiAgent: DeferUiAgent = deferOnDemand
): () => void {
  return render(() => {
    onCleanup(startUiAgentTools(deferUiAgent));
    return root();
  }, host);
}

export type Opening = {
  readonly queryTimers: () => Timers | null;
  readonly ready: () => undefined | (() => void);
  readonly quietActivity: () => boolean;
  readonly afterReveal: (callback: () => void) => void;
  readonly stage: (run: () => void) => void;
  readonly step?: ((run: () => void) => void) | undefined;
};

export const OpeningContext = createContext<Opening | null>(null);
export const useAfterOpeningReveal = () =>
  useContext(OpeningContext)?.afterReveal ?? null;

export type AnimationFramePort = {
  readonly request: (callback: (timestampMs: number) => void) => number;
  readonly beforePostPaint?: (() => void) | undefined;
};
const PAINT_FALLBACK_MS = 50;

export function afterFirstRender(
  timers: Timers,
  frames: AnimationFramePort
): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (painted: boolean): void => {
      if (done) return;
      done = true;
      timers.clearTimeout(fallback);
      timers.setTimeout(() => {
        if (painted) frames.beforePostPaint?.();
        resolve();
      }, 0);
    };
    const fallback = timers.setTimeout(() => finish(false), PAINT_FALLBACK_MS);
    frames.request(() => finish(true));
  });
}

export function createRevealGate(
  timers: Timers,
  frames: AnimationFramePort,
  reveal: () => void
): {
  readonly request: () => void;
  readonly stage: (run: () => void) => void;
  readonly step: (run: () => void) => void;
} {
  let waiting = 0;
  let requested = false;
  const finish = (run: () => void): void => {
    waiting -= 1;
    run();
    if (waiting === 0 && requested) timers.setTimeout(request, 0);
  };
  const request = (): void => {
    requested = true;
    if (waiting === 0) reveal();
  };
  const stage = (run: () => void): void => {
    waiting += 1;
    void afterFirstRender(timers, frames).then(() => finish(run));
  };
  let lastStep = Promise.resolve();
  const step = (run: () => void): void => {
    waiting += 1;
    lastStep = lastStep
      .then(() => afterFirstRender(timers, frames))
      .then(() => finish(run));
  };
  return { request, stage, step };
}
