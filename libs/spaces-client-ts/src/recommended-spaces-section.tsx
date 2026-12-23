import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import {
  spaceTitleText,
  usernameText,
} from '@libs/moderation-shared-ts/display';
import {
  type RecommendedSpace,
  recommendedSpaces,
} from '@libs/spaces-shared-ts/recommended-spaces-query';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { queryRegion } from '@pkgs/sync-engine-client-ts/query-region';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Emblem } from '@pkgs/ui-semantic-client-ts/semantic-identity';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { Empty } from '@pkgs/ui-semantic-client-ts/semantic-state';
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
  /** Go to the games instead, offered while there is no space to join. */
  readonly onPickGame?: (() => void) | undefined;
};

function RecommendationRows(
  props: Recommendations & { readonly onShowAll: () => void }
): JSX.Element {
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
        summary={
          <Trans>
            Counts include only visible members. Select a space to see its host
            or join to play.
          </Trans>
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
                A space shows up here when its host lets anyone find it. You
                don’t have to wait: pick a game and play now.
              </Trans>
            }
            action={
              props.onPickGame === undefined
                ? undefined
                : {
                    label: <Trans>Pick a game</Trans>,
                    onClick: props.onPickGame,
                  }
            }
            besideMainAction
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
  readonly onPickGame?: (() => void) | undefined;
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
      onPickGame={props.onPickGame}
    />
  );
}
