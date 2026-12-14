import type { NotificationFilter } from '@libs/notifications-shared-ts/notification';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  type Alternative,
  Choice,
} from '@pkgs/ui-semantic-client-ts/semantic-selection';
import type { JSX } from '@solidjs/web';
import {
  NOTIFICATIONS_FILTER_ACTION_REQUIRED,
  NOTIFICATIONS_FILTER_ALL,
  NOTIFICATIONS_FILTER_ARCHIVED,
} from './notifications-filter-values';

type NotificationsFilterBarProps = {
  readonly filter: NotificationFilter;
  readonly onFilterChange: (filter: NotificationFilter) => void;
};

export function NotificationsFilterBar(
  props: NotificationsFilterBarProps
): JSX.Element {
  const { t } = useLingui();
  const options = (): readonly Alternative<NotificationFilter>[] => [
    {
      key: NOTIFICATIONS_FILTER_ALL,
      label: t`All`,
      testid: Handles.notificationsFilterAll,
    },
    {
      key: NOTIFICATIONS_FILTER_ACTION_REQUIRED,
      label: t`Action needed`,
      testid: Handles.notificationsFilterWaiting,
    },
    {
      key: NOTIFICATIONS_FILTER_ARCHIVED,
      label: t`Archived`,
      testid: Handles.notificationsFilterArchived,
    },
  ];
  return (
    <Choice
      purpose="category-filter"
      accessibleName={t`Filter notifications`}
      options={options()}
      value={props.filter}
      change={props.onFilterChange}
    />
  );
}
