import type {
  Notification,
  NotificationFilter,
  NotificationSection,
} from '@libs/notifications-shared-ts/notification';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { PageAction } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Directory } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import {
  Alerts,
  Loading,
  Restriction,
} from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { createMemo, Show, Loading as Suspense } from 'solid-js';
import type { InboxChoiceFailure } from './inbox-choice-failure';
import { InboxChoiceFailureNotice } from './inbox-choice-failure-notice';
import { NotificationsFilterBar } from './notifications-filter-bar';

const NotificationsList = deferredComponent(
  () => import('./notifications-list'),
  'NotificationsList'
);

export type NotificationsScreenViewProps = {
  /** The inbox under the current filter, grouped by day. */
  readonly sections: readonly NotificationSection[];
  /** The inbox is still reading; a loader shows below what is known. */
  readonly isLoading: boolean;
  readonly filter: NotificationFilter;
  /** Why the last inbox choice did not happen, or null. */
  readonly failure: InboxChoiceFailure | null;
  /** Mark all read is in flight. */
  readonly markingAllRead: boolean;
  /** Set when the person may not have an inbox; replaces it. */
  readonly denial?: DenialView | undefined;
  /** One card per notification: drawn by the sub it came from, or the default. */
  readonly renderCard: (interaction: Notification) => JSX.Element;
  readonly onFilterChange: (filter: NotificationFilter) => void;
  readonly onMarkAllRead: () => void;
};

function useMarkAllReadAction(
  props: {
    readonly notification: Pick<
      NotificationsScreenViewProps,
      'markingAllRead' | 'onMarkAllRead'
    >;
  },
  hasUnread: () => boolean
) {
  const { t } = useLingui();
  return createMemo((): readonly PageAction[] =>
    hasUnread()
      ? [
          {
            task: 'mark-read',
            label: t`Mark all read`,
            pending: props.notification.markingAllRead,
            run: () => props.notification.onMarkAllRead(),
            dataSet: { testid: Handles.notificationsMarkAllRead },
          },
        ]
      : []
  );
}

function InboxView(props: {
  readonly notification: NotificationsScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  const hasUnread = (): boolean =>
    props.notification.sections.some((section) =>
      section.items.some((item) => item.isUnread)
    );
  const actions = useMarkAllReadAction(props, hasUnread);
  return (
    <Directory
      route="notifications"
      trail={[{ name: t`Notifications` }]}
      actions={actions()}
      tools={
        <>
          <Alerts scope="page" lifetime="event">
            <Show when={props.notification.failure} keyed>
              {(current) => <InboxChoiceFailureNotice failure={current} />}
            </Show>
          </Alerts>
          <NotificationsFilterBar
            filter={props.notification.filter}
            onFilterChange={props.notification.onFilterChange}
          />
        </>
      }
    >
      <Suspense fallback={<Loading scope="section" />}>
        <NotificationsList
          sections={props.notification.sections}
          isLoading={props.notification.isLoading}
          filter={props.notification.filter}
          renderCard={props.notification.renderCard}
        />
      </Suspense>
    </Directory>
  );
}

/**
 * `/notifications`, presentational: the inbox with its filters, day
 * sections, Mark all read, a failed choice's notice, and its loading, empty
 * and permission-denied states. Mark all read sits in the header beside the
 * title. On every size the inbox is one list: what needs the person first,
 * then the Activity timeline under it, so the "All" filter shows all of it
 * in one place. A desktop gives it the content column every other page
 * has, from the breadcrumb's edge to the column's end, each card's answers
 * and "…" together at the row's end.
 * `NotificationsScreen` wires it to the inbox and its actions.
 */
export function NotificationsScreenView(
  props: NotificationsScreenViewProps
): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.denial} fallback={<InboxView notification={props} />}>
      {(denial) => (
        <Directory route="notifications" trail={[{ name: t`Notifications` }]}>
          <Restriction denial={denial()} />
        </Directory>
      )}
    </Show>
  );
}
