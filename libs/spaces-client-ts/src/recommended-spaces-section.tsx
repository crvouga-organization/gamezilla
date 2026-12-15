import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import {
  placeText,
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
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Empty, Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';

function useRecommendationReason(space: () => RecommendedSpace): () => string {
  const { t } = useLingui();
  const moderation = useModeration();
  return () => {
    const { reason, friendsInsideCount, hostLocationLabel, hostId } = space();
    if (reason === 'friends_inside') {
      return friendsInsideCount === 1
        ? t`1 friend inside`
        : t`${String(friendsInsideCount)} friends inside`;
    }
    if (reason === 'hosted_by_friend') return t`Hosted by a friend`;
    if (reason === 'nearby_host')
      return placeText(moderation(), hostLocationLabel, hostId) ?? t`Nearby`;
    return t`Active now`;
  };
}

function RecommendedSpaceRow(props: {
  readonly space: RecommendedSpace;
  readonly onJoin: () => void;
}): JSX.Element {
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
    if (host === '') return reason();
    return props.space.reason === 'hosted_by_friend'
      ? t`Hosted by your friend ${host}`
      : t`${reason()} · ${host} hosts`;
  };
  return (
    <Entry
      behavior="read"
      identity={
        <Emblem subject="space" spaceId={props.space.spaceId} title={title()} />
      }
      title={title()}
      description={<Phrase purpose="participant">{caption()}</Phrase>}
      secondaryAction={
        <Action
          scope="item"
          purpose="alternative"
          label={t`Join`}
          name={t`Join space ${title()}`}
          run={props.onJoin}
          dataSet={{ testid: `recommended-space-join-${props.space.spaceId}` }}
        />
      }
    />
  );
}

/**
 * Recommended spaces below the viewer's own, presentational: renders
 * nothing while there are none. `RecommendedSpacesSection` reads them.
 */
export function RecommendedSpacesView(props: {
  readonly spaces: readonly RecommendedSpace[];
  readonly loading?: boolean | undefined;
  readonly onJoinSpace: (spaceId: string) => void;
}): JSX.Element {
  return (
    <Section purpose="directoryPanel" testId="recommended-spaces-section">
      <Show
        when={props.loading !== true || props.spaces.length > 0}
        fallback={<Loading scope="directory" />}
      >
        <Show
          when={props.spaces.length > 0}
          fallback={
            <Empty
              scope="directory"
              subject="search"
              title={<Trans>Nothing to discover yet</Trans>}
              body={
                <Trans>
                  Live spaces hosted by friends or nearby appear here.
                </Trans>
              }
            />
          }
        >
          <Collection
            scope="topic"
            title={<Trans>Recommended spaces</Trans>}
            summary={
              <Trans>Live spaces hosted by friends or nearby players</Trans>
            }
          >
            <For each={props.spaces}>
              {(space) => (
                <RecommendedSpaceRow
                  space={space}
                  onJoin={() => props.onJoinSpace(space.spaceId)}
                />
              )}
            </For>
          </Collection>
        </Show>
      </Show>
    </Section>
  );
}

export function RecommendedSpacesSection(props: {
  readonly onJoinSpace: (spaceId: string) => void;
}): JSX.Element {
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
      loading={isLoading()}
      onJoinSpace={props.onJoinSpace}
    />
  );
}
