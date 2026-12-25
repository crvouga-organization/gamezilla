import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  ActiveJourney,
  AppPreferences,
  DeviceFeedback,
} from '@platform/design-system-client/application-host';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import {
  Application,
  Journey,
} from '@platform/ui-semantic-client/semantic-page';
import {
  Destinations,
  PrimaryJourney,
  Section,
  useDestinations,
} from '@platform/ui-semantic-client/semantic-section';
import { BOOT_GLOBAL_MENU_IDENTITY } from '@product/app-env-client/global-menu-identity-context';
import type { SubClient } from '@product/app-module-client/client';
import { composeSubClients } from '@product/app-module-client/compose-client';
import { i18n } from '@product/app-root-shared/i18n-boot';
import { createRouter, memoryHistory } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { AppBarView } from './app-bar-view';
import { AppHeaderGlobalMenuView } from './app-header-global-menu-view';
import { AppTabBarView } from './app-tab-bar-view';
import type { AppTabSpec } from './app-tabs';
import { createInMemoryClientPorts } from './in-memory-client-ports';

const NOOP = (): void => undefined;

const ZERO_INBOX = (): (() => number) => () => 0;

function toTabSpecs(subs: readonly SubClient[]): readonly AppTabSpec[] {
  const composed = composeSubClients(subs);
  return composed.tabs.map((tab) => ({
    name: tab.name,
    href: tab.href,
    label: tab.label(),
    destination:
      typeof tab.destination === 'object'
        ? { ...tab.destination, inbox: ZERO_INBOX }
        : tab.destination,
    testID: tab.testID,
    alsoActiveUnder: tab.alsoActiveUnder,
    showInSpaceBar: tab.showInSpaceBar,
  }));
}

function StaticHomeDeck(props: {
  readonly tabs: readonly AppTabSpec[];
  readonly home: () => JSX.Element;
}): JSX.Element {
  const destinations = [{ path: '/' }];
  const routes = useDestinations(destinations, () => false);
  return (
    <PrimaryJourney
      destinations={destinations}
      retained={['/more', '/profile/edit']}
      primary={
        <Destinations
          routes={routes}
          open={() => props.home()}
          navigation={
            <AppTabBarView tabs={props.tabs} pathname="/" onSelect={NOOP} />
          }
        />
      }
    >
      {null}
    </PrimaryJourney>
  );
}

function StaticApplicationChrome(props: {
  readonly subs: readonly SubClient[];
  readonly home: () => JSX.Element;
}): JSX.Element {
  const tabs = createMemo(() => toTabSpecs(props.subs));
  return (
    <ActiveJourney history="document">
      <Application
        status={<Section purpose="bar">{null}</Section>}
        account={
          <AppHeaderGlobalMenuView
            identity={BOOT_GLOBAL_MENU_IDENTITY}
            connectivity="online"
            onNavigate={NOOP}
          />
        }
        notifications={null}
        navigation={<AppBarView tabs={tabs()} pathname="/" onSelect={NOOP} />}
      >
        <StaticHomeDeck tabs={tabs()} home={props.home} />
      </Application>
    </ActiveJourney>
  );
}

/**
 * Renders the real production application frame around the initial `/` home
 * screen for build-time prerendering. Uses the same semantic shell, navigation
 * bars and empty-state components as `ProductApp` so the first paint matches
 * the hydrated application without drift or layout shift.
 */
export function FreshLandingShell(props: {
  readonly subs: readonly SubClient[];
  readonly viewport?:
    | { readonly width: number; readonly height: number }
    | undefined;
  readonly home: () => JSX.Element;
}): JSX.Element {
  const time = createHarnessClock();
  const ports = createInMemoryClientPorts({
    clock: time.clock,
    timers: time.timers,
  });
  const kv = new KvImplInMemory();
  const Router = createRouter({
    routes: [{ path: '/', component: () => null }],
    history: memoryHistory(),
  });
  return (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <AppPreferences
        kv={kv}
        motion={ports.motion}
        location="embedded"
        viewport={props.viewport}
      >
        <Router>
          {() => (
            <Journey history="local">
              <DeviceFeedback
                audio={ports.audio}
                haptics={ports.haptics}
                opening={() => true}
              >
                <I18nProvider i18n={i18n}>
                  <StaticApplicationChrome
                    subs={props.subs}
                    home={props.home}
                  />
                </I18nProvider>
              </DeviceFeedback>
            </Journey>
          )}
        </Router>
      </AppPreferences>
    </ClockProvider>
  );
}
