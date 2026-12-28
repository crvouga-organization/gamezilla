// @io-wall-ok network

import { assert } from '@platform/assert-shared/singleton';
import {
  monotonicClock,
  wallClock,
  wallTimers,
} from '@platform/clock-shared/wall';
import {
  AfterFirstScreenIdle,
  AfterFirstScreenShown,
} from '@product/app-root-client/after-first-screen-idle';
import {
  type ColdSpacesIntent,
  ColdSpacesShell,
  type ColdSpacesShellProps,
  coldActionTarget,
  coldFocusTarget,
  deferredModule,
  prepareColdAction,
} from '@product/app-root-client/cold-spaces-shell';
import { hasAnyPriorLocalDatabase } from '@product/app-root-client/local-db-boot-marker';
import {
  createServerContact,
  type ServerContact,
} from '@product/app-root-client/server-contact';
import { renderApplication } from '@product/ui-shell-client/browser-entry';
import { AfterReveal, BrowserOpening } from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { type Component, createSignal, onCleanup, Show } from 'solid-js';
import { createBrowserFramePort } from './browser-frame-port';
import {
  type ColdRuntimeBridge,
  createColdRuntimeBridge,
  watchPress,
} from './cold-runtime-bridge';
import type {
  BrowserHttpTransport,
  FullBrowserAppProps,
} from './full-browser-runtime';
import './polyfill-entry';
import { replayOnReplacement } from './replay-cold-action';

const POST_REVEAL_IDLE_MS = 60_000;
const UI_AGENT_AFTER_READY_MS = 100;

const root = document.getElementById('root');
assert.ok(root !== null, 'root element is missing');

const http: BrowserHttpTransport = {
  fetch: (input: RequestInfo | URL, init?: RequestInit) =>
    globalThis.fetch(input, init),
};

const fullRuntime = deferredModule(() => import('./full-browser-runtime'));

function createAfterRevealLoader() {
  let revealed = false;
  let revealDue = false;
  let productReady = false;
  let disposed = false;
  let timer: unknown;
  let waiters: (() => void)[] = [];
  const flush = (): void => {
    timer = undefined;
    if (disposed || revealed) return;
    revealed = true;
    for (const notify of waiters.splice(0)) notify();
  };
  const scheduleFlush = (): void => {
    if (disposed || revealed || !revealDue || !productReady) return;
    if (timer !== undefined) return;
    timer = wallTimers.setTimeout(flush, UI_AGENT_AFTER_READY_MS);
  };
  const onProductReady = (): void => {
    productReady = true;
    scheduleFlush();
  };
  document.addEventListener('product-ready', onProductReady, { once: true });
  const requestFlush = (): void => {
    revealDue = true;
    scheduleFlush();
  };
  const deferUiAgent = <T,>(load: () => Promise<T>) =>
    deferredModule(
      () =>
        new Promise<T>((resolve, reject) => {
          if (disposed) return;
          const start = (): void => {
            if (!disposed) void load().then(resolve, reject);
          };
          if (revealed) start();
          else waiters.push(start);
        })
    );
  const dispose = (): void => {
    disposed = true;
    document.removeEventListener('product-ready', onProductReady);
    if (timer !== undefined) {
      wallTimers.clearTimeout(timer);
      timer = undefined;
    }
    waiters = [];
  };
  return { flush: requestFlush, deferUiAgent, dispose };
}

function replayColdAction(
  intent: ColdSpacesIntent | null,
  target: string
): () => void {
  const find = (): HTMLElement | null =>
    document.querySelector<HTMLElement>(`[data-testid="${target}"]`);
  const cold = find();
  const replay = prepareColdAction(intent, cold);
  return () =>
    replayOnReplacement(
      cold,
      {
        find,
        watch: (changed) => {
          const observer = new MutationObserver(changed);
          observer.observe(document.body, { childList: true, subtree: true });
          return () => observer.disconnect();
        },
        after: (ms, run) => {
          wallTimers.setTimeout(run, ms);
        },
      },
      replay
    );
}

type FullRuntimeSlot = {
  readonly component: Component<FullBrowserAppProps>;
};

function dispatchPrefetchNow(): void {
  const fire = (): void => {
    window.dispatchEvent(new Event('app:prefetch-now'));
  };
  wallTimers.setTimeout(fire, 0);
  document.addEventListener(
    'product-ready',
    () => {
      wallTimers.setTimeout(fire, 0);
    },
    { once: true }
  );
}

type FullRuntimeArgs = {
  readonly frame: ColdSpacesShellProps['frame'];
  readonly contact: ServerContact;
  readonly onLoaded: (slot: FullRuntimeSlot) => void;
};

function inLaterTurn(run: () => void): void {
  wallTimers.setTimeout(run, 0);
}

function beginColdIntent(intent: ColdSpacesIntent): () => void {
  if (intent.kind === 'tab') window.history.pushState(null, '', intent.href);
  const target = coldActionTarget(intent);
  return target === undefined
    ? () => undefined
    : replayColdAction(intent, target);
}

function beginColdFocus(): (() => void) | undefined {
  const target = coldFocusTarget(document);
  return target === undefined ? undefined : replayColdAction(null, target);
}

function reportCrash(error: unknown): void {
  const detail = error instanceof Error ? error : new Error(String(error));
  document.dispatchEvent(new CustomEvent('product-crash', { detail }));
}

function useFullRuntime(
  args: FullRuntimeArgs
): ColdRuntimeBridge<ColdSpacesIntent> {
  let prefetchRequested = false;
  const press = watchPress(window, inLaterTurn);
  const bridge = createColdRuntimeBridge<
    ColdSpacesIntent,
    typeof import('./full-browser-runtime')
  >({
    load: () => fullRuntime.load(),
    prepare: (mod) =>
      mod.prepareFullBrowserRuntime(http, args.frame, args.contact.allowed),
    finishLoading: (mod) => mod.loadAppAhead(),
    beginIntent: beginColdIntent,
    beginFocus: beginColdFocus,
    pressReleased: press.released,
    show: (mod) => args.onLoaded({ component: mod.FullBrowserApp }),
    shown: (acted) => {
      press.stop();
      if (prefetchRequested || acted) dispatchPrefetchNow();
    },
    later: inLaterTurn,
    onError: reportCrash,
  });
  const onPrefetchNow = (): void => {
    prefetchRequested = true;
    args.contact.allow();
    bridge.activate();
  };
  const touched = { capture: true, passive: true, once: true };
  window.addEventListener('app:prefetch-now', onPrefetchNow);
  document.addEventListener('app:prefetch-now', onPrefetchNow);
  window.addEventListener('pointerdown', args.contact.allow, touched);
  window.addEventListener('keydown', args.contact.allow, touched);
  return {
    prepareAhead: bridge.prepareAhead,
    activate: bridge.activate,
    setIntent: (intent) => {
      args.contact.allow();
      bridge.setIntent(intent);
    },
    dispose: () => {
      press.stop();
      bridge.dispose();
      window.removeEventListener('app:prefetch-now', onPrefetchNow);
      document.removeEventListener('app:prefetch-now', onPrefetchNow);
      window.removeEventListener('pointerdown', args.contact.allow, true);
      window.removeEventListener('keydown', args.contact.allow, true);
    },
  };
}

function handleColdUsable(): void {
  document.documentElement.dataset['appPrefetched'] ??= 'pending';
  document.dispatchEvent(new CustomEvent('feedback:app-usable'));
}

function AppBoot(props: {
  readonly onDisposeAgent: () => void;
  readonly frame: ColdSpacesShellProps['frame'];
}): JSX.Element {
  const coldEntry =
    window.location.pathname === '/' && !hasAnyPriorLocalDatabase();
  const [full, setFull] = createSignal<FullRuntimeSlot | null>(null);
  const contact = createServerContact();
  const bridge = useFullRuntime({
    frame: props.frame,
    contact,
    onLoaded: (slot) => setFull(slot),
  });
  const prepareAhead = (): void => {
    document.dispatchEvent(new Event('app:warm-local-database'));
    bridge.prepareAhead();
  };
  const startUntouched = (): void => {
    contact.allow();
    bridge.activate();
  };
  if (!coldEntry) {
    contact.allow();
    bridge.activate();
  }
  onCleanup(() => bridge.dispose());

  return (
    <>
      <Show when={coldEntry}>
        <AfterFirstScreenShown
          timers={wallTimers}
          frame={props.frame}
          onDue={prepareAhead}
        />
        <AfterFirstScreenIdle timers={wallTimers} onDue={startUntouched} />
      </Show>
      <Show
        when={full()}
        keyed
        fallback={
          coldEntry ? (
            <ColdSpacesShell
              clock={wallClock}
              timers={wallTimers}
              frame={props.frame}
              onUsable={handleColdUsable}
              onIntent={bridge.setIntent}
            />
          ) : null
        }
      >
        {(loaded) => (
          <loaded.component http={http} onDisposeAgent={props.onDisposeAgent} />
        )}
      </Show>
    </>
  );
}

function renderAppBoot(container: HTMLElement): void {
  container.replaceChildren();
  const uiAgent = createAfterRevealLoader();
  const frames = createBrowserFramePort({
    view: window,
    timers: wallTimers,
    now: wallClock.now,
    monotonicNow: monotonicClock.now,
  });
  const dispose = renderApplication(
    () => (
      <BrowserOpening root={container} timers={wallTimers} frames={frames}>
        <AfterReveal
          timers={wallTimers}
          delayMs={POST_REVEAL_IDLE_MS}
          onDue={uiAgent.flush}
        />
        <AppBoot onDisposeAgent={uiAgent.dispose} frame={frames} />
      </BrowserOpening>
    ),
    container,
    uiAgent.deferUiAgent
  );
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      uiAgent.dispose();
      dispose();
    });
  }
}

renderAppBoot(root);
