import { createSteadyEffect } from '@platform/clock-client/steady';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useLiveSocket } from '@product/app-env-client/server-need';
import type {
  Notification,
  NotificationFilter,
} from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { DecisionGate } from '@product/permissions-client/decision-gate';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import {
  type InboxChoiceFailure,
  InboxChoiceRefused,
  type InboxItemChoice,
  type InboxItemFailure,
  inboxChoiceFailure,
  inboxConnectionLost,
  stillOffered,
} from './inbox-choice-failure';
import { NotificationCard } from './notification-card';
import { NotificationsScreenView } from './notifications-screen-view';
import type { PushSwitch } from './push-switch';
import { usePushSwitch } from './push-switch-context';
import { useNotifications } from './use-notifications';
import {
  InboxAnswerUnconfirmed,
  type NotificationsActions,
  useNotificationsActions,
} from './use-notifications-actions';

export type NotificationsScreenProps = {
  readonly initialFilter?: NotificationFilter | undefined;
};

function answerWithConnection(
  raw: NotificationsActions,
  online: () => boolean
) {
  return async (id: string, actionId: string) => {
    try {
      await raw.performAction(id, actionId);
    } catch (cause) {
      if (
        cause instanceof InboxChoiceRefused ||
        cause instanceof InboxAnswerUnconfirmed ||
        online()
      )
        throw cause;
      throw inboxConnectionLost(cause);
    }
  };
}

function retryChoice(
  actions: NotificationCardActions,
  id: string,
  choice: InboxItemChoice
) {
  if (choice === 'read') return actions.markRead(id);
  if (choice === 'archive') return actions.archive(id);
  return actions.muteTurn?.(id, choice === 'mute');
}

export function reportingActions(
  raw: NotificationsActions,
  report: (failure: InboxChoiceFailure | null, item?: InboxItemFailure) => void,
  online: () => boolean,
  find?: (id: string) => Notification | undefined
): NotificationCardActions & Pick<NotificationsActions, 'markAllRead'> {
  let latest = 0;
  const settle = async (
    run: () => Promise<void>,
    id?: string,
    choice?: InboxItemChoice
  ): Promise<void> => {
    const attempt = ++latest;
    const item = id && find?.(id);
    try {
      await run();
      if (attempt === latest) report(null);
    } catch (error) {
      if (attempt !== latest) return;
      const reason = inboxChoiceFailure(error, online);
      if (!choice || !find) return report(reason);
      if (!item || !stillOffered(find(item.id), item, choice))
        return report(null);
      report(reason, {
        reason,
        item,
        choice,
        retry: async () => {
          if (
            attempt !== latest ||
            reason === 'refused' ||
            !stillOffered(find(item.id), item, choice)
          )
            return;
          await retryChoice(actions, item.id, choice);
        },
      });
    }
  };
  const answer = answerWithConnection(raw, online);
  const actions: NotificationCardActions &
    Pick<NotificationsActions, 'markAllRead'> = {
    markRead: (id) => settle(() => raw.markRead(id), id, 'read'),
    markAllRead: () => settle(() => raw.markAllRead()),
    muteTurn: (id, muted) =>
      settle(() => raw.muteTurn(id, muted), id, muted ? 'mute' : 'unmute'),
    archive: (id) => settle(() => raw.archive(id), id, 'archive'),
    performAction: (id, actionId) => {
      latest++;
      report(null);
      return answer(id, actionId);
    },
  };
  return actions;
}

function useInboxChoices(items: Accessor<readonly Notification[]>) {
  const sync = useSyncEngine();
  const rawActions = useNotificationsActions();
  const [failure, setFailure] = createSignal<
    InboxChoiceFailure | InboxItemFailure | null
  >(null);
  const [marking, setMarking] = createSignal(false);
  const online = (): boolean => sync.getStatus().online;
  const actions = reportingActions(
    rawActions,
    (reason, item) => setFailure(item ?? reason),
    online,
    (id) => items().find((item) => item.id === id)
  );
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
        setFailure((current) => {
          if (current === 'connection-missing') return null;
          if (
            current &&
            typeof current === 'object' &&
            current.reason === 'connection-missing'
          )
            return { ...current, reason: 'failed' };
          return current;
        });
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
  const choices = useInboxChoices(inbox.interactions);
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
