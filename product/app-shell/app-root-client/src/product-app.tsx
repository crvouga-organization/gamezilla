import {
  DeferredFallback,
  deferredComponent,
  setMissingNotice,
} from '@platform/async-client/deferred-component';
import { deferredModule, expectSoon } from '@platform/async-shared/deferred';
import { setDeferredReachable } from '@platform/async-shared/retry-pause';
import type { Timers } from '@platform/clock-shared/types';
import { AppPreferences } from '@platform/design-system-client/application-host';
import type { OriginAvailability } from '@platform/http-client-shared/origin-availability';
import { OriginAvailabilityProvider } from '@platform/http-context-client/solid';
import { ScreenQueryOpening } from '@platform/sync-engine-snapshots-client/screen-query-opening';
import {
  normalizePath,
  usePathname,
} from '@platform/ui-semantic-client/semantic-navigation';
import {
  Application,
  Journey,
} from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  reportAppPrefetched,
  reportAppUsable,
} from '@product/app-env-client/browser-boundaries';
import {
  useClientEnv,
  useSyncEnginePool,
} from '@product/app-env-client/client-env-context';
import { GlobalMenuIdentityRoot } from '@product/app-env-client/global-menu-identity-context';
import {
  AfterReveal,
  OpeningContent,
  OpeningStage,
  OpeningStep,
  useOpening,
} from '@product/ui-shell-client/opening';
import { useNavigate } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { createSignal, Loading, onCleanup, onSettled, Show } from 'solid-js';
import { DeferredAccount } from './account-route';
import { AppBarHost, SpaceBarDestinations } from './app-bar-host';
import { AppHeaderGlobalMenu } from './app-header-global-menu';
import { AppProvidersOuter, AppProvidersSession } from './app-providers';
import { useAppSubs } from './app-subs-context';
import {
  BillingAccessLiveBridge,
  BillingAccessRoot,
} from './billing-access-context';
import { BootLoadingShell, ScreenOnItsWay } from './boot-loading-shell';
import { ConnectionNotice } from './connection-notice';
import {
  type AppHostCapabilities,
  BROWSER_APP_HOST,
  EMBEDDED_APP_HOST,
} from './embedded-app-context';
import { EmbeddedHrefPersistence } from './embedded-href-persistence';
import { DeferredSettings } from './more';
import { originAvailabilityFor } from './origin-availability-for-env';
import { RootErrorBoundary } from './root-error-boundary';
import { ScreenExperience } from './screen-experience';
import { SyncStatusRoot } from './sync-status-context';
import { PersistentTabDeck } from './tabs-layout';
import { stageTabImports, yieldForPrewarm } from './turn-gap';
import { warmModeration } from './warm-moderation';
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

const UnopenedDialog = deferredComponent(
  () => import('@product/app-env-client/refused-change-notice'),
  'UnopenedDialog',
  { fallback: () => null, whenMissing: 'arrive-later' }
);

const DEV_PERF_GUARDS = deferredModule(() => import('./long-frame-assertion'));

const CREATE_MUTATION_CLIENT = deferredModule(
  () => import('@platform/sync-engine-client/create-mutation-client')
);

function AppStatus(): JSX.Element {
  return (
    <Section purpose="bar">
      <WorkOfflineStatus />
      <ConnectionNotice />
    </Section>
  );
}

type Prewarm = {
  readonly signal: AbortSignal;
  readonly yieldTurn: () => Promise<void>;
};

const prewarmUntil = (signal: AbortSignal, timers: Timers): Prewarm => ({
  signal,
  yieldTurn: () => yieldForPrewarm(signal, timers),
});

function createTabWarmer(
  subs: ReturnType<typeof useAppSubs>,
  enabled: () => boolean,
  prewarm: Prewarm
): () => Promise<void> {
  let warming: Promise<void> | undefined;
  return () => {
    if (!enabled()) return Promise.resolve();
    return (warming ??= stageTabImports(
      subs.routes.flatMap((route) =>
        route.tab && route.component.preload ? [route.component.preload] : []
      ),
      () => prewarm.signal.aborted || !enabled(),
      prewarm.yieldTurn
    ).finally(() => {
      if (!enabled()) warming = undefined;
    }));
  };
}

function prefetchInStages(
  warmTabs: () => Promise<void>,
  pool: ReturnType<typeof useSyncEnginePool>,
  subs: ReturnType<typeof useAppSubs>,
  prewarm: Prewarm
): Promise<void> {
  return stageTabImports(
    [
      warmTabs,
      () => pool.mutationRegistry(),
      () =>
        CREATE_MUTATION_CLIENT.load().then((m) => m.prefetchMutationCapture()),
      () => subs.prefetch(),
    ],
    () => prewarm.signal.aborted,
    prewarm.yieldTurn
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
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const prewarm = prewarmUntil(signal, env.timers);
  let disposeGuards: (() => void) | undefined;
  onCleanup(() => {
    lifetime.abort();
    disposeGuards?.();
  });
  const installGuards = (): void => {
    void DEV_PERF_GUARDS.load().then((guards) => {
      if (signal.aborted) return;
      disposeGuards ??= guards.installDevPerfGuards(env.timers);
    });
  };
  const warmTabs = createTabWarmer(
    subs,
    () => props.prewarmTabs && isTabRoutePath(subs.routes, pathname()),
    prewarm
  );
  const runPrefetch = (): void => {
    if (signal.aborted) return;
    void prefetchInStages(warmTabs, pool, subs, prewarm).then(() => {
      if (signal.aborted) return;
      reportAppPrefetched();
      props.onPrefetched();
      void warmModeration({ rules: env.moderation, ...prewarm });
    });
  };
  onSettled(() => {
    const start = (): void => {
      props.onOpened();
      if (isTabRoutePath(subs.routes, pathname())) void warmTabs();
      expectSoon(DeferredSettings.preload);
      expectSoon(DeferredAccount.preload);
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
    setMissingNotice(UnopenedDialog);
    setDeferredReachable((signal) => availability.waitUntilAvailable(signal));
    return () => {
      setDeferredReachable(undefined);
      availability.stop();
    };
  });
}

function StagedMount(props: { readonly children: JSX.Element }): JSX.Element {
  return <OpeningStep afterReveal>{props.children}</OpeningStep>;
}

function ApplicationNavigation(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Application
      status={<AppStatus />}
      account={<AppHeaderGlobalMenu />}
      notifications={<SpaceBarDestinations />}
      navigation={<AppBarHost />}
    >
      {props.children}
    </Application>
  );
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
      <StagedMount>
        <SyncStatusRoot>
          <GlobalMenuIdentityRoot>
            <BillingAccessRoot>
              <subs.Chrome>
                <ApplicationNavigation>
                  <StagedMount>
                    <AppProvidersSession>
                      <Loading fallback={<BootLoadingShell />}>
                        <OpeningContent>
                          <Show when={subs.subNames.includes('billing')}>
                            <BillingAccessLiveBridge />
                          </Show>
                          <PrefetchAfterOpening
                            installPerfAssertions={
                              props.host.installPerfAssertions
                            }
                            onOpened={props.onOpened}
                            prewarmTabs={props.host.prewarmTabs}
                            onPrefetched={() => setPrefetched(true)}
                          />
                          <DeferredFallback value={() => <ScreenOnItsWay />}>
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
                </ApplicationNavigation>
              </subs.Chrome>
            </BillingAccessRoot>
          </GlobalMenuIdentityRoot>
        </SyncStatusRoot>
      </StagedMount>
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
