import { deferredComponent } from '@platform/async-client/deferred-component';
import { DecisionSubject } from '@platform/ui-semantic-client/semantic-state';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import type { JSX } from '@solidjs/web';
import { createContext, createMemo, createSignal, useContext } from 'solid-js';

const FriendRequestDecisionModal = deferredComponent(
  () => import('./friend-request-decision-modal'),
  'FriendRequestDecisionModal',
  { fallback: () => <Signal event="opening" />, whenMissing: 'say-so' }
);

export type FriendRequestDecision = {
  readonly openId: () => string | null;
  readonly open: (
    interaction: Notification,
    actions: NotificationCardActions
  ) => void;
  readonly close: () => void;
};

const FriendRequestDecisionContext =
  createContext<FriendRequestDecision | null>(null);

export function FriendRequestDecisionProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const [shown, setShown] = createSignal<{
    interaction: Notification;
    actions: NotificationCardActions;
  } | null>(null);
  const openId = createMemo(() => shown()?.interaction.id ?? null);
  const value: FriendRequestDecision = {
    openId,
    open: (interaction, actions) => setShown({ interaction, actions }),
    close: () => setShown(null),
  };
  return (
    <FriendRequestDecisionContext value={value}>
      {props.children}
      <DecisionSubject subject={shown()}>
        {(snapshot, pending) => (
          <FriendRequestDecisionModal
            visible={pending()}
            interaction={snapshot.interaction}
            actions={snapshot.actions}
            onClose={value.close}
          />
        )}
      </DecisionSubject>
    </FriendRequestDecisionContext>
  );
}

export function useFriendRequestDecisionOptional(): FriendRequestDecision | null {
  return useContext(FriendRequestDecisionContext);
}
