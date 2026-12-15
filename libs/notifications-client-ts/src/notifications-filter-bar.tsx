import type { NotificationFilter } from '@libs/notifications-shared-ts/notification';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  type Topic,
  Topics,
} from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import {
  NOTIFICATIONS_FILTER_ACTION_REQUIRED,
  NOTIFICATIONS_FILTER_ALL,
  NOTIFICATIONS_FILTER_ARCHIVED,
} from './notifications-filter-values';

type NotificationsFilterBarProps = {
  readonly filter: NotificationFilter;
  readonly onFilterChange: (filter: NotificationFilter) => void;
  /** The inbox under the chosen filter, scrolling under the tab row. */
  readonly children: (filter: NotificationFilter) => JSX.Element;
};

/** The inbox's All / Action needed / Archived tabs: the same tab row as every directory page. */
export function NotificationsFilterBar(
  props: NotificationsFilterBarProps
): JSX.Element {
  const { t } = useLingui();
  const topics = (): readonly Topic<NotificationFilter>[] => [
    {
      value: NOTIFICATIONS_FILTER_ALL,
      label: t`All`,
      testId: Handles.notificationsFilterAll,
    },
    {
      value: NOTIFICATIONS_FILTER_ACTION_REQUIRED,
      label: t`Action needed`,
      testId: Handles.notificationsFilterWaiting,
    },
    {
      value: NOTIFICATIONS_FILTER_ARCHIVED,
      label: t`Archived`,
      testId: Handles.notificationsFilterArchived,
    },
  ];
  return (
    <Topics<NotificationFilter>
      purpose="directory"
      label={t`Filter notifications`}
      topics={topics()}
      current={props.filter}
      choose={props.onFilterChange}
    >
      {props.children}
    </Topics>
  );
}
