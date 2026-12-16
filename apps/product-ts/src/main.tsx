// @io-wall-ok network timers

import {
  type ColdSpacesIntent,
  ColdSpacesShell,
  type ColdSpacesShellProps,
  deferredModule,
} from '@libs/app-root-client-ts/cold-spaces-shell';
import { hasAnyPriorLocalDatabase } from '@libs/app-root-client-ts/local-db-boot-marker';
import { SpacesScreenView } from '@libs/spaces-client-ts/spaces-screen-view';
import { wallSpaceRoomTransport } from '@libs/spaces-client-ts/wall-room-transport';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { renderApplication } from '@pkgs/ui-shell-client-ts/browser-entry';
import {
  AfterReveal,
  BrowserOpening,
  OpeningContent,
  OpeningStep,
} from '@pkgs/ui-shell-client-ts/opening';
import type { JSX } from '@solidjs/web';
import { type Component, createSignal, onCleanup, Show } from 'solid-js';
import type {
  BrowserHttpTransport,
  FullBrowserAppProps,
} from './full-browser-runtime';
import './polyfill-entry';

const POST_REVEAL_IDLE_MS = 60_000;

const root = document.getElementById('root');
assert.ok(root !== null, 'root element is missing');

const http: BrowserHttpTransport = {
  fetch: (input: RequestInfo | URL, init?: RequestInit) =>
    globalThis.fetch(input, init),
};
const createRoom = () => wallSpaceRoomTransport(http.fetch);

const fullRuntime = deferredModule(() => import('./full-browser-runtime'));

function createAfterRevealLoader() {
  let revealed = false;
  let disposed = false;
  let waiters: (() => void)[] = [];
  const flush = (): void => {
    if (disposed || revealed) return;
    revealed = true;
    for (const notify of waiters.splice(0)) notify();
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
    waiters = [];
  };
  return { flush, deferUiAgent, dispose };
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

function replayColdAction(selector: string): void {
  const target = document.querySelector<HTMLElement>(selector);
  if (target !== null) {
    target.click();
    return;
  }
  document.addEventListener(
    'product-ready',
    () => {
      wallTimers.setTimeout(() => {
        document.querySelector<HTMLElement>(selector)?.click();
      }, 0);
    },
    { once: true }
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

function applyPendingColdIntent(
  intent: ColdSpacesIntent | null,
  prefetchRequested: boolean
): void {
  if (prefetchRequested || intent !== null) dispatchPrefetchNow();
  if (intent?.kind === 'start-space') {
    replayColdAction('[data-testid="space-start"]');
  } else if (intent?.kind === 'account-menu') {
    replayColdAction('[data-testid="status-current-user"]');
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
      .then((mod) => {
        if (disposed) return;
        const intent = pendingIntent;
        pendingIntent = null;
        if (intent?.kind === 'tab') {
          window.history.pushState(null, '', intent.href);
        }
        args.onLoaded({ component: mod.FullBrowserApp });
        applyPendingColdIntent(intent, prefetchRequested);
      })
      .catch(() => {
        loading = false;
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

function renderColdSpacesScreen(
  onStartSpace: () => Promise<never>
): JSX.Element {
  return (
    <SpacesScreenView
      status="ready"
      hostedCount={0}
      spaces={[]}
      showDiscover
      onStartSpace={onStartSpace}
      onOpenSpace={() => undefined}
      wrapLobby={(renderLobby) => (
        <OpeningStep>
          <OpeningContent>{renderLobby()}</OpeningContent>
        </OpeningStep>
      )}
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
        <AfterReveal
          timers={wallTimers}
          delayMs={POST_REVEAL_IDLE_MS}
          immediateEvent="app:prefetch-now"
          onDue={bridge.activate}
        />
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
              renderSpaces={renderColdSpacesScreen}
              onUsable={handleColdUsable}
              onIntent={bridge.setIntent}
            />
          ) : null
        }
      >
        {(loaded) => (
          <loaded.component
            http={http}
            createRoom={createRoom}
            onDisposeAgent={props.onDisposeAgent}
          />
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
