// @io-wall-ok network timers

import { AfterFirstScreenIdle } from '@libs/app-root-client-ts/after-first-screen-idle';
import {
  type ColdSpacesIntent,
  ColdSpacesShell,
  type ColdSpacesShellProps,
  deferredModule,
} from '@libs/app-root-client-ts/cold-spaces-shell';
import { hasAnyPriorLocalDatabase } from '@libs/app-root-client-ts/local-db-boot-marker';
import { printedPicture } from '@libs/app-root-client-ts/printed-picture';
import { QuickPlayShelfView } from '@libs/quick-play-client-ts/quick-play-shelf-view';
import { QuickPlayGames } from '@libs/runtime-client-ts/quick-play-games';
import { OpeningHandles as Handles } from '@libs/test-ids-shared-ts/opening-handles';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { renderApplication } from '@pkgs/ui-shell-client-ts/browser-entry';
import { AfterReveal, BrowserOpening } from '@pkgs/ui-shell-client-ts/opening';
import type { JSX } from '@solidjs/web';
import { type Component, createSignal, onCleanup, Show } from 'solid-js';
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

function createBrowserAnimationFramePort(): ColdSpacesShellProps['frame'] {
  return {
    synchronizedWithPaint:
      typeof globalThis.requestAnimationFrame === 'function',
    request: (callback) => {
      if (typeof globalThis.requestAnimationFrame === 'function') {
        return globalThis.requestAnimationFrame(callback);
      }
      const handle = wallTimers.setTimeout(() => callback(wallClock.now()), 16);
      return typeof handle === 'number' ? handle : 0;
    },
    cancel: (handle) => {
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(handle);
      }
      wallTimers.clearTimeout(handle);
    },
  };
}

function replayColdAction(selector: string): () => void {
  const find = (): HTMLElement | null =>
    document.querySelector<HTMLElement>(selector);
  const cold = find();
  return () =>
    replayOnReplacement(cold, {
      find,
      watch: (changed) => {
        const observer = new MutationObserver(changed);
        observer.observe(document.body, { childList: true, subtree: true });
        return () => observer.disconnect();
      },
      after: (ms, run) => {
        wallTimers.setTimeout(run, ms);
      },
    });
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

function coldIntentSelectors(
  intent: ColdSpacesIntent | null
): readonly string[] {
  switch (intent?.kind) {
    case 'start-space':
      return ['[data-testid="space-start"]'];
    case 'account-menu':
      return ['[data-testid="status-current-user"]'];
    case 'discover':
      return ['[data-testid="spaces-list-ready"] [role="tab"]:nth-of-type(2)'];
    case 'play':
      return intent.choiceTestIds.map((id) => `[data-testid="${id}"]`);
    default:
      return [];
  }
}

function createColdRuntimeBridge(args: {
  readonly onLoaded: (slot: FullRuntimeSlot) => void;
}) {
  let pendingIntent: ColdSpacesIntent | null = null;
  let prefetchRequested = false;
  let loading = false;
  let disposed = false;

  const activate = (): void => {
    if (loading || disposed) return;
    loading = true;
    void fullRuntime
      .load()
      .then(async (mod) => {
        if (disposed) return;
        const intent = pendingIntent;
        pendingIntent = null;
        if (intent?.kind === 'tab') {
          window.history.pushState(null, '', intent.href);
        }
        const coldActions = coldIntentSelectors(intent).map(replayColdAction);
        const replay = (): void => {
          if (disposed) return;
          for (const act of coldActions) act();
        };
        await mod.prepareFullBrowserRuntime(http);
        if (disposed) return;
        args.onLoaded({ component: mod.FullBrowserApp });
        if (coldActions.length > 0) wallTimers.setTimeout(replay, 0);
        if (prefetchRequested || intent !== null) dispatchPrefetchNow();
      })
      .catch((error: unknown) => {
        loading = false;
        const normalized =
          error instanceof Error ? error : new Error(String(error));
        document.dispatchEvent(
          new CustomEvent('product-crash', { detail: normalized })
        );
      });
  };

  const onPrefetchNow = (): void => {
    prefetchRequested = true;
    activate();
  };
  window.addEventListener('app:prefetch-now', onPrefetchNow);
  document.addEventListener('app:prefetch-now', onPrefetchNow);

  return {
    activate,
    setIntent: (intent: ColdSpacesIntent): void => {
      pendingIntent = intent;
      activate();
    },
    dispose: (): void => {
      disposed = true;
      window.removeEventListener('app:prefetch-now', onPrefetchNow);
      document.removeEventListener('app:prefetch-now', onPrefetchNow);
    },
  };
}

function ColdPlay(props: {
  readonly onIntent: (intent: ColdSpacesIntent) => void;
}): JSX.Element {
  const [opening, setOpening] = createSignal<string>();
  return (
    <QuickPlayShelfView
      opening={opening()}
      meanwhile={printedPicture}
      onChooseKind={(kind) =>
        props.onIntent({
          kind: 'play',
          choiceTestIds: [Handles.quickPlayWith(kind)],
        })
      }
      onPlay={(game, _kind, chosen) => {
        setOpening(game);
        props.onIntent({
          kind: 'play',
          choiceTestIds: [
            Handles.quickPlayWith(chosen),
            Handles.quickPlay(game),
          ],
        });
      }}
    />
  );
}

function AppBoot(props: {
  readonly onDisposeAgent: () => void;
  readonly frame: ColdSpacesShellProps['frame'];
}): JSX.Element {
  const coldEntry =
    window.location.pathname === '/' && !hasAnyPriorLocalDatabase();
  const [full, setFull] = createSignal<FullRuntimeSlot | null>(null);
  const bridge = createColdRuntimeBridge({
    onLoaded: (slot) => setFull(slot),
  });
  if (!coldEntry) bridge.activate();
  onCleanup(() => bridge.dispose());

  const handleColdUsable = (): void => {
    document.documentElement.dataset['appPrefetched'] ??= 'pending';
    document.dispatchEvent(new CustomEvent('feedback:app-usable'));
  };

  return (
    <>
      <Show when={coldEntry && full() === null}>
        <AfterFirstScreenIdle timers={wallTimers} onDue={bridge.activate} />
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
              play={() => (
                <QuickPlayGames>
                  <ColdPlay onIntent={bridge.setIntent} />
                </QuickPlayGames>
              )}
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
  const frames = createBrowserAnimationFramePort();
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
