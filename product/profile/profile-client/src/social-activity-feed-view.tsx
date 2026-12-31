import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import type { ActivityFeedItem } from '@product/profile-shared/social-result-queries';
import { History } from '@product/ui-records-client/history';

import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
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
function NoActivityShown(props: { readonly feed: FeedViewProps }): JSX.Element {
  return (
    <Empty
      scope="section"
      besideMainAction={props.feed.isOwnProfile}
      read={{
        pending: props.feed.loading,
        failure:
          props.feed.notDownloaded === undefined
            ? undefined
            : {
                title: <Trans>Activity could not be loaded</Trans>,
                offline: props.feed.notDownloaded === 'offline',
                retry: () => Promise.resolve(props.feed.onRetry?.()),
                dataSet: { testid: 'profile-activity-unavailable' },
              },
      }}
      subject="profile"
      title={<Trans>No activity yet</Trans>}
      body={
        props.feed.isOwnProfile ? (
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

type FeedViewProps = {
  readonly isOwnProfile: boolean;
  readonly loading: boolean;
  readonly restricted: boolean;
  readonly items: readonly ActivityFeedItem[];
  readonly art?: ActivityArt | undefined;
  readonly notDownloaded?: 'offline' | 'failed' | undefined;
  readonly onRetry?: (() => Promise<unknown>) | undefined;
};

export function SocialActivityFeedView(props: FeedViewProps): JSX.Element {
  return (
    <Section purpose="workflow">
      <Show
        when={!props.restricted}
        fallback={
          <Empty
            scope="section"
            subject="private"
            title={<Trans>Activity is private</Trans>}
          />
        }
      >
        <Show
          when={props.items.length > 0}
          fallback={<NoActivityShown feed={props} />}
        >
          <ActivityTimelineList items={props.items} art={props.art ?? {}} />
        </Show>
      </Show>
    </Section>
  );
}
