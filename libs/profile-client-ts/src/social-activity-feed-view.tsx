import type { ActivityFeedItem } from '@libs/profile-shared-ts/social-result-queries';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { History } from '@pkgs/ui-records-client-ts/history';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import {
  Empty,
  Failure,
  Loading,
} from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { createMemo, Match, Switch } from 'solid-js';
import { type ActivityArt, ActivityClusterBody } from './social-activity-entry';
import {
  type ActivityCluster,
  formatTimeLabel,
  groupActivityByDay,
} from './social-activity-timeline';

function ActivityTimelineList(props: {
  readonly items: readonly ActivityFeedItem[];
  readonly art: ActivityArt;
}): JSX.Element {
  const { t, i18n } = useLingui();
  const days = createMemo(() => groupActivityByDay(props.items, i18n().locale));
  return (
    <History<ActivityCluster>
      source="person"
      label={t`Activity timeline`}
      days={days()}
      time={(item) => formatTimeLabel(item.lead.createdAt, i18n().locale)}
      identify={(item) => 'activity-entry-' + item.key}
      describe={(item) => (
        <ActivityClusterBody cluster={item} art={props.art} />
      )}
    />
  );
}
function ActivityEmptyState(props: {
  readonly isOwnProfile: boolean;
}): JSX.Element {
  return (
    <Empty
      scope="section"
      subject="profile"
      title={<Trans>No activity yet</Trans>}
      body={
        props.isOwnProfile ? (
          <Trans>
            Play matches, complete solo lessons and puzzles, add friends or open
            spaces.
          </Trans>
        ) : (
          <Trans>Recent activity will show up here.</Trans>
        )
      }
    />
  );
}

function ActivityUnavailable(props: {
  readonly cause: 'offline' | 'failed';
  readonly onRetry?: (() => void) | undefined;
}): JSX.Element {
  return (
    <Failure
      scope="section"
      cause={props.cause === 'offline' ? 'offline' : 'failure'}
      title={
        props.cause === 'offline' ? (
          <Trans>Activity is offline</Trans>
        ) : (
          <Trans>Activity could not be loaded</Trans>
        )
      }
      body={
        props.cause === 'offline' ? (
          <Trans>Connect to the internet to load activity.</Trans>
        ) : (
          <Trans>Check your connection and try again.</Trans>
        )
      }
      retry={{
        label: <Trans>Try again</Trans>,
        onClick: () => props.onRetry?.(),
      }}
      dataSet={{ testid: 'profile-activity-unavailable' }}
    />
  );
}

type FeedViewProps = {
  readonly isOwnProfile: boolean;
  readonly loading: boolean;
  readonly restricted: boolean;
  readonly items: readonly ActivityFeedItem[];
  readonly art?: ActivityArt | undefined;
  readonly notDownloaded?: 'offline' | 'failed' | undefined;
  readonly onRetry?: (() => void) | undefined;
};

export function SocialActivityFeedView(props: FeedViewProps): JSX.Element {
  return (
    <Section purpose="workflow">
      <Switch>
        <Match when={props.loading}>
          <Loading scope="section" />
        </Match>
        <Match when={props.restricted}>
          <Empty
            scope="section"
            subject="locked"
            title={<Trans>Activity is private</Trans>}
            body={
              <Trans>
                This person restricts who can see their activity feed.
              </Trans>
            }
          />
        </Match>
        <Match when={props.notDownloaded}>
          {(cause) => (
            <ActivityUnavailable cause={cause()} onRetry={props.onRetry} />
          )}
        </Match>
        <Match when={props.items.length === 0}>
          <ActivityEmptyState isOwnProfile={props.isOwnProfile} />
        </Match>
        <Match when={props.items.length > 0}>
          <ActivityTimelineList items={props.items} art={props.art ?? {}} />
        </Match>
      </Switch>
    </Section>
  );
}
