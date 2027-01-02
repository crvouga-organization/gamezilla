import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { deviceStorageArea } from '@platform/browser-client/web-storage-area';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { AppPreferences } from '@platform/design-system-client/application-host';
import { wallWebMotionPreference } from '@platform/device-client/wall-web-motion-preference';
import { createMotionPreference } from '@platform/device-shared/motion-preference';
import { KvImplWeb } from '@platform/kv-web-client/impl-kv-web';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import {
  AccountMenuTrigger,
  Portrait,
} from '@platform/ui-semantic-client/semantic-identity';
import { commitNavigation } from '@platform/ui-semantic-client/semantic-navigation';
import { i18n } from '@product/app-root-shared/i18n-boot';
import { isAppTabActive } from '@product/app-root-shared/is-app-tab-active';
import { brandMarkSource } from '@product/product-brand-shared/brand-mark';
import { PRODUCT_NAME } from '@product/product-identity-shared/product-identity';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import {
  OpeningContent,
  OpeningStep,
  type OpeningTopic,
  OpeningWorkspace,
  useOpening,
} from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, onSettled } from 'solid-js';
import type { AppTabSpec } from './app-tabs';

export {
  deferredModule,
  isDeferredDownloadError,
} from '@platform/async-shared/deferred';
export { setDeferredRetryPause } from '@platform/async-shared/retry-pause';

type ColdTopic = 'active' | 'games' | 'discover';

export type ColdSpacesIntent =
  | { readonly kind: 'start-space' }
  | { readonly kind: 'play'; readonly href: string }
  | { readonly kind: 'account-menu' }
  | { readonly kind: 'tab'; readonly href: string; readonly target: string }
  | { readonly kind: ColdTopic };

export const coldSpacesTab: ColdSpacesIntent = {
  kind: 'tab',
  href: '/',
  target: Handles.tabSpaces,
};

export const coldPlayNow: ColdSpacesIntent = { kind: 'play', href: '/play' };

export function coldActionTarget(intent: ColdSpacesIntent): string {
  switch (intent.kind) {
    case 'start-space':
      return Handles.spaceStart;
    case 'play':
      return Handles.playNow;
    case 'account-menu':
      return Handles.statusCurrentUser;
    case 'games':
      return Handles.spacesGamesTab;
    case 'discover':
      return Handles.spacesDiscoverTab;
    case 'active':
      return Handles.spacesActiveTab;
    case 'tab':
      return intent.target;
  }
}

export function coldFocusTarget(page: Document): string | undefined {
  const id = page.activeElement?.getAttribute('data-testid');
  return Object.values(Handles).find((handle) => handle === id);
}

export function prepareColdAction(
  intent: ColdSpacesIntent | null,
  current: HTMLElement | null
): (replacement: HTMLElement) => void {
  if (
    intent?.kind === 'start-space' ||
    intent?.kind === 'play' ||
    intent?.kind === 'account-menu' ||
    intent?.kind === 'tab'
  ) {
    return (replacement) => replacement.click();
  }
  const focused = current && coldFocusTarget(current.ownerDocument);
  return (replacement) => {
    const restoreTo = focused
      ? replacement.ownerDocument.querySelector<HTMLElement>(
          `[data-testid="${focused}"]`
        )
      : null;
    commitNavigation(
      'within-page',
      () => {
        if (intent?.kind === 'games' || intent?.kind === 'discover') {
          replacement.click();
        }
      },
      { replacement, restoreTo }
    );
  };
}

export type ColdSpacesShellProps = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly frame: FramePort;
  readonly reducedMotion?: boolean | undefined;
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

function useColdTopics(props: Pick<ColdSpacesShellProps, 'onIntent'>) {
  const { t } = useLingui();
  const [topic, setTopic] = createSignal<ColdTopic>('active');
  const topics = createMemo((): readonly OpeningTopic[] => [
    {
      value: 'active',
      label: t`Active`,
      badge: 0,
      testId: Handles.spacesActiveTab,
    },
    {
      value: 'games',
      label: t`Games`,
      testId: Handles.spacesGamesTab,
    },
    {
      value: 'discover',
      label: t`Discover`,
      testId: Handles.spacesDiscoverTab,
    },
  ]);
  const select = (next: string) => {
    if (next === topic()) return;
    if (next !== 'active' && next !== 'games' && next !== 'discover') return;
    setTopic(next);
    props.onIntent({ kind: next });
  };
  const title = () => {
    if (topic() === 'games') return t`Games`;
    return topic() === 'discover' ? t`Recommended spaces` : t`No spaces yet`;
  };
  const body = () =>
    topic() === 'active' ? (
      <Trans>
        Choose New space to pick a game. Play solo or invite friends with a
        link.
      </Trans>
    ) : (
      <Phrase purpose="explanation" update="event">
        {topic() === 'games'
          ? t`Loading games…`
          : t`Looking for spaces you can join…`}
      </Phrase>
    );
  const play = () =>
    topic() === 'active'
      ? {
          label: t`Play now`,
          testId: Handles.playNow,
          onPress: () => props.onIntent(coldPlayNow),
        }
      : undefined;
  return { topics, topic, select, title, body, play };
}

function ColdSpacesBody(
  props: Pick<ColdSpacesShellProps, 'onUsable' | 'onIntent'>
): JSX.Element {
  const { t } = useLingui();
  const opening = useOpening();
  const tabs = useColdTabs();
  const { topics, topic, select, title, body, play } = useColdTopics(props);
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
      showAction={topic() === 'active'}
      actionTestId={Handles.spaceStart}
      onAction={() => props.onIntent({ kind: 'start-space' })}
      topicsLabel={t`Spaces filter`}
      topics={topics()}
      currentTopic={topic()}
      activeTopic={topic()}
      onSelectTopic={select}
      emptyTitle={title()}
      emptyBody={body()}
      emptyAction={play()}
      listReadyTestId={Handles.spacesListReady}
      routes={tabs()}
      currentRoute={(tab) => isAppTabActive(tab.href, '/', tab.alsoActiveUnder)}
      onSelectRoute={({ href, testID }) => {
        if (href !== '/') props.onIntent({ kind: 'tab', href, target: testID });
      }}
      account={
        <OpeningStep>
          <ColdAccountButton
            onOpen={() => props.onIntent({ kind: 'account-menu' })}
          />
        </OpeningStep>
      }
      drawPart={(part, render) => (
        <OpeningStep>
          {part === 'body' ? (
            <OpeningContent>{render()}</OpeningContent>
          ) : (
            render()
          )}
        </OpeningStep>
      )}
    />
  );
}

/** Cold-start application shell shown on `/` before the full client runtime finishes loading. */
export function ColdSpacesShell(props: ColdSpacesShellProps): JSX.Element {
  const kv = new KvImplWeb('', deviceStorageArea, webPageLifecycle());
  const motion =
    props.reducedMotion === undefined
      ? wallWebMotionPreference()
      : createMotionPreference(props.reducedMotion);
  return (
    <ClockProvider
      clock={props.clock}
      timers={props.timers}
      frame={props.frame}
    >
      <AppPreferences kv={kv} motion={motion} location="embedded">
        <I18nProvider i18n={i18n}>
          <OpeningStep>
            <ColdSpacesBody
              onUsable={props.onUsable}
              onIntent={props.onIntent}
            />
          </OpeningStep>
        </I18nProvider>
      </AppPreferences>
    </ClockProvider>
  );
}
