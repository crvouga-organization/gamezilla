import { OpeningHandles as Handles } from '@libs/test-ids-shared-ts/opening-handles';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { useSpaceCardsComplete } from '@pkgs/collab-ui-client-ts/space-cards';
import type {
  SpaceCardData,
  SpaceCardQuickActions,
} from '@pkgs/collab-ui-client-ts/space-directory';
import { Plural, Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Heading } from '@pkgs/ui-semantic-client-ts/semantic-content';
import {
  Section,
  type Topic,
  Topics,
} from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Empty, Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  Show,
} from 'solid-js';

const SpacesList = deferredComponent(
  () => import('./spaces-list'),
  'SpacesList'
);

export function preloadSpacesList(): Promise<void> {
  return SpacesList.preload().then(() => undefined);
}

function useSpaceListComplete(enabled: Accessor<boolean>): Accessor<boolean> {
  const [complete, setComplete] = createSignal(
    SpacesList.isLoaded?.() ?? false
  );
  createEffect(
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

export type SpacesFilter = 'active' | 'discover' | 'stopped';

export type SpacesLobbyViewProps = {
  /** `ready` only once the hosted count and the list have both answered. */
  readonly status: SpacesLobbyStatus;
  /** Live spaces the viewer hosts; labels their group "Hosting N spaces". */
  readonly hostedCount: number;
  /** Spaces to show, open-on-this-device first. */
  readonly spaces: readonly SpaceCardData[];
  /** Selected filter chip (`Active`, `Discover`, `Stopped`). */
  readonly filter?: SpacesFilter | undefined;
  readonly onFilterChange?: ((filter: SpacesFilter) => void) | undefined;
  readonly stoppedCount?: number | undefined;
  readonly showDiscover?: boolean | undefined;
  readonly showStopped?: boolean | undefined;
  /** The viewer's stopped spaces, shown on the `Stopped` tab. */
  readonly stopped?: JSX.Element | undefined;
  /** Recommended spaces, shown on the `Discover` tab. */
  readonly recommended?: JSX.Element | undefined;
  /** The games to play now, at the head of the `Active` tab in every state. */
  readonly play?: JSX.Element | undefined;
  /** Sign-in or profile-completion prompt, shown at the foot of the `Active` tab. */
  readonly accountAction?: JSX.Element | undefined;
  readonly onOpenSpace: (spaceId: string) => void;
  /** Quick actions shown on each space card (Stop, Leave, Rename, Copy link). */
  readonly cardActions?: SpaceCardQuickActions | undefined;
};

function SpacesEmptyState(): JSX.Element {
  return (
    <Empty
      scope="page"
      subject="games"
      title={<Trans>No spaces yet</Trans>}
      body={
        <Trans>
          Pick a game to play now. Spaces you start and spaces friends share
          with you show up here.
        </Trans>
      }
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
        <SpacesEmptyState />
      </Show>
    </>
  );
}

function ActiveSpacesPanel(props: {
  readonly hostedCount: number;
  readonly spaces: readonly SpaceCardData[];
  readonly hosted: readonly SpaceCardData[];
  readonly shared: readonly SpaceCardData[];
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
  props: SpacesLobbyViewProps,
  currentFilter: () => SpacesFilter
): Accessor<readonly Topic<SpacesFilter>[]> {
  const { t } = useLingui();
  const hasDiscover = (): boolean =>
    props.showDiscover === true || props.recommended !== undefined;
  const activeCount = createMemo(() => props.spaces.length);
  const hasStopped = (): boolean => {
    if (props.showStopped === true || currentFilter() === 'stopped') {
      return true;
    }
    if (props.stoppedCount !== undefined) return props.stoppedCount > 0;
    return props.stopped !== undefined;
  };
  return createMemo((): readonly Topic<SpacesFilter>[] => {
    const items: Topic<SpacesFilter>[] = [
      {
        value: 'active',
        label: t`Active`,
        badge: activeCount(),
      },
    ];
    if (hasDiscover()) {
      items.push({
        value: 'discover',
        label: t`Discover`,
        testId: Handles.spacesDiscoverTab,
      });
    }
    if (hasStopped()) {
      items.push({ value: 'stopped', label: t`Stopped` });
    }
    return items;
  });
}

function PlayAndActiveSpaces(props: {
  readonly lobby: SpacesLobbyViewProps;
}): JSX.Element {
  const hosted = createMemo(() =>
    props.lobby.spaces.filter((space) => space.hostedByViewer)
  );
  const shared = createMemo(() =>
    props.lobby.spaces.filter((space) => !space.hostedByViewer)
  );
  return (
    <>
      {props.lobby.play}
      <ActiveSpacesPanel
        hostedCount={props.lobby.hostedCount}
        spaces={props.lobby.spaces}
        hosted={hosted()}
        shared={shared()}
        onOpenSpace={props.lobby.onOpenSpace}
        cardActions={props.lobby.cardActions}
        accountAction={props.lobby.accountAction}
      />
    </>
  );
}

/**
 * The lobby body: native filter tabs (`Active`, `Discover`, `Stopped`) over
 * hosted, shared, recommended and stopped spaces so secondary sections never
 * stack as accordions or load eagerly on launch.
 */
export function SpacesLobbyView(props: SpacesLobbyViewProps): JSX.Element {
  const { t } = useLingui();
  const [localFilter, setLocalFilter] = createSignal<SpacesFilter>('active');
  const currentFilter = (): SpacesFilter => props.filter ?? localFilter();
  const chooseFilter = (next: SpacesFilter): void => {
    setLocalFilter(next);
    props.onFilterChange?.(next);
  };
  const listed = () => props.spaces.length > 0;
  const listComplete = useSpaceListComplete(listed);
  const menusComplete = useSpaceCardsComplete(listed);
  const topics = useSpacesFilterTopics(props, currentFilter);
  const renderPanel = (tab: SpacesFilter): JSX.Element => {
    if (tab === 'discover') return props.recommended;
    if (tab === 'stopped') return props.stopped;
    return <PlayAndActiveSpaces lobby={props} />;
  };
  return (
    <Show
      when={
        props.status === 'ready' &&
        (props.spaces.length === 0 || (listComplete() && menusComplete()))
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
