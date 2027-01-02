import { deferredComponent } from '@platform/async-client/deferred-component';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import {
  Records,
  Section,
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

const SpacesEmptyLauncher = deferredComponent(
  () => import('./spaces-empty-launcher'),
  'SpacesEmptyLauncher',
  { fallback: () => null }
);

export function preloadSpacesList(): Promise<void> {
  return Promise.all([
    SpacesList.preload(),
    SpacesEmptyLauncher.preload(),
  ]).then(() => undefined);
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
  /** Spaces associated with the viewer, open-on-this-device first. */
  readonly spaces: readonly SpaceCardData[];
  /** Legacy prop retained for callers; Spaces never renders filter tabs. */
  readonly filter?: SpacesFilter | undefined;
  readonly onFilterChange?: ((filter: SpacesFilter) => void) | undefined;
  readonly renderGames?: (() => JSX.Element) | undefined;
  readonly showDiscover?: boolean | undefined;
  readonly recommended?: JSX.Element | undefined;
  readonly accountAction?: JSX.Element | undefined;
  readonly onOpenSpace: (spaceId: string) => void;
  readonly onStartWithMode?: ((modeId: string) => void) | undefined;
  readonly openingMode?: string | undefined;
  readonly onPlayNow?: (() => void) | undefined;
  /** Quick actions shown on each space card (Close, Rename, Copy link). */
  readonly cardActions?: SpaceCardQuickActions | undefined;
};

function SpacesEmptyState(): JSX.Element {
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
  readonly onStartWithMode?: ((modeId: string) => void) | undefined;
  readonly openingMode?: string | undefined;
}): JSX.Element {
  return (
    <>
      <HostedSpaces
        count={props.hostedCount}
        spaces={[]}
        onOpenSpace={props.onOpenSpace}
      />
      <Show when={props.hostedCount === 0}>
        <Show when={props.onStartWithMode} fallback={<SpacesEmptyState />}>
          {(startWithMode) => (
            <SpacesEmptyLauncher
              onStartWithMode={startWithMode()}
              openingMode={props.openingMode}
              fallback={<SpacesEmptyState />}
            />
          )}
        </Show>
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
  readonly onStartWithMode?: ((modeId: string) => void) | undefined;
  readonly openingMode?: string | undefined;
  readonly cardActions?: SpaceCardQuickActions | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.spaces.length > 0}
      fallback={
        <EmptyLobbyBody
          hostedCount={props.hostedCount}
          onOpenSpace={props.onOpenSpace}
          onStartWithMode={props.onStartWithMode}
          openingMode={props.openingMode}
        />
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
      </Section>
    </Show>
  );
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
      onOpenSpace={props.lobby.onOpenSpace}
      onStartWithMode={props.lobby.onStartWithMode}
      openingMode={props.lobby.openingMode}
      cardActions={props.lobby.cardActions}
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
 * Dead-simple Spaces lobby showing only spaces associated with the user
 * (hosted and shared), with no filter tabs or sign-in prompts.
 */
export function SpacesLobbyView(props: SpacesLobbyViewProps): JSX.Element {
  const listComplete = useSpaceListComplete(() => true);
  const menusComplete = useSpaceCardsComplete(() => true);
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
        <Records purpose="spaces">
          <ActiveSpaces lobby={props} />
        </Records>
      </Section>
    </Show>
  );
}
