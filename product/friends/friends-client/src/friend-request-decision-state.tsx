import { deferredComponent } from '@platform/async-client/deferred-component';
import { DecisionSubject } from '@platform/ui-semantic-client/semantic-state';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import type { JSX } from '@solidjs/web';
import { createContext, createMemo, createSignal, useContext } from 'solid-js';
import type { FailedAnswer } from './friend-request-decision-modal';

const FriendRequestDecisionModal = deferredComponent(
  () => import('./friend-request-decision-modal'),
  'FriendRequestDecisionModal',
  { fallback: () => <Signal event="opening" />, whenMissing: 'say-so' }
);

type OpenRequest = {
  readonly current: () => Notification;
  readonly actions: NotificationCardActions;
  readonly failure: FailedAnswer | undefined;
};

export type FriendRequestDecision = {
  readonly openId: () => string | null;
  readonly open: (request: OpenRequest) => void;
  readonly close: () => void;
};

const FriendRequestDecisionContext =
  createContext<FriendRequestDecision | null>(null);

export function FriendRequestDecisionProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const [shown, setShown] = createSignal<OpenRequest | null>(null);
  const openId = createMemo(() => shown()?.current().id ?? null);
  const value: FriendRequestDecision = {
    openId,
    open: (request) => setShown(request),
    close: () => setShown(null),
  };
  return (
    <FriendRequestDecisionContext value={value}>
      {props.children}
      <DecisionSubject subject={shown()}>
        {(snapshot, pending) => (
          <FriendRequestDecisionModal
            visible={pending()}
            interaction={snapshot.current()}
            initialFailure={snapshot.failure}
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
