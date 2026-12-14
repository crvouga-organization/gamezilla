import type { Timers } from '@pkgs/clock-shared-ts/types';
import {
  type Opening,
  OpeningContext,
} from '@pkgs/ui-root-client-ts/render-application';
import { finishOpeningAfterFonts } from '@pkgs/ui-root-shared-ts/fonts';
import type { JSX } from '@solidjs/web';
import {
  createSignal,
  onCleanup,
  onSettled,
  Show,
  untrack,
  useContext,
} from 'solid-js';

type AnimationFramePort = {
  readonly request: (callback: (timestampMs: number) => void) => number;
};
const PAINT_FALLBACK_MS = 50;

export function afterFirstRender(
  timers: Timers,
  frames: AnimationFramePort
): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      timers.setTimeout(resolve, 0);
    };
    frames.request(finish);
    timers.setTimeout(finish, PAINT_FALLBACK_MS);
  });
}

const PASS_THROUGH_OPENING: Opening = {
  queryTimers: () => null,
  ready: () => undefined,
  quietActivity: () => false,
  afterReveal: (callback) => callback(),
  stage: (run) => run(),
};

type Startup = Pick<Opening, 'afterReveal' | 'quietActivity' | 'queryTimers'>;
export const useBrowserOpening = (): Startup | null =>
  useContext(OpeningContext);
const useTransition = (): Opening =>
  useContext(OpeningContext) ?? PASS_THROUGH_OPENING;

export const useOpening = (): Startup => useTransition();

function createRevealGate(
  timers: Timers,
  frames: AnimationFramePort,
  reveal: () => void
): {
  readonly request: () => void;
  readonly stage: (run: () => void) => void;
} {
  const nextTurn = (): Promise<void> => afterFirstRender(timers, frames);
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

/** Coordinate application readiness with the browser's startup document and clock. */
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
  );
}

/** Signal readiness when the initial content has settled. */
export function OpeningContent(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const opening = useTransition();
  onSettled(opening.ready);
  return <>{props.children}</>;
}

/** Keep the startup experience available until the application can take over. */
export function OpeningStage(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const opening = useTransition();
  if (opening.queryTimers() === null) return props.children;
  const [due, setDue] = createSignal(false);
  opening.stage(() => setDue(true));
  return <Show when={due()}>{props.children}</Show>;
}

export {
  registerUiAgentTools,
  renderApplication,
} from '@pkgs/ui-root-client-ts/render-application';

export {
  ConnectionHealth,
  ConnectionDiagnostics,
} from '@pkgs/ui-root-client-ts/status-icon-slot';
