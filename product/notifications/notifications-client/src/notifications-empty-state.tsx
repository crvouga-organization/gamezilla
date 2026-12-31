import { Trans } from '@platform/lingui-solid-client/macro';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import type { NotificationFilter } from '@product/notifications-shared/notification';

import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';

export function NotificationsEmptyState(props: {
  readonly filter: NotificationFilter;
  readonly loading: boolean;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.filter === 'turns'}>
        <Empty
          scope="page"
          announce
          read={{ pending: props.loading }}
          subject="notifications"
          title={<Trans>No moves waiting</Trans>}
          body={
            <Trans>
              When it’s your turn in a daily game, open the board here.
            </Trans>
          }
        />
      </Match>
      <Match when={props.filter === 'archived'}>
        <Empty
          scope="page"
          announce
          read={{ pending: props.loading }}
          subject="archive"
          title={<Trans>Nothing archived</Trans>}
          body={<Trans>Notifications you archive are kept here.</Trans>}
        />
      </Match>
      <Match when={props.filter === 'action_required'}>
        <Empty
          scope="page"
          announce
          read={{ pending: props.loading }}
          subject="notifications"
          title={<Trans>Nothing needs your attention</Trans>}
          body={
            <Trans>Requests and invites that need a reply land here.</Trans>
          }
        />
      </Match>
      <Match when={true}>
        <Empty
          scope="page"
          announce
          read={{ pending: props.loading }}
          subject="notifications"
          title={<Trans>You're all caught up</Trans>}
          body={
            <Trans>
              New notifications will show up here when someone reaches out.
            </Trans>
          }
        />
      </Match>
    </Switch>
  );
}
