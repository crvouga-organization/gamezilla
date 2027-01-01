import { deferredComponent } from '@platform/async-client/deferred-component';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import {
  Section,
  type Topic,
  Topics,
} from '@platform/ui-semantic-client/semantic-section';
import { Empty, Loading } from '@platform/ui-semantic-client/semantic-state';
import { useSpaceCardsComplete } from '@product/collab-ui-client/space-cards';
import type {
  SpaceCardData,
  SpaceCardQuickActions,
} from '@product/collab-ui-client/space-directory';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, Show } from 'solid-js';

const SpacesList = deferredComponent(
  () => import('./spaces-list'),
  'SpacesList'
);

export function preloadSpacesList(): Promise<void> {
  return SpacesList.preload().then(() => undefined);
}

export function spacesListLoaded(): boolean {
  return SpacesList.isLoaded?.() === true;
}

function useSpaceListComplete(enabled: Accessor<boolean>): Accessor<boolean> {
  const [complete, setComplete] = createSignal(
    SpacesList.isLoaded?.() ?? false
  );
  createSteadyEffect(
    () => enabled() && !complete(),
    (needed) => {
      if (!needed) return;
      const settled = (): void => {
        setComplete(true);
      };
      void preloadSpacesList().then(settled, settled);
    }
  );
  return complete;
}

export type SpacesLobbyStatus = 'loading' | 'ready';

export type SpacesFilter = 'active' | 'games' | 'discover';

export type SpacesLobbyViewProps = {
  /** `ready` only once the hosted count and the list have both answered. */
  readonly status: SpacesLobbyStatus;
  /** Live spaces the viewer hosts; labels their group "Hosting N spaces". */
  readonly hostedCount: number;
  /** Spaces to show, open-on-this-device first. */
  readonly spaces: readonly SpaceCardData[];
  /** Selected lobby tab. */
  readonly filter?: SpacesFilter | undefined;
  readonly onFilterChange?: ((filter: SpacesFilter) => void) | undefined;
  /** Mount the catalogue only while the Games tab is selected. */
  readonly renderGames?: (() => JSX.Element) | undefined;
  readonly showDiscover?: boolean | undefined;
  /** Recommended spaces, shown on the `Discover` tab. */
  readonly recommended?: JSX.Element | undefined;
  /** Sign-in or profile-completion prompt, shown at the foot of the `Active` tab. */
  readonly accountAction?: JSX.Element | undefined;
  readonly onOpenSpace: (spaceId: string) => void;
  /** Starts a game at once; offered only while there is no space to list. */
  readonly onPlayNow: () => void;
  /** Quick actions shown on each space card (Stop, Leave, Rename, Copy link). */
  readonly cardActions?: SpaceCardQuickActions | undefined;
};

function SpacesEmptyState(props: {
  readonly onPlayNow: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Empty
      scope="page"
      announce
      subject="games"
      title={<Trans>No spaces yet</Trans>}
      body={
        <Trans>
          Choose New space to pick a game. Play solo or invite friends with a
          link.
        </Trans>
      }
      besideMainAction
      action={{
        label: t`Play now`,
        onClick: () => props.onPlayNow(),
        dataSet: { testid: Handles.playNow },
      }}
    />
  );
}

function SpacesHostingCount(props: { readonly count: number }): JSX.Element {
  return (
    <Plural
      value={props.count}
      one="Hosting # space"
      other="Hosting # spaces"
    />
  );
}

function SpacesGroupHeading(props: {
  readonly title: JSX.Element;
  readonly testId?: string | undefined;
}): JSX.Element {
  return (
    <Heading purpose="section" testId={props.testId}>
      {props.title}
    </Heading>
  );
}

function SpacesGroup(props: {
  readonly title: JSX.Element;
  readonly titleTestId?: string | undefined;
  readonly spaces: readonly SpaceCardData[];
  readonly onOpenSpace: (spaceId: string) => void;
  readonly cardActions?: SpaceCardQuickActions | undefined;
}): JSX.Element {
  return (
    <Section purpose="collection">
      <SpacesGroupHeading title={props.title} testId={props.titleTestId} />
      <SpacesList
        spaces={props.spaces}
        onOpenSpace={props.onOpenSpace}
        cardActions={props.cardActions}
      />
    </Section>
  );
}

function HostedSpaces(props: {
  readonly count: number;
  readonly spaces: readonly SpaceCardData[];
  readonly onOpenSpace: (spaceId: string) => void;
  readonly cardActions?: SpaceCardQuickActions | undefined;
}): JSX.Element {
  const title = (): JSX.Element =>
    props.count > 0 ? (
      <SpacesHostingCount count={props.count} />
    ) : (
      <Trans>Your spaces</Trans>
    );
  return (
    <Show
      when={props.spaces.length > 0}
      fallback={
        <Show when={props.count > 0}>
          <SpacesGroupHeading
            title={<SpacesHostingCount count={props.count} />}
            testId={Handles.spacesHostingCount}
          />
        </Show>
      }
    >
      <SpacesGroup
        title={title()}
        titleTestId={props.count > 0 ? Handles.spacesHostingCount : undefined}
        spaces={props.spaces}
        onOpenSpace={props.onOpenSpace}
        cardActions={props.cardActions}
      />
    </Show>
  );
}

function EmptyLobbyBody(props: {
  readonly hostedCount: number;
  readonly onPlayNow: () => void;
  readonly onOpenSpace: (spaceId: string) => void;
}): JSX.Element {
  return (
    <>
      <HostedSpaces
        count={props.hostedCount}
        spaces={[]}
        onOpenSpace={props.onOpenSpace}
      />
      <Show when={props.hostedCount === 0}>
        <SpacesEmptyState onPlayNow={props.onPlayNow} />
      </Show>
    </>
  );
}

function ActiveSpacesPanel(props: {
  readonly hostedCount: number;
  readonly spaces: readonly SpaceCardData[];
  readonly hosted: readonly SpaceCardData[];
  readonly shared: readonly SpaceCardData[];
  readonly onPlayNow: () => void;
  readonly onOpenSpace: (spaceId: string) => void;
  readonly cardActions?: SpaceCardQuickActions | undefined;
  readonly accountAction?: JSX.Element | undefined;
}): JSX.Element {
  const accountSlot = createMemo(
    () =>
      `${props.hostedCount > 0 ? 1 : 0}:${props.hosted.length}:${props.shared.length}`
  );
  const account = (): JSX.Element => (
    <Show when={accountSlot()} keyed>
      {(_slot) => <>{props.accountAction}</>}
    </Show>
  );
  return (
    <Show
      when={props.spaces.length > 0}
      fallback={
        <>
          <EmptyLobbyBody
            hostedCount={props.hostedCount}
            onPlayNow={props.onPlayNow}
            onOpenSpace={props.onOpenSpace}
          />
          {account()}
        </>
      }
    >
      <Section purpose="directory">
        <HostedSpaces
          count={props.hostedCount}
          spaces={props.hosted}
          onOpenSpace={props.onOpenSpace}
          cardActions={props.cardActions}
        />
        <Show when={props.shared.length > 0}>
          <SpacesGroup
            title={<Trans>Shared with you</Trans>}
            spaces={props.shared}
            onOpenSpace={props.onOpenSpace}
            cardActions={props.cardActions}
          />
        </Show>
        {account()}
      </Section>
    </Show>
  );
}

function useSpacesFilterTopics(
  props: SpacesLobbyViewProps
): Accessor<readonly Topic<SpacesFilter>[]> {
  const { t } = useLingui();
  const hasDiscover = (): boolean =>
    props.showDiscover === true || props.recommended !== undefined;
  const activeCount = createMemo(() => props.spaces.length);
  return createMemo((): readonly Topic<SpacesFilter>[] => {
    const items: Topic<SpacesFilter>[] = [
      {
        value: 'active',
        label: t`Active`,
        testId: Handles.spacesActiveTab,
        badge: activeCount(),
      },
    ];
    if (props.renderGames !== undefined) {
      items.push({
        value: 'games',
        label: t`Games`,
        testId: Handles.spacesGamesTab,
      });
    }
    if (hasDiscover()) {
      items.push({
        value: 'discover',
        label: t`Discover`,
        testId: Handles.spacesDiscoverTab,
      });
    }
    return items;
  });
}

function ActiveSpaces(props: {
  readonly lobby: SpacesLobbyViewProps;
}): JSX.Element {
  const hosted = createMemo(() =>
    props.lobby.spaces.filter((space) => space.hostedByViewer)
  );
  const shared = createMemo(() =>
    props.lobby.spaces.filter((space) => !space.hostedByViewer)
  );
  return (
    <ActiveSpacesPanel
      hostedCount={props.lobby.hostedCount}
      spaces={props.lobby.spaces}
      hosted={hosted()}
      shared={shared()}
      onPlayNow={props.lobby.onPlayNow}
      onOpenSpace={props.lobby.onOpenSpace}
      cardActions={props.lobby.cardActions}
      accountAction={props.lobby.accountAction}
    />
  );
}

export function useSpacesFilter(
  props: Pick<SpacesLobbyViewProps, 'filter' | 'onFilterChange'>
) {
  const [localFilter, setLocalFilter] = createSignal<SpacesFilter>('active');
  const currentFilter = (): SpacesFilter => props.filter ?? localFilter();
  const chooseFilter = (next: SpacesFilter): void => {
    if (props.filter === undefined) setLocalFilter(next);
    props.onFilterChange?.(next);
  };
  return { currentFilter, chooseFilter };
}

/**
 * Each lobby tab owns its scroll area. Only the selected tab mounts its
 * content, so browsing games and discovering spaces stay off the startup path.
 */
export function SpacesLobbyView(props: SpacesLobbyViewProps): JSX.Element {
  const { t } = useLingui();
  const { currentFilter, chooseFilter } = useSpacesFilter(props);
  const listComplete = useSpaceListComplete(() => true);
  const menusComplete = useSpaceCardsComplete(() => true);
  const topics = useSpacesFilterTopics(props);
  const renderPanel = (tab: SpacesFilter): JSX.Element => {
    if (tab === 'games') return props.renderGames?.();
    if (tab === 'discover') return props.recommended;
    return <ActiveSpaces lobby={props} />;
  };
  // Starting a game refreshes the space list. Keep the selected catalogue
  // mounted through that refresh so its filter lasts until we leave Games.
  const browsing = () =>
    currentFilter() === 'games' && props.renderGames !== undefined;
  return (
    <Show
      when={
        browsing() ||
        (props.status === 'ready' &&
          (props.spaces.length === 0 || (listComplete() && menusComplete())))
      }
      fallback={
        <Section purpose="process">
          <Loading scope="page" caption={<Trans>Loading your spaces…</Trans>} />
        </Section>
      }
    >
      <Section purpose="process" testId={Handles.spacesListReady}>
        <Topics<SpacesFilter>
          purpose="directory"
          label={t`Spaces filter`}
          topics={topics()}
          current={currentFilter()}
          choose={chooseFilter}
        >
          {(tab) => renderPanel(tab)}
        </Topics>
      </Section>
    </Show>
  );
}
