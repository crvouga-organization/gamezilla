// @io-wall-ok network

import { assert } from '@platform/assert-shared/singleton';
import { createBrowserFramePort } from '@platform/clock-shared/frame-scheduler';
import { monotonicClock, wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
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
  coldSpacesTab,
  deferredModule,
  isDeferredDownloadError,
  prepareColdAction,
  setDeferredRetryPause,
} from '@product/app-root-client/cold-spaces-shell';
import { hasAnyPriorLocalDatabase } from '@product/app-root-client/local-db-boot-marker';
import { createServerContact } from '@product/app-root-client/server-contact';
import { renderApplication } from '@product/ui-shell-client/browser-entry';
import {
  AfterReveal,
  BrowserOpening,
  OpeningHandover,
} from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { type Component, createSignal, onCleanup, Show } from 'solid-js';
import {
  type ColdRuntimeBridge,
  createColdRuntimeBridge,
} from './cold-runtime-bridge';
import type {
  BrowserHttpTransport,
  FullBrowserAppProps,
} from './full-browser-runtime';
import { pagePress } from './page-press';
import './polyfill-entry';
import { replayOnReplacement } from './replay-cold-action';
import { rescueWithNextRelease } from './rescue';

const POST_REVEAL_IDLE_MS = 60_000;
const UI_AGENT_AFTER_READY_MS = 100;

const root = document.getElementById('root');
assert.ok(root !== null, 'root element is missing');

const http: BrowserHttpTransport = {
  fetch: (input: RequestInfo | URL, init?: RequestInit) =>
    globalThis.fetch(input, init),
};

setDeferredRetryPause(
  (ms) => new Promise((resolve) => void wallTimers.setTimeout(resolve, ms))
);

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
  readonly onComplete: () => void;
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
  readonly onLoaded: (slot: FullRuntimeSlot) => void;
  readonly onLeave: () => void;
};

function inLaterTurn(run: () => void): void {
  wallTimers.setTimeout(run, 0);
}

function openAtColdAddress(intent: ColdSpacesIntent): boolean {
  if (intent.kind !== 'tab' && intent.kind !== 'play') return false;
  window.history.pushState(null, '', intent.href);
  return true;
}

function pressCold(intent: ColdSpacesIntent): () => void {
  return replayColdAction(intent, coldActionTarget(intent));
}

function beginColdIntent(intent: ColdSpacesIntent): () => void {
  const act = pressCold(intent);
  if (intent.kind === 'tab' || window.location.pathname === '/') return act;
  const goToSpaces = pressCold(coldSpacesTab);
  return () => {
    goToSpaces();
    act();
  };
}

function beginColdFocus(): (() => void) | undefined {
  const target = coldFocusTarget(document);
  return target === undefined ? undefined : replayColdAction(null, target);
}

function rescueUnlessOffline(error: unknown): void {
  if (!isDeferredDownloadError(error)) rescueWithNextRelease();
}

function reportCrash(error: unknown): void {
  const detail = error instanceof Error ? error : new Error(String(error));
  document.dispatchEvent(new CustomEvent('product-crash', { detail }));
}

function failFullRuntime(error: unknown): void {
  rescueUnlessOffline(error);
  reportCrash(error);
}

function loadFullRuntime() {
  return fullRuntime.load().catch((error: unknown) => {
    rescueUnlessOffline(error);
    throw error;
  });
}

function listenForStart(
  onPrefetchNow: () => void,
  onTouched: () => void
): () => void {
  const watching = new AbortController();
  const { signal } = watching;
  const touched = { capture: true, passive: true, once: true, signal };
  window.addEventListener('app:prefetch-now', onPrefetchNow, { signal });
  document.addEventListener('app:prefetch-now', onPrefetchNow, { signal });
  window.addEventListener('pointerdown', onTouched, touched);
  window.addEventListener('keydown', onTouched, touched);
  return () => watching.abort();
}

function useFullRuntime(
  args: FullRuntimeArgs
): ColdRuntimeBridge<ColdSpacesIntent> {
  const contact = createServerContact();
  let prefetchRequested = false;
  const bridge = createColdRuntimeBridge<
    ColdSpacesIntent,
    typeof import('./full-browser-runtime')
  >({
    load: loadFullRuntime,
    prepare: (mod) =>
      mod.prepareFullBrowserRuntime(http, args.frame, contact.allowed),
    finishLoading: (mod) => mod.loadAppAhead(),
    openAt: openAtColdAddress,
    beginIntent: beginColdIntent,
    beginFocus: beginColdFocus,
    pressReleased: pagePress.released,
    show: (mod) =>
      new Promise((onComplete) => {
        args.onLoaded({ component: mod.FullBrowserApp, onComplete });
      }),
    shown: (acted) => {
      if (prefetchRequested || acted) dispatchPrefetchNow();
    },
    leave: () => {
      pagePress.stop();
      args.onLeave();
    },
    later: inLaterTurn,
    onError: failFullRuntime,
  });
  const activate = (): void => {
    contact.allow();
    bridge.activate();
  };
  const onPrefetchNow = (): void => {
    prefetchRequested = true;
    activate();
  };
  const stopListening = listenForStart(onPrefetchNow, contact.allow);
  return {
    prepareAhead: () => {
      document.dispatchEvent(new Event('app:warm-local-database'));
      bridge.prepareAhead();
    },
    activate,
    setIntent: (intent) => {
      contact.allow();
      bridge.setIntent(intent);
    },
    dispose: () => {
      pagePress.stop();
      bridge.dispose();
      stopListening();
    },
  };
}

function handleColdUsable(): void {
  document.documentElement.dataset['appPrefetched'] ??= 'pending';
  document.dispatchEvent(new CustomEvent('feedback:app-usable'));
}

function AppBoot(props: {
  readonly root: HTMLElement;
  readonly onDisposeAgent: () => void;
  readonly frame: ColdSpacesShellProps['frame'];
}): JSX.Element {
  const coldEntry =
    window.location.pathname === '/' && !hasAnyPriorLocalDatabase();
  const [firstScreen, setFirstScreen] = createSignal(coldEntry);
  const [full, setFull] = createSignal<FullRuntimeSlot | null>(null);
  props.root.toggleAttribute('data-opening-behind', coldEntry);
  const bridge = useFullRuntime({
    frame: props.frame,
    onLoaded: setFull,
    onLeave: () => {
      props.root.removeAttribute('data-opening-behind');
      setFirstScreen(false);
    },
  });
  if (!coldEntry) bridge.activate();
  onCleanup(bridge.dispose);

  return (
    <>
      <Show when={coldEntry}>
        <AfterFirstScreenShown
          timers={wallTimers}
          frame={props.frame}
          onDue={bridge.prepareAhead}
        />
        <AfterFirstScreenIdle timers={wallTimers} onDue={bridge.activate} />
      </Show>
      <Show when={firstScreen()}>
        <ColdSpacesShell
          clock={wallClock}
          timers={wallTimers}
          frame={props.frame}
          onUsable={handleColdUsable}
          onIntent={bridge.setIntent}
        />
      </Show>
      <Show when={full()} keyed>
        {(slot) => (
          <OpeningHandover
            behind={coldEntry}
            timers={wallTimers}
            frames={props.frame}
            onComplete={slot.onComplete}
          >
            <slot.component http={http} onDisposeAgent={props.onDisposeAgent} />
          </OpeningHandover>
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
    monotonicNow: monotonicClock.now,
  });
  const dispose = renderApplication(
    () => (
      <BrowserOpening
        root={container}
        timers={wallTimers}
        frames={frames}
        pressReleased={pagePress.released}
      >
        <AfterReveal
          timers={wallTimers}
          delayMs={POST_REVEAL_IDLE_MS}
          onDue={uiAgent.flush}
        />
        <AppBoot
          root={container}
          onDisposeAgent={uiAgent.dispose}
          frame={frames}
        />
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
