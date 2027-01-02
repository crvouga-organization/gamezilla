import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import {
  queryRegion,
  regionSettled,
} from '@platform/sync-engine-snapshots-client/query-region';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Emblem } from '@platform/ui-semantic-client/semantic-identity';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert, Failure } from '@platform/ui-semantic-client/semantic-state';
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
import { createMemo, For, Show } from 'solid-js';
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
    if (space.reason === 'hosted_by_friend') {
      const joined = t`${String(space.participantCount)} joined`;
      return host === ''
        ? t`Your friend · ${joined}`
        : t`Your friend ${host} · ${joined}`;
    }
    const joined = reason(space);
    if (space.reason === 'active_now')
      return host === ''
        ? t`You may know them · ${joined}`
        : t`You may know ${host} · ${joined}`;
    return host === '' ? joined : t`${host} hosts · ${joined}`;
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
  readonly actions?: JSX.Element | undefined;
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
          secondaryAction={props.actions}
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
        secondaryAction={props.actions}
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
    <RecommendedSpaceEntry
      space={props.space}
      onHost={props.onHost}
      actions={
        <>
          <Show when={props.onHost && props.space.hostId}>
            <ReportContent
              ownerId={props.space.hostId}
              target={{ kind: 'space', contentId: props.space.spaceId }}
              spaceName={props.target}
            />
          </Show>
          <Action
            scope="item"
            purpose="alternative"
            label={t`Join`}
            name={t`Join ${props.target}`}
            run={props.onJoin}
            dataSet={{
              testid: `recommended-space-join-${props.space.spaceId}`,
            }}
          />
        </>
      }
    />
  );
}

type DiscoveryProblem = {
  readonly kind: 'offline' | 'failed';
  readonly retry: () => Promise<unknown>;
};

type Recommendations = {
  readonly spaces: readonly RecommendedSpace[];
  readonly onHost?: ((id: string) => void) | undefined;
  /** Why the spaces shown may be out of date. */
  readonly problem?: DiscoveryProblem | undefined;
  readonly onJoinSpace: (spaceId: string) => void;
};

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

/** Spaces to join, or nothing at all: an empty list is no reason to stop here. */
export function RecommendedSpacesView(props: Recommendations): JSX.Element {
  const summary = useRecommendationSummary();
  const rows = createMemo(() => props.spaces.map(summary));
  const targets = useSpaceActionTargets(rows);
  return (
    <Show when={props.spaces.length > 0}>
      <Section purpose="collection" testId="recommended-spaces-section">
        <Show when={props.problem}>
          {(problem) => <SavedRecommendations problem={problem()} />}
        </Show>
        <Collection scope="topic" title={<Trans>Spaces</Trans>}>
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
      </Section>
    </Show>
  );
}

export function useRecommendedSpaces() {
  const engine = useSyncEngine();
  const query = createQuery(recommendedSpaces, () => ({ limit: 6 }));
  const region = createMemo(() => queryRegion(query(), (val) => val));
  const retry = () => engine.refreshQueries();
  return {
    settled: () => regionSettled(region()),
    unread: () => {
      const current = region();
      return current.kind === 'not_downloaded' && current.sync !== 'downloading'
        ? current.sync
        : undefined;
    },
    retry,
    problem: (): DiscoveryProblem | undefined => {
      const current = region();
      return current.kind === 'ready' && current.notice
        ? { kind: current.notice.kind, retry }
        : undefined;
    },
    spaces: (): readonly RecommendedSpace[] => {
      const current = region();
      return current.kind === 'ready' ? current.values.spaces : [];
    },
  };
}
