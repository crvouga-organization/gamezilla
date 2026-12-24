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
