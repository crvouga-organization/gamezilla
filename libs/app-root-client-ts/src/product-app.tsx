import {
  reportAppPrefetched,
  reportAppUsable,
} from '@libs/app-env-client-ts/browser-boundaries';
import {
  useClientEnv,
  useSyncEnginePool,
} from '@libs/app-env-client-ts/client-env-context';
import { GlobalMenuIdentityRoot } from '@libs/app-env-client-ts/global-menu-identity-context';
import { i18n } from '@libs/app-root-shared-ts/i18n-boot';
import { DeferredFallback } from '@pkgs/async-root-client-ts/deferred-component';
import { deferredModule } from '@pkgs/async-root-shared-ts/deferred';
import { AppPreferences } from '@pkgs/design-system-client-ts/application-host';
import { OriginAvailabilityProvider } from '@pkgs/http-client-client-ts/solid';
import type { OriginAvailability } from '@pkgs/http-client-shared-ts/origin-availability';
import { prefetchMutationCapture } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { ScreenQueryOpening } from '@pkgs/sync-engine-client-ts/screen-query-opening';
import {
  Application,
  Journey,
} from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import {
  OpeningContent,
  OpeningStage,
  useOpening,
} from '@pkgs/ui-shell-client-ts/opening';
import { useNavigate } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { createSignal, Loading, onCleanup, onSettled, Show } from 'solid-js';
import { AppBarHost, SpaceBarDestinations } from './app-bar-host';
import { AppHeaderGlobalMenu } from './app-header-global-menu';
import { AppProvidersOuter, AppProvidersSession } from './app-providers';
import { useAppSubs } from './app-subs-context';
import { BootLoadingShell } from './boot-loading-shell';
import { ConnectionNotice } from './connection-notice';
import {
  type AppHostCapabilities,
  BROWSER_APP_HOST,
  EMBEDDED_APP_HOST,
} from './embedded-app-context';
import { EmbeddedHrefPersistence } from './embedded-href-persistence';
import { originAvailabilityFor } from './origin-availability-for-env';
import { RootErrorBoundary } from './root-error-boundary';
import { ScreenExperience } from './screen-experience';
import { SyncStatusRoot } from './sync-status-context';
import { PersistentTabDeck } from './tabs-layout';
import { WorkOfflineStatus } from './work-offline-status';

export type ProductAppProps = {
  /** Multi-App product-harness: in-memory router, no document-level shortcuts. */
  readonly embedded: boolean;
  /** Optional explicit host capability profile overriding embedded defaults. */
  readonly host?: AppHostCapabilities | undefined;
  /** Router outlet. */
  readonly children: JSX.Element;
};

const DEV_PERF_GUARDS = deferredModule(() => import('./long-frame-assertion'));

const ENGLISH_MESSAGES = deferredModule(
  () => import('@libs/app-root-shared-ts/en-messages')
);

function AppStatus(): JSX.Element {
  return (
    <Section purpose="heading">
      <WorkOfflineStatus />
      <ConnectionNotice />
    </Section>
  );
}

function PrefetchAfterOpening(props: {
  readonly installPerfAssertions: boolean;
  readonly onOpened: () => void;
  readonly onPrefetched: () => void;
}): JSX.Element {
  const subs = useAppSubs();
  const pool = useSyncEnginePool();
  const opening = useOpening();
  const env = useClientEnv();
  let disposed = false;
  let disposeGuards: (() => void) | undefined;
  let cancelIdle: (() => void) | undefined;
  onCleanup(() => {
    disposed = true;
    cancelIdle?.();
    disposeGuards?.();
  });
  const installGuards = (): void => {
    void DEV_PERF_GUARDS.load().then((guards) => {
      if (!disposed) disposeGuards ??= guards.installDevPerfGuards(env.timers);
    });
  };
  onSettled(() => {
    const runPrefetch = (): void => {
      if (disposed) return;
      void Promise.allSettled([
        ENGLISH_MESSAGES.load().then(({ messages }) =>
          i18n.load('en', messages)
        ),
        pool.mutationRegistry(),
        prefetchMutationCapture(),
        subs.prefetch(),
      ]).then(() => {
        reportAppPrefetched();
        if (!disposed) props.onPrefetched();
      });
    };
    const start = (): void => {
      props.onOpened();
      if (props.installPerfAssertions) installGuards();
      reportAppUsable();
      if (typeof requestIdleCallback === 'function') {
        const id = requestIdleCallback(() => runPrefetch(), { timeout: 1_500 });
        cancelIdle = () => cancelIdleCallback(id);
      } else {
        const id = setTimeout(runPrefetch, 150);
        cancelIdle = () => clearTimeout(id);
      }
    };
    opening.afterReveal(start);
  });
  return null;
}

function createGoToSpaces(args: {
  readonly reloadOnError: () => boolean;
  readonly isOnline: () => boolean;
  readonly hardReload: (path: string) => void;
  readonly navigate: ReturnType<typeof useNavigate>;
}): (reset: () => void) => void {
  return (reset) => {
    if (args.reloadOnError() && args.isOnline()) {
      args.hardReload('/');
      return;
    }
    args.navigate('/');
    reset();
  };
}

function useOriginAvailabilityLifecycle(
  availability: OriginAvailability
): void {
  onSettled(() => {
    availability.start();
    return () => availability.stop();
  });
}

function ProductAppBody(props: {
  readonly host: AppHostCapabilities;
  readonly children: JSX.Element;
  readonly onOpened: () => void;
}): JSX.Element {
  const subs = useAppSubs();
  const [prefetched, setPrefetched] = createSignal(false);
  return (
    <AppProvidersOuter host={props.host}>
      <Show when={props.host.persistHref}>
        <EmbeddedHrefPersistence />
      </Show>
      <SyncStatusRoot>
        <GlobalMenuIdentityRoot>
          <subs.Chrome>
            <Application
              status={<AppStatus />}
              account={<AppHeaderGlobalMenu />}
              notifications={<SpaceBarDestinations />}
              navigation={<AppBarHost />}
            >
              <AppProvidersSession>
                <Loading fallback={<BootLoadingShell />}>
                  <OpeningStage>
                    <OpeningContent>
                      <PrefetchAfterOpening
                        installPerfAssertions={props.host.installPerfAssertions}
                        onOpened={props.onOpened}
                        onPrefetched={() => setPrefetched(true)}
                      />
                      <DeferredFallback value={() => <BootLoadingShell />}>
                        <PersistentTabDeck
                          prewarmReady={() =>
                            prefetched() && props.host.prewarmTabs
                          }
                        >
                          {props.children}
                        </PersistentTabDeck>
                      </DeferredFallback>
                    </OpeningContent>
                  </OpeningStage>
                </Loading>
              </AppProvidersSession>
            </Application>
          </subs.Chrome>
        </GlobalMenuIdentityRoot>
      </SyncStatusRoot>
    </AppProvidersOuter>
  );
}

export function ProductApp(props: ProductAppProps): JSX.Element {
  const env = useClientEnv();
  const host = (): AppHostCapabilities =>
    props.host ?? (props.embedded ? EMBEDDED_APP_HOST : BROWSER_APP_HOST);
  const availability = originAvailabilityFor(env);
  const goToSpaces = createGoToSpaces({
    reloadOnError: () => host().reloadOnError,
    isOnline: () => env.lifecycle.isOnline(),
    hardReload: env.hardReload,
    navigate: useNavigate(),
  });
  const [openingActive, setOpeningActive] = createSignal(true);
  useOriginAvailabilityLifecycle(availability);
  return (
    <OriginAvailabilityProvider value={availability}>
      <AppPreferences
        kv={env.kv}
        motion={env.motion}
        location={host().documentHistory ? 'application' : 'embedded'}
      >
        <RootErrorBoundary
          copyError={env.clipboard.writeText}
          goToSpaces={goToSpaces}
        >
          <Journey history={host().documentHistory ? 'document' : 'local'}>
            <Show when={host().trackScreenExperience}>
              <ScreenExperience />
            </Show>
            <OpeningStage>
              <ProductAppBody
                host={host()}
                onOpened={() => setOpeningActive(false)}
              >
                <ScreenQueryOpening
                  value={() => (openingActive() ? env.timers : null)}
                >
                  {props.children}
                </ScreenQueryOpening>
              </ProductAppBody>
            </OpeningStage>
          </Journey>
        </RootErrorBoundary>
      </AppPreferences>
    </OriginAvailabilityProvider>
  );
}
