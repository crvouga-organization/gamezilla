import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { queryRegion } from '@platform/sync-engine-snapshots-client/query-region';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Details,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Emblem } from '@platform/ui-semantic-client/semantic-identity';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import {
  Alert,
  Empty,
  Failure,
} from '@platform/ui-semantic-client/semantic-state';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { useModeration } from '@product/moderation-client/moderation-context';
import {
  spaceTitleText,
  usernameText,
} from '@product/moderation-shared/display';
import {
  type RecommendedSpace,
  recommendedSpaces,
} from '@product/spaces-shared/recommended-spaces-query';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { ReportContent } from './report-content';
import { useSpaceActionTargets } from './use-space-display-title';

function useRecommendationReason() {
  const { t } = useLingui();
  return ({ friendsInsideCount, participantCount }: RecommendedSpace) => {
    const joined = String(participantCount);
    if (friendsInsideCount > 0) {
      return friendsInsideCount === 1
        ? t`${joined} joined, including 1 friend`
        : t`${joined} joined, including ${String(friendsInsideCount)} friends`;
    }
    return t`${joined} joined`;
  };
}

type RecommendationSummary = {
  readonly spaceId: string;
  readonly hostId: string;
  readonly title: string;
  readonly caption: string;
};

function useRecommendationSummary() {
  const { t } = useLingui();
  const reason = useRecommendationReason();
  const moderation = useModeration();
  const caption = (space: RecommendedSpace, host: string): string => {
    const joined = reason(space);
    if (space.reason === 'hosted_by_friend')
      return host === ''
        ? t`${joined} · Hosted by a friend`
        : t`${joined} · Hosted by your friend ${host}`;
    return host === '' ? joined : t`${joined} · ${host} hosts`;
  };
  return (space: RecommendedSpace): RecommendationSummary => {
    const { spaceId, hostId } = space;
    const custom = spaceTitleText(moderation(), space.title, spaceId);
    const host = usernameText(moderation(), space.hostUsername, hostId);
    return {
      spaceId,
      hostId,
      title: custom ?? (host ? t`${host}’s space` : t`Space`),
      caption: caption(space, custom === null ? '' : host),
    };
  };
}

type SpaceEntryProps = {
  readonly space: RecommendationSummary;
  readonly onHost?: ((id: string) => void) | undefined;
};

export function RecommendedSpaceEntry(props: SpaceEntryProps): JSX.Element {
  const identity = () => (
    <Emblem
      subject="space"
      spaceId={props.space.spaceId}
      title={props.space.title}
    />
  );
  const caption = () => (
    <Phrase purpose="metadata">{props.space.caption}</Phrase>
  );
  return (
    <Show
      when={props.onHost && props.space.hostId}
      fallback={
        <Entry
          behavior="read"
          identity={identity()}
          title={props.space.title}
          description={caption()}
        />
      }
    >
      <Entry
        behavior="visit"
        href={`/profile/user/${props.space.hostId}`}
        navigate={() => props.onHost?.(props.space.hostId)}
        identity={identity()}
        title={props.space.title}
        description={
          <>
            {caption()}
            <Supplement purpose="description">
              {' '}
              <Trans>View host profile</Trans>
            </Supplement>
          </>
        }
      />
    </Show>
  );
}

function RecommendedSpaceRow(
  props: SpaceEntryProps & {
    readonly target: string;
    readonly onJoin: () => void;
  }
): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="queryResult">
      <RecommendedSpaceEntry space={props.space} onHost={props.onHost} />
      <Section purpose="queryActions">
        <Action
          scope="task"
          purpose="alternative"
          label={t`Join`}
          name={t`Join ${props.target}`}
          run={props.onJoin}
          dataSet={{ testid: `recommended-space-join-${props.space.spaceId}` }}
        />
        <Show when={props.onHost && props.space.hostId}>
          <ReportContent
            ownerId={props.space.hostId}
            target={{ kind: 'space', contentId: props.space.spaceId }}
            spaceName={props.target}
          />
        </Show>
      </Section>
    </Section>
  );
}

type DiscoveryProblem =
  | { readonly kind: 'denied' }
  | {
      readonly kind: 'offline' | 'failed';
      readonly retry: () => Promise<unknown>;
    };

type Recommendations = {
  readonly spaces: readonly RecommendedSpace[];
  readonly onHost?: ((id: string) => void) | undefined;
  readonly loading?: boolean | undefined;
  readonly problem?: DiscoveryProblem | undefined;
  readonly onJoinSpace: (spaceId: string) => void;
};

function RecommendationRows(
  props: Recommendations & { readonly onShowAll: () => void }
): JSX.Element {
  const { t } = useLingui();
  const summary = useRecommendationSummary();
  const rows = createMemo(() => props.spaces.map(summary));
  const targets = useSpaceActionTargets(rows);
  return (
    <Show
      when={props.spaces.length > 0}
      fallback={
        <Empty
          scope="section"
          announce
          subject="search"
          title={<Trans>No spaces with friends</Trans>}
          body={<Trans>Your friends aren’t in a recommended space now.</Trans>}
          action={{
            label: <Trans>Show all spaces</Trans>,
            onClick: props.onShowAll,
          }}
        />
      }
    >
      <Collection
        scope="topic"
        title={<Trans>Recommended spaces</Trans>}
        help={
          <Details
            purpose="help"
            title={t`Recommended spaces`}
            toggleTestId="recommended-spaces-help"
          >
            <Narrative purpose="body">
              <Trans>
                Counts include only visible members. Select a space to see its
                host or join to play.
              </Trans>
            </Narrative>
          </Details>
        }
      >
        <For each={rows()} keyed={(space) => space.spaceId}>
          {(space) => (
            <RecommendedSpaceRow
              space={space()}
              target={targets().get(space().spaceId) ?? space().title}
              onHost={props.onHost}
              onJoin={() => props.onJoinSpace(space().spaceId)}
            />
          )}
        </For>
      </Collection>
    </Show>
  );
}

type RecommendationFilter = 'all' | 'friends';

function SpaceSuggestions(props: Recommendations): JSX.Element {
  const { t } = useLingui();
  const [filter, setFilter] = createSignal<RecommendationFilter>('all');
  const friends = createMemo(() =>
    props.spaces.filter(
      (space) =>
        space.friendsInsideCount > 0 || space.reason === 'hosted_by_friend'
    )
  );
  const mixed = () =>
    friends().length > 0 && friends().length < props.spaces.length;
  const matches = () => (filter() === 'friends' ? friends() : props.spaces);
  return (
    <>
      <Show when={mixed() || filter() === 'friends'}>
        <Choice<RecommendationFilter>
          purpose="classification"
          accessibleName={t`Filter recommended spaces`}
          options={[
            {
              key: 'all',
              label: t`All (${String(props.spaces.length)})`,
              testid: 'recommended-spaces-all',
            },
            {
              key: 'friends',
              label: t`With friends (${String(friends().length)})`,
              testid: 'recommended-spaces-friends',
            },
          ]}
          value={filter()}
          change={setFilter}
        />
      </Show>
      <RecommendationRows
        spaces={matches()}
        onHost={props.onHost}
        onJoinSpace={props.onJoinSpace}
        onShowAll={() => setFilter('all')}
      />
    </>
  );
}

function NoRecommendations(
  props: Pick<Recommendations, 'problem' | 'loading'>
): JSX.Element {
  const failure = () => {
    const problem = props.problem;
    if (!problem || problem.kind === 'denied') return undefined;
    return {
      title: <Trans>Couldn’t load recommended spaces</Trans>,
      offline: problem.kind === 'offline',
      retry: problem.retry,
    };
  };
  return (
    <Empty
      scope="page"
      announce
      read={{ pending: props.loading === true, failure: failure() }}
      subject="search"
      title={<Trans>Nothing to discover yet</Trans>}
      body={
        <Trans>A space shows up here when its host lets anyone find it.</Trans>
      }
    />
  );
}

function SavedRecommendations(props: {
  readonly problem: DiscoveryProblem;
}): JSX.Element {
  return (
    <Show
      when={props.problem.kind === 'failed' ? props.problem.retry : undefined}
      fallback={
        <Alert cause="offline">
          <Trans>Showing saved spaces. Connect to join.</Trans>
        </Alert>
      }
    >
      {(retry) => <Failure read="outdated" scope="section" retry={retry()} />}
    </Show>
  );
}

export function RecommendedSpacesView(props: Recommendations): JSX.Element {
  return (
    <Section purpose="directoryPanel" testId="recommended-spaces-section">
      <Show
        when={props.problem?.kind !== 'denied'}
        fallback={
          <Empty
            scope="page"
            announce
            subject="search"
            title={<Trans>Recommendations unavailable</Trans>}
            body={
              <Trans>Open Active to see your spaces and invitations.</Trans>
            }
          />
        }
      >
        <Show
          when={props.spaces.length > 0}
          fallback={
            <NoRecommendations
              loading={props.loading}
              problem={props.problem}
            />
          }
        >
          <Show when={props.problem}>
            {(problem) => <SavedRecommendations problem={problem()} />}
          </Show>
          <SpaceSuggestions
            spaces={props.spaces}
            onHost={props.onHost}
            onJoinSpace={props.onJoinSpace}
          />
        </Show>
      </Show>
    </Section>
  );
}

export function RecommendedSpacesSection(props: {
  readonly onJoinSpace: (spaceId: string) => void;
}): JSX.Element {
  const router = useRouter();
  const engine = useSyncEngine();
  const query = createQuery(recommendedSpaces, () => ({ limit: 6 }));
  const region = createMemo(() => queryRegion(query(), (val) => val));
  const retry = () => engine.refreshQueries();
  const problem = (): DiscoveryProblem | undefined => {
    const current = region();
    if (current.kind === 'denied') return current;
    if (current.kind === 'ready' && current.notice)
      return { kind: current.notice.kind, retry };
    if (current.kind === 'not_downloaded' && current.sync !== 'downloading')
      return { kind: current.sync, retry };
    return undefined;
  };
  const items = (): readonly RecommendedSpace[] => {
    const r = region();
    return r.kind === 'ready' ? r.values.spaces : [];
  };
  const isLoading = (): boolean => {
    const current = region();
    return (
      current.kind === 'reading' ||
      (current.kind === 'not_downloaded' && current.sync === 'downloading')
    );
  };
  return (
    <RecommendedSpacesView
      spaces={items()}
      problem={problem()}
      onHost={(id) => router.push(`/profile/user/${id}`)}
      loading={isLoading()}
      onJoinSpace={props.onJoinSpace}
    />
  );
}
