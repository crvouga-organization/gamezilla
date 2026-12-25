import {
  reportAppPrefetched,
  reportAppUsable,
} from '@libs/app-env-client-ts/browser-boundaries';
import {
  useClientEnv,
  useSyncEnginePool,
} from '@libs/app-env-client-ts/client-env-context';
import { GlobalMenuIdentityRoot } from '@libs/app-env-client-ts/global-menu-identity-context';
import { DeferredFallback } from '@pkgs/async-root-client-ts/deferred-component';
import { deferredModule } from '@pkgs/async-root-shared-ts/deferred';
import { AppPreferences } from '@pkgs/design-system-client-ts/application-host';
import { OriginAvailabilityProvider } from '@pkgs/http-client-client-ts/solid';
import type { OriginAvailability } from '@pkgs/http-client-shared-ts/origin-availability';
import { ScreenQueryOpening } from '@pkgs/sync-engine-client-ts/screen-query-opening';
import {
  normalizePath,
  usePathname,
} from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import {
  Application,
  Journey,
} from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import {
  AfterReveal,
  OpeningContent,
  OpeningStage,
  OpeningStep,
  useOpening,
} from '@pkgs/ui-shell-client-ts/opening';
import { useNavigate } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { createSignal, Loading, onCleanup, onSettled, Show } from 'solid-js';
import { AppBarHost, SpaceBarDestinations } from './app-bar-host';
import { AppHeaderGlobalMenu } from './app-header-global-menu';
import { AppProvidersOuter, AppProvidersSession } from './app-providers';
import { useAppSubs } from './app-subs-context';
import {
  BillingAccessLiveBridge,
  BillingAccessRoot,
} from './billing-access-context';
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
import { stageTabImports } from './turn-gap';
import { WorkOfflineStatus } from './work-offline-status';

export type ProductAppProps = {
  /** Multi-App product-harness: in-memory router, no document-level shortcuts. */
  readonly embedded: boolean;
  /** Optional explicit host capability profile overriding embedded defaults. */
  readonly host?: AppHostCapabilities | undefined;
  /** Router outlet. */
  readonly children: JSX.Element;
};

const POST_REVEAL_PREFETCH_IDLE_MS = 60_000;

const DEV_PERF_GUARDS = deferredModule(() => import('./long-frame-assertion'));

const CREATE_MUTATION_CLIENT = deferredModule(
  () => import('@pkgs/sync-engine-client-ts/create-mutation-client')
);

function AppStatus(): JSX.Element {
  return (
    <Section purpose="bar">
      <WorkOfflineStatus />
      <ConnectionNotice />
    </Section>
  );
}

function createTabWarmer(
  subs: ReturnType<typeof useAppSubs>,
  enabled: () => boolean,
  disposed: () => boolean
): () => Promise<void> {
  let warming: Promise<void> | undefined;
  return () => {
    if (!enabled()) return Promise.resolve();
    return (warming ??= stageTabImports(
      subs.routes.flatMap((route) =>
        route.tab && route.component.preload ? [route.component.preload] : []
      ),
      disposed
    ));
  };
}

function prefetchInStages(
  warmTabs: () => Promise<void>,
  pool: ReturnType<typeof useSyncEnginePool>,
  subs: ReturnType<typeof useAppSubs>,
  disposed: () => boolean
): Promise<void> {
  return stageTabImports(
    [
      warmTabs,
      () => pool.mutationRegistry(),
      () =>
        CREATE_MUTATION_CLIENT.load().then((m) => m.prefetchMutationCapture()),
      () => subs.prefetch(),
    ],
    disposed
  );
}

export function isTabRoutePath(
  routes: readonly {
    readonly path: string;
    readonly tab?: boolean | undefined;
  }[],
  pathname: string
): boolean {
  const normalized = normalizePath(pathname);
  return routes.some(
    (route) => route.tab === true && normalizePath(route.path) === normalized
  );
}

function PrefetchAfterOpening(props: {
  readonly installPerfAssertions: boolean;
  readonly onOpened: () => void;
  readonly prewarmTabs: boolean;
  readonly onPrefetched: () => void;
}): JSX.Element {
  const subs = useAppSubs();
  const pool = useSyncEnginePool();
  const opening = useOpening();
  const env = useClientEnv();
  const pathname = usePathname();
  let disposed = false;
  let disposeGuards: (() => void) | undefined;
  onCleanup(() => {
    disposed = true;
    disposeGuards?.();
  });
  const installGuards = (): void => {
    void DEV_PERF_GUARDS.load().then((guards) => {
      if (!disposed) disposeGuards ??= guards.installDevPerfGuards(env.timers);
    });
  };
  const warmTabs = createTabWarmer(
    subs,
    () => props.prewarmTabs,
    () => disposed
  );
  const runPrefetch = (): void => {
    if (disposed) return;
    void prefetchInStages(warmTabs, pool, subs, () => disposed).then(() => {
      if (disposed) return;
      reportAppPrefetched();
      props.onPrefetched();
    });
  };
  onSettled(() => {
    const start = (): void => {
      props.onOpened();
      if (isTabRoutePath(subs.routes, pathname())) void warmTabs();
      if (props.installPerfAssertions) installGuards();
      reportAppUsable();
    };
    opening.afterReveal(start);
  });
  return (
    <AfterReveal
      timers={env.timers}
      delayMs={POST_REVEAL_PREFETCH_IDLE_MS}
      immediateEvent="app:prefetch-now"
      onDue={runPrefetch}
    />
  );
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

function StagedMount(props: { readonly children: JSX.Element }): JSX.Element {
  return <OpeningStep afterReveal>{props.children}</OpeningStep>;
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
          <BillingAccessRoot>
            <subs.Chrome>
              <Application
                status={<AppStatus />}
                account={<AppHeaderGlobalMenu />}
                notifications={<SpaceBarDestinations />}
                navigation={<AppBarHost />}
              >
                <StagedMount>
                  <AppProvidersSession>
                    <Loading fallback={<BootLoadingShell />}>
                      <OpeningContent>
                        <BillingAccessLiveBridge />
                        <PrefetchAfterOpening
                          installPerfAssertions={
                            props.host.installPerfAssertions
                          }
                          onOpened={props.onOpened}
                          prewarmTabs={props.host.prewarmTabs}
                          onPrefetched={() => setPrefetched(true)}
                        />
                        <DeferredFallback value={() => <BootLoadingShell />}>
                          <StagedMount>
                            <PersistentTabDeck
                              prewarmReady={() =>
                                prefetched() && props.host.prewarmTabs
                              }
                            >
                              {props.children}
                            </PersistentTabDeck>
                          </StagedMount>
                        </DeferredFallback>
                      </OpeningContent>
                    </Loading>
                  </AppProvidersSession>
                </StagedMount>
              </Application>
            </subs.Chrome>
          </BillingAccessRoot>
        </GlobalMenuIdentityRoot>
      </SyncStatusRoot>
    </AppProvidersOuter>
  );
}

/** The whole product: its shell, navigation and every screen inside it. */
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
