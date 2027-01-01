import { createSteadySignal } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import { Directory } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { Restriction } from '@platform/ui-semantic-client/semantic-state';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import {
  type Notification,
  type NotificationFilter,
  type NotificationSection,
  TURN_NOTICE,
} from '@product/notifications-shared/notification';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createMemo, createUniqueId, onSettled, Show } from 'solid-js';
import {
  type InboxChoiceFailure,
  type InboxItemFailure,
  stillOffered,
} from './inbox-choice-failure';
import { InboxItemFailureNotice } from './inbox-choice-failure-notice';
import { watchInboxFocus } from './inbox-return';
import { NotificationsFilterBar } from './notifications-filter-bar';

import { type MarkAllRead, NotificationsList } from './notifications-list';
import type { PushSwitch } from './push-switch';
import { PushSwitchRow } from './push-switch-row';

export type NotificationsScreenViewProps = {
  /** The inbox under the current filter, grouped by day. */
  readonly sections: readonly NotificationSection[];
  /** The inbox is still reading; a loader shows below what is known. */
  readonly isLoading: boolean;
  readonly filter: NotificationFilter;
  /** Why the last inbox choice did not happen, or null. */
  readonly failure: InboxChoiceFailure | InboxItemFailure | null;
  /** Mark all read is in flight. */
  readonly markingAllRead: boolean;
  /** Set while this device was never asked to show these outside the app. */
  readonly pushOffer?: PushSwitch | null | undefined;
  /** Set when the person may not have an inbox; replaces it. */
  readonly denial?: DenialView | undefined;
  /** One card per notification: drawn by the sub it came from, or the default. */
  readonly renderCard: (interaction: Notification) => JSX.Element;
  readonly onFilterChange: (filter: NotificationFilter) => void;
  readonly onMarkAllRead: () => void;
};

function hasTurn(sections: readonly NotificationSection[]) {
  return sections.some((section) =>
    section.items.some(
      (item) => item.sourceType === TURN_NOTICE && item.isActive
    )
  );
}

type InboxViewProps = { readonly notification: NotificationsScreenViewProps };

function useMarkAllRead(props: InboxViewProps) {
  const hasUnread = createMemo(() =>
    props.notification.sections.some((section) =>
      section.items.some((item) => item.isUnread)
    )
  );
  return createMemo((): MarkAllRead | undefined => {
    if (props.notification.filter !== 'all' || !hasUnread()) return;
    const { failure, markingAllRead } = props.notification;
    return {
      pending: markingAllRead,
      failure: typeof failure === 'string' && !markingAllRead ? failure : null,
      run: () => props.notification.onMarkAllRead(),
    };
  });
}

function useDeviceSettings(props: InboxViewProps) {
  const offer = createMemo(() => {
    const { filter, pushOffer, sections } = props.notification;
    return pushOffer &&
      (filter === 'all' || filter === 'turns') &&
      hasTurn(sections)
      ? pushOffer
      : null;
  });
  const [visible, setVisible] = createSteadySignal(offer, () => false);
  return {
    offer,
    visible,
    open: () => setVisible(true),
    close: () => setVisible(false),
  };
}

function inboxCard(props: InboxViewProps) {
  const itemFailure = (item: Notification) => {
    const failure = props.notification.failure;
    return failure &&
      typeof failure === 'object' &&
      stillOffered(item, failure.item, failure.choice)
      ? failure
      : null;
  };
  return (item: Notification) => (
    <>
      {props.notification.renderCard(item)}
      <Show when={itemFailure(item)}>
        {(failure) => <InboxItemFailureNotice failure={failure()} />}
      </Show>
    </>
  );
}

function InboxView(props: InboxViewProps): JSX.Element {
  const { t } = useLingui();
  const settings = useDeviceSettings(props);
  const markAllRead = useMarkAllRead(props);
  const renderCard = inboxCard(props);
  const scope = createUniqueId();
  // The directory replaces its scroll container at desktop width. Keep the
  // same measured rows and in-flight actions until the filter changes.
  const list = createMemo(() => {
    const filter = props.notification.filter;
    return (
      <Section purpose="process" dataSet={{ 'inbox-list': scope }}>
        <NotificationsList
          sections={props.notification.sections}
          isLoading={props.notification.isLoading}
          filter={filter}
          renderCard={renderCard}
          markAllRead={markAllRead()}
          onSettings={settings.offer() ? settings.open : undefined}
        />
      </Section>
    );
  });
  return (
    <Directory route="notifications" trail={[{ name: t`Notifications` }]}>
      <NotificationsFilterBar
        filter={props.notification.filter}
        onFilterChange={props.notification.onFilterChange}
      >
        {() => {
          onSettled(() => watchInboxFocus(scope));
          return list();
        }}
      </NotificationsFilterBar>
      <Show when={settings.offer()}>
        {(push) => (
          <Surface
            purpose="details"
            title={t`Notification settings`}
            visible={settings.visible()}
            onClose={settings.close}
          >
            <Collection scope="sequence">
              <PushSwitchRow
                push={push()}
                testId={Handles.notifyDeviceInInbox}
              />
            </Collection>
          </Surface>
        )}
      </Show>
    </Directory>
  );
}

/**
 * `/notifications`, presentational: the inbox under its filter tabs, day
 * sections, Mark all read, a failed choice's notice, and its loading, empty
 * and permission-denied states. On All, Mark all read sits at the end of the list's
 * first heading, with the notifications it clears, so the page title keeps
 * its whole width on a phone. On every size the inbox is one list: what needs the person first,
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
