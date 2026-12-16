import { i18n } from '@libs/app-root-shared-ts/i18n-boot';
import { OpeningHandles as Handles } from '@libs/test-ids-shared-ts/opening-handles';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import { AppPreferences } from '@pkgs/design-system-client-ts/application-host';
import { createMotionPreference } from '@pkgs/device-shared-ts/motion-preference';
import { KvImplWeb } from '@pkgs/kv-web-client-ts/impl-kv-web';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { I18nProvider } from '@pkgs/lingui-solid-client-ts/runtime';
import {
  AccountMenuTrigger,
  Portrait,
} from '@pkgs/ui-semantic-client-ts/semantic-identity';
import {
  Application,
  InteractionHost,
  Journey,
} from '@pkgs/ui-semantic-client-ts/semantic-page';
import {
  Destinations,
  PrimaryJourney,
  Section,
  useDestinations,
} from '@pkgs/ui-semantic-client-ts/semantic-section';
import { OpeningStep, useOpening } from '@pkgs/ui-shell-client-ts/opening';
import { createRouter } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { createMemo, onSettled } from 'solid-js';
import { AppTabBarView } from './app-tab-bar-view';
import type { AppTabSpec } from './app-tabs';

export { deferredModule } from '@pkgs/async-root-shared-ts/deferred';

export type ColdSpacesIntent =
  | { readonly kind: 'start-space' }
  | { readonly kind: 'account-menu' }
  | { readonly kind: 'tab'; readonly href: string };

export type ColdSpacesShellProps = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly frame: FramePort;
  readonly reducedMotion?: boolean | undefined;
  readonly renderSpaces: (onStartSpace: () => Promise<never>) => JSX.Element;
  readonly onUsable: () => void;
  readonly onIntent: (intent: ColdSpacesIntent) => void;
};

type ColdTab = AppTabSpec & { readonly path: string };

function useColdTabs(): () => readonly ColdTab[] {
  const { t } = useLingui();
  return createMemo((): readonly ColdTab[] => [
    {
      name: 'Spaces',
      href: '/',
      path: '/',
      alsoActiveUnder: ['/space'],
      label: t`Spaces`,
      destination: 'spaces',
      testID: Handles.tabSpaces,
    },
    {
      name: 'Search',
      href: '/search',
      path: '/search',
      label: t`Search`,
      destination: 'search',
      testID: Handles.tabSearch,
    },
    {
      name: 'Notifications',
      href: '/notifications',
      path: '/notifications',
      label: t`Notifications`,
      destination: { inbox: () => () => 0 },
      testID: Handles.tabNotifications,
      showInSpaceBar: true,
    },
    {
      name: 'ProfileTab',
      href: '/profile',
      path: '/profile',
      alsoActiveUnder: ['/more'],
      label: t`Profile`,
      destination: 'profile',
      testID: Handles.tabProfile,
    },
  ]);
}

function ColdAccountButton(props: {
  readonly onOpen: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <AccountMenuTrigger
      label={t`Account menu`}
      testId={Handles.statusCurrentUser}
      onOpen={props.onOpen}
    >
      <Portrait subject="self" purpose="account" />
    </AccountMenuTrigger>
  );
}

function ColdSpacesWorkspace(props: {
  readonly tabs: readonly ColdTab[];
  readonly renderSpaces: (onStartSpace: () => Promise<never>) => JSX.Element;
  readonly onIntent: (intent: ColdSpacesIntent) => void;
}): JSX.Element {
  const routes = useDestinations(props.tabs, () => false);
  const startSpace = (): Promise<never> => {
    props.onIntent({ kind: 'start-space' });
    return new Promise<never>(() => undefined);
  };
  return (
    <PrimaryJourney
      destinations={props.tabs}
      retained={['/more']}
      primary={
        <Destinations
          routes={routes}
          open={() => (
            <OpeningStep>{props.renderSpaces(startSpace)}</OpeningStep>
          )}
          navigation={
            <OpeningStep>
              <AppTabBarView
                tabs={props.tabs}
                pathname="/"
                onSelect={(tab) =>
                  props.onIntent({ kind: 'tab', href: tab.href })
                }
              />
            </OpeningStep>
          }
        />
      }
    >
      {null}
    </PrimaryJourney>
  );
}

const DeferredAppBarView = /* @__PURE__ */ deferredComponent(
  () => import('./app-bar-view'),
  'AppBarView',
  { fallback: () => null }
);

function ColdSpacesBody(props: {
  readonly renderSpaces: (onStartSpace: () => Promise<never>) => JSX.Element;
  readonly onUsable: () => void;
  readonly onIntent: (intent: ColdSpacesIntent) => void;
}): JSX.Element {
  const opening = useOpening();
  const tabs = useColdTabs();
  onSettled(() => {
    opening.afterReveal(() => props.onUsable());
  });
  return (
    <Application
      status={<Section purpose="heading">{null}</Section>}
      account={
        <ColdAccountButton
          onOpen={() => props.onIntent({ kind: 'account-menu' })}
        />
      }
      notifications={null}
      navigation={
        <DeferredAppBarView
          tabs={tabs()}
          pathname="/"
          onSelect={(tab) => props.onIntent({ kind: 'tab', href: tab.href })}
        />
      }
    >
      <OpeningStep>
        <ColdSpacesWorkspace
          tabs={tabs()}
          renderSpaces={props.renderSpaces}
          onIntent={props.onIntent}
        />
      </OpeningStep>
    </Application>
  );
}

export function ColdSpacesShell(props: ColdSpacesShellProps): JSX.Element {
  const kv = new KvImplWeb();
  const motion = createMotionPreference(props.reducedMotion === true);
  const Router = createRouter({
    routes: [{ path: '/*', component: () => null }],
    scrollRestoration: false,
  });
  return (
    <ClockProvider
      clock={props.clock}
      timers={props.timers}
      frame={props.frame}
    >
      <AppPreferences kv={kv} motion={motion} location="application">
        <I18nProvider i18n={i18n}>
          <Router>
            {() => (
              <Journey history="document">
                <InteractionHost scope="application">
                  <OpeningStep>
                    <ColdSpacesBody
                      renderSpaces={props.renderSpaces}
                      onUsable={props.onUsable}
                      onIntent={props.onIntent}
                    />
                  </OpeningStep>
                </InteractionHost>
              </Journey>
            )}
          </Router>
        </I18nProvider>
      </AppPreferences>
    </ClockProvider>
  );
}
