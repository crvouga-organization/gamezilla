// @io-wall-ok locale

import { useClock } from '@platform/clock-client/solid';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { createQuery } from '@platform/sync-engine-client/create-query';
import type {
  Notification,
  NotificationFilter,
} from '@product/notifications-shared/notification';
import { inboxListSql } from '@product/notifications-shared/notifications-queries';
import {
  buildNotificationSections,
  type CalendarDay,
  NEEDS_YOU_SECTION_KEY,
} from '@product/notifications-shared/notifications-sections';
import { clientRowToInteraction } from '@product/notifications-shared/row-mapper';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import { useNotificationsShell } from './notifications-provider-registry';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const localCalendarDay: CalendarDay = (epochMs) => {
  const date = new Date(epochMs);
  return Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / MS_PER_DAY
  );
};

export function useNotifications(options?: {
  readonly filter?: NotificationFilter | undefined;
}): {
  readonly interactions: Accessor<readonly Notification[]>;
  readonly sections: Accessor<ReturnType<typeof buildNotificationSections>>;
  readonly isLoading: Accessor<boolean>;
  readonly filter: Accessor<NotificationFilter>;
  readonly setFilter: (filter: NotificationFilter) => void;
} {
  const shell = useNotificationsShell();
  const clock = useClock();
  const { t } = useLingui();
  const sectionTitle = (key: string): string => {
    if (key === NEEDS_YOU_SECTION_KEY) return t`Needs you`;
    if (key === 'today') return t`Today`;
    if (key === 'yesterday') return t`Yesterday`;
    if (key === 'this_week') return t`This week`;
    return t`Earlier`;
  };
  const [filter, setFilter] = createSignal<NotificationFilter>(
    (chosen) => options?.filter ?? chosen ?? 'all'
  );
  const { rows, isLoading } = createQuery(() =>
    inboxListSql(shell.userId, filter())
  );
  const interactions = createMemo(() =>
    rows().map((row) => clientRowToInteraction({ ...row }))
  );
  const sections = createMemo(() =>
    buildNotificationSections(
      interactions(),
      clock.now,
      localCalendarDay,
      sectionTitle
    )
  );
  return {
    interactions,
    sections,
    isLoading,
    filter,
    setFilter,
  };
}
