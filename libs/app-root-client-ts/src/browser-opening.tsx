import type { AnimationFramePort } from '@libs/app-env-client-ts/client-env';
import { OpeningRevealProvider } from '@libs/app-env-client-ts/opening-reveal-context';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import { finishOpeningAfterFonts } from '@pkgs/ui-root-shared-ts/fonts';
import type { JSX } from '@solidjs/web';
import {
  createContext,
  createSignal,
  onCleanup,
  onSettled,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import { afterNextPaint } from './after-next-paint';

export type Opening = {
  readonly queryTimers: () => Timers | null;
  readonly ready: () => void | (() => void);
  readonly quietActivity: () => boolean;
  readonly afterReveal: (callback: () => void) => void;
  readonly stage: (run: () => void) => void;
};

export const PASS_THROUGH_OPENING: Opening = {
  queryTimers: () => null,
  ready: () => undefined,
  quietActivity: () => false,
  afterReveal: (callback) => callback(),
  stage: (run) => run(),
};

const OpeningContext = createContext<Opening | null>(null);
export const useBrowserOpening = (): Opening | null =>
  useContext(OpeningContext);
export const useOpening = (): Opening =>
  useContext(OpeningContext) ?? PASS_THROUGH_OPENING;

function createRevealGate(
  timers: Timers,
  frames: AnimationFramePort,
  reveal: () => void
): {
  readonly request: () => void;
  readonly stage: (run: () => void) => void;
} {
  const nextTurn = (): Promise<void> => afterNextPaint(timers, frames);
  let last = Promise.resolve();
  let waiting = 0;
  let requested = false;
  const request = (): void => {
    requested = true;
    if (waiting === 0) reveal();
  };
  const stage = (run: () => void): void => {
    waiting += 1;
    last = last.then(nextTurn).then(() => {
      waiting -= 1;
      run();
      if (waiting === 0 && requested) timers.setTimeout(request, 0);
    });
  };
  return { request, stage };
}

function createShellReveal(
  root: HTMLElement,
  shell: HTMLElement,
  timers: Timers
) {
  let opening: HTMLElement | null = shell;
  const window = root.ownerDocument.defaultView;
  const interactions = new AbortController();
  const revealed: (() => void)[] = [];
  onCleanup(() => interactions.abort());
  const resumeActivity = (): void => interactions.abort();
  return {
    isOpen: (): boolean => opening !== null,
    quietActivity: (): boolean => !interactions.signal.aborted,
    reveal: (): void => {
      if (opening === null) return;
      opening.remove();
      opening = null;
      const options = { capture: true, signal: interactions.signal };
      root.addEventListener('click', resumeActivity, options);
      root.addEventListener('keydown', resumeActivity, options);
      window?.addEventListener('popstate', resumeActivity, options);
      for (const callback of revealed.splice(0)) timers.setTimeout(callback, 0);
    },
    afterReveal: (callback: () => void): void => {
      if (opening === null) callback();
      else revealed.push(callback);
    },
  };
}

export function BrowserOpening(props: {
  readonly root: HTMLElement;
  readonly timers: Timers;
  readonly frames: AnimationFramePort;
  readonly children: JSX.Element;
}): JSX.Element {
  const root = untrack(() => props.root);
  const timers = untrack(() => props.timers);
  const shell = root.ownerDocument.querySelector<HTMLElement>(
    '[data-startup-shell]'
  );
  if (shell === null) return props.children;
  const { isOpen, quietActivity, reveal, afterReveal } = createShellReveal(
    root,
    shell,
    timers
  );
  const gate = createRevealGate(
    timers,
    untrack(() => props.frames),
    reveal
  );
  return (
    <OpeningRevealProvider afterReveal={afterReveal}>
      <OpeningContext
        value={{
          queryTimers: () => (isOpen() ? timers : null),
          ready: () =>
            isOpen()
              ? finishOpeningAfterFonts({
                  fonts: root.ownerDocument.fonts,
                  timers,
                  finish: () => {
                    timers.setTimeout(gate.request, 0);
                  },
                })
              : undefined,
          quietActivity,
          afterReveal,
          stage: gate.stage,
        }}
      >
        {props.children}
      </OpeningContext>
    </OpeningRevealProvider>
  );
}

export function OpeningContent(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const opening = useOpening();
  onSettled(opening.ready);
  return <>{props.children}</>;
}

export function OpeningStage(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const opening = useOpening();
  if (opening.queryTimers() === null) return props.children;
  const [due, setDue] = createSignal(false);
  opening.stage(() => setDue(true));
  return <Show when={due()}>{props.children}</Show>;
}
