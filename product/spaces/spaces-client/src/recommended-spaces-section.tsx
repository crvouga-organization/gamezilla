import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { queryRegion } from '@platform/sync-engine-client/query-region';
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
import { Empty } from '@platform/ui-semantic-client/semantic-state';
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

function useRecommendationReason(space: () => RecommendedSpace): () => string {
  const { t } = useLingui();
  return () => {
    const { friendsInsideCount, participantCount } = space();
    const joined = String(participantCount);
    if (friendsInsideCount > 0) {
      return friendsInsideCount === 1
        ? t`${joined} joined, including 1 friend`
        : t`${joined} joined, including ${String(friendsInsideCount)} friends`;
    }
    return t`${joined} joined`;
  };
}

function useSpaceCaption(props: { readonly space: RecommendedSpace }) {
  const { t } = useLingui();
  const reason = useRecommendationReason(() => props.space);
  const moderation = useModeration();
  const title = (): string =>
    spaceTitleText(moderation(), props.space.title, props.space.spaceId) ??
    t`Space`;
  const caption = (): string => {
    const host = usernameText(
      moderation(),
      props.space.hostUsername,
      props.space.hostId
    );
    if (props.space.reason === 'hosted_by_friend')
      return host === ''
        ? t`${reason()} · Hosted by a friend`
        : t`${reason()} · Hosted by your friend ${host}`;
    return host === '' ? reason() : t`${reason()} · ${host} hosts`;
  };
  return { title, caption };
}

function RecommendedSpaceRow(props: {
  readonly space: RecommendedSpace;
  readonly onJoin: () => void;
  readonly onHost?: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const { title, caption } = useSpaceCaption(props);
  const identity = () => (
    <Emblem subject="space" spaceId={props.space.spaceId} title={title()} />
  );
  const actions = () => (
    <>
      <Show when={props.onHost}>
        <ReportContent
          ownerId={props.space.hostId}
          target={{ kind: 'space', contentId: props.space.spaceId }}
        />
      </Show>
      <Action
        scope="item"
        purpose="alternative"
        label={t`Join`}
        name={t`Join space ${title()}`}
        run={props.onJoin}
        dataSet={{
          testid: `recommended-space-join-${props.space.spaceId}`,
        }}
      />
    </>
  );
  const description = () => <Phrase purpose="description">{caption()}</Phrase>;
  return (
    <Show
      when={props.onHost}
      fallback={
        <Entry
          behavior="read"
          identity={identity()}
          title={title()}
          description={description()}
          secondaryAction={actions()}
        />
      }
    >
      {(host) => (
        <Entry
          behavior="perform"
          run={host()}
          identity={identity()}
          title={title()}
          description={description()}
          secondaryAction={actions()}
        />
      )}
    </Show>
  );
}

type Recommendations = {
  readonly spaces: readonly RecommendedSpace[];
  readonly onHost?: ((id: string) => void) | undefined;
  readonly loading?: boolean | undefined;
  readonly onJoinSpace: (spaceId: string) => void;
};

function RecommendationRows(
  props: Recommendations & { readonly onShowAll: () => void }
): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.spaces.length > 0}
      fallback={
        <Empty
          scope="section"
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
        <For each={props.spaces}>
          {(space) => (
            <RecommendedSpaceRow
              space={space}
              onHost={
                props.onHost ? () => props.onHost?.(space.hostId) : undefined
              }
              onJoin={() => props.onJoinSpace(space.spaceId)}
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

export function RecommendedSpacesView(props: Recommendations): JSX.Element {
  return (
    <Section purpose="directoryPanel" testId="recommended-spaces-section">
      <Show
        when={props.spaces.length > 0}
        fallback={
          <Empty
            scope="page"
            read={{ pending: props.loading === true }}
            subject="search"
            title={<Trans>Nothing to discover yet</Trans>}
            body={
              <Trans>
                A space shows up here when its host lets anyone find it.
              </Trans>
            }
          />
        }
      >
        <SpaceSuggestions
          spaces={props.spaces}
          onHost={props.onHost}
          onJoinSpace={props.onJoinSpace}
        />
      </Show>
    </Section>
  );
}

export function RecommendedSpacesSection(props: {
  readonly onJoinSpace: (spaceId: string) => void;
}): JSX.Element {
  const router = useRouter();
  const query = createQuery(recommendedSpaces, () => ({ limit: 6 }));
  const region = createMemo(() => queryRegion(query(), (val) => val));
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
      onHost={(id) => router.push(`/profile/user/${id}`)}
      loading={isLoading()}
      onJoinSpace={props.onJoinSpace}
    />
  );
}
