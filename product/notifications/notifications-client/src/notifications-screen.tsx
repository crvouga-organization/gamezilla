import { createSteadyEffect } from '@platform/clock-client/steady';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useLiveSocket } from '@product/app-env-client/server-need';
import type { NotificationFilter } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { DecisionGate } from '@product/permissions-client/decision-gate';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import {
  type InboxChoiceFailure,
  InboxChoiceRefused,
  inboxChoiceFailure,
  inboxConnectionLost,
} from './inbox-choice-failure';
import { NotificationCard } from './notification-card';
import { NotificationsScreenView } from './notifications-screen-view';
import type { PushSwitch } from './push-switch';
import { usePushSwitch } from './push-switch-context';
import { useNotifications } from './use-notifications';
import {
  type NotificationsActions,
  useNotificationsActions,
} from './use-notifications-actions';

export type NotificationsScreenProps = {
  readonly initialFilter?: NotificationFilter | undefined;
};

export function reportingActions(
  raw: NotificationsActions,
  report: (failure: InboxChoiceFailure | null) => void,
  online: () => boolean
): NotificationCardActions & Pick<NotificationsActions, 'markAllRead'> {
  let latest = 0;
  const settle = async (run: () => Promise<void>): Promise<void> => {
    const choice = ++latest;
    try {
      await run();
      if (choice === latest) report(null);
    } catch (error) {
      if (choice === latest) report(inboxChoiceFailure(error, online));
    }
  };
  const performAction = async (id: string, actionId: string): Promise<void> => {
    latest++;
    report(null);
    try {
      await raw.performAction(id, actionId);
    } catch (cause) {
      if (cause instanceof InboxChoiceRefused || online()) throw cause;
      throw inboxConnectionLost(cause);
    }
  };
  return {
    markRead: (id) => settle(() => raw.markRead(id)),
    markAllRead: () => settle(() => raw.markAllRead()),
    muteTurn: (id, muted) => settle(() => raw.muteTurn(id, muted)),
    archive: (id) => settle(() => raw.archive(id)),
    performAction,
  };
}

function useInboxChoices() {
  const sync = useSyncEngine();
  const rawActions = useNotificationsActions();
  const [failure, setFailure] = createSignal<InboxChoiceFailure | null>(null);
  const [marking, setMarking] = createSignal(false);
  const online = (): boolean => sync.getStatus().online;
  const actions = reportingActions(rawActions, setFailure, online);
  const markAllRead = async (): Promise<void> => {
    if (marking()) return;
    setMarking(true);
    try {
      await actions.markAllRead();
    } finally {
      setMarking(false);
    }
  };
  let sawOffline = false;
  createSteadyEffect(
    () => sync.status().online,
    (isOnline) => {
      if (!isOnline) {
        sawOffline = true;
        return;
      }
      if (sawOffline) {
        sawOffline = false;
        setFailure((current) =>
          current === 'connection-missing' ? null : current
        );
      }
    }
  );
  return {
    actions,
    failure,
    marking,
    markAllRead,
  };
}

function usePushOffer(): Accessor<PushSwitch | null> {
  const active = useScreenActive();
  const push = usePushSwitch();
  return createMemo<PushSwitch | null>((shown) => {
    const current = push();
    if (active() && shown && shown === current) return shown;
    return current?.neverAsked() && current.state() === 'off' ? current : null;
  });
}

function NotificationsInbox(props: {
  readonly initialFilter?: NotificationFilter | undefined;
}): JSX.Element {
  useLiveSocket('notifications-inbox', useScreenActive());
  const inbox = useNotifications({
    get filter() {
      return props.initialFilter;
    },
  });
  const choices = useInboxChoices();
  const pushOffer = usePushOffer();
  return (
    <NotificationsScreenView
      pushOffer={pushOffer()}
      sections={inbox.sections()}
      isLoading={inbox.isLoading()}
      filter={inbox.filter()}
      failure={choices.failure()}
      markingAllRead={choices.marking()}
      renderCard={(interaction) => (
        <NotificationCard interaction={interaction} actions={choices.actions} />
      )}
      onFilterChange={inbox.setFilter}
      onMarkAllRead={() => void choices.markAllRead()}
    />
  );
}

/** `/notifications`: wires `NotificationsScreenView` to permissions and the inbox. */
export function NotificationsScreen(
  props: NotificationsScreenProps
): JSX.Element {
  const decision = useDecision(PERMISSION.notificationsReceive);
  return (
    <DecisionGate
      decision={decision()}
      subject="notifications"
      denied={(denial) => (
        <NotificationsScreenView
          sections={[]}
          isLoading={false}
          filter="all"
          failure={null}
          markingAllRead={false}
          denial={denial}
          renderCard={() => null}
          onFilterChange={() => undefined}
          onMarkAllRead={() => undefined}
        />
      )}
    >
      <NotificationsInbox initialFilter={props.initialFilter} />
    </DecisionGate>
  );
}
