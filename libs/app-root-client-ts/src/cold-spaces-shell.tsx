import { i18n } from '@libs/app-root-shared-ts/i18n-boot';
import { isAppTabActive } from '@libs/app-root-shared-ts/is-app-tab-active';
import { brandMarkSource } from '@libs/product-brand-shared-ts/brand-mark';
import { PRODUCT_NAME } from '@libs/product-identity-shared-ts/product-identity';
import { OpeningHandles as Handles } from '@libs/test-ids-shared-ts/opening-handles';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import { AppPreferences } from '@pkgs/design-system-client-ts/application-host';
import { createMotionPreference } from '@pkgs/device-shared-ts/motion-preference';
import { KvImplWeb } from '@pkgs/kv-web-client-ts/impl-kv-web';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { I18nProvider } from '@pkgs/lingui-solid-client-ts/runtime';
import {
  AccountMenuTrigger,
  Portrait,
} from '@pkgs/ui-semantic-client-ts/semantic-identity';
import {
  OpeningContent,
  OpeningStep,
  type OpeningTopic,
  OpeningWorkspace,
  useOpening,
} from '@pkgs/ui-shell-client-ts/opening';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, onSettled } from 'solid-js';
import type { AppTabSpec } from './app-tabs';

export { deferredModule } from '@pkgs/async-root-shared-ts/deferred';

export type ColdSpacesIntent =
  | { readonly kind: 'start-space' }
  | { readonly kind: 'account-menu' }
  | { readonly kind: 'tab'; readonly href: string }
  | { readonly kind: 'discover' }
  | { readonly kind: 'play'; readonly choiceTestIds: readonly string[] };

export type ColdSpacesShellProps = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly frame: FramePort;
  readonly reducedMotion?: boolean | undefined;
  readonly onUsable: () => void;
  readonly onIntent: (intent: ColdSpacesIntent) => void;
  /** The games to play now, as home shows them above its list. */
  readonly play?: (() => JSX.Element) | undefined;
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

function ColdSpacesBody(props: {
  readonly onUsable: () => void;
  readonly onIntent: (intent: ColdSpacesIntent) => void;
  readonly play?: (() => JSX.Element) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const opening = useOpening();
  const tabs = useColdTabs();
  const [topic, setTopic] = createSignal<'active' | 'discover'>('active');
  const topics = createMemo((): readonly OpeningTopic[] => [
    { value: 'active', label: t`Active`, badge: 0 },
    { value: 'discover', label: t`Discover` },
  ]);
  onSettled(() => {
    opening.afterReveal(() => props.onUsable());
  });
  return (
    <OpeningWorkspace
      product={PRODUCT_NAME}
      mark={brandMarkSource()}
      navLabel={t`Navigation`}
      breadcrumbLabel={t`Breadcrumb`}
      title={<Trans>Spaces</Trans>}
      actionLabel={t`New space`}
      actionTestId={Handles.spaceStart}
      onAction={() => props.onIntent({ kind: 'start-space' })}
      topicsLabel={t`Spaces filter`}
      topics={topics()}
      currentTopic={topic()}
      onSelectTopic={(next) => {
        if (next === 'active' || next === 'discover') setTopic(next);
        if (next === 'discover') props.onIntent({ kind: 'discover' });
      }}
      lead={props.play}
      emptyTitle={<Trans>No spaces yet</Trans>}
      emptyBody={
        <Trans>
          Pick a game to play now. Spaces you start and spaces friends share
          with you show up here.
        </Trans>
      }
      listReadyTestId={Handles.spacesListReady}
      routes={tabs()}
      currentRoute={(tab) => isAppTabActive(tab.href, '/', tab.alsoActiveUnder)}
      onSelectRoute={(tab) => props.onIntent({ kind: 'tab', href: tab.href })}
      account={
        <ColdAccountButton
          onOpen={() => props.onIntent({ kind: 'account-menu' })}
        />
      }
      wrapBody={(renderBody) => (
        <OpeningStep>
          <OpeningContent>{renderBody()}</OpeningContent>
        </OpeningStep>
      )}
      wrapNavigation={(renderNav) => <OpeningStep>{renderNav()}</OpeningStep>}
    />
  );
}

/** Cold-start application shell shown on `/` before the full client runtime finishes loading. */
export function ColdSpacesShell(props: ColdSpacesShellProps): JSX.Element {
  const kv = new KvImplWeb();
  const motion = createMotionPreference(props.reducedMotion === true);
  return (
    <ClockProvider
      clock={props.clock}
      timers={props.timers}
      frame={props.frame}
    >
      <AppPreferences kv={kv} motion={motion} location="application">
        <I18nProvider i18n={i18n}>
          <OpeningStep>
            <ColdSpacesBody
              onUsable={props.onUsable}
              onIntent={props.onIntent}
              play={props.play}
            />
          </OpeningStep>
        </I18nProvider>
      </AppPreferences>
    </ClockProvider>
  );
}
