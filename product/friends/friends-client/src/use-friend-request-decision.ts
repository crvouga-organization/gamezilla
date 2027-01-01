import type { Notification } from '@product/notifications-shared/notification';
import { createSignal } from 'solid-js';

export function sameRequest(a: Notification, b: Notification): boolean {
  return (
    a.id === b.id &&
    a.sourceId === b.sourceId &&
    a.sourceNamespace === b.sourceNamespace &&
    a.sourceType === b.sourceType &&
    a.payload['fromUserId'] === b.payload['fromUserId'] &&
    a.payload['requestId'] === b.payload['requestId']
  );
}

export function canAnswerRequest(
  item: Notification,
  choice: 'accept' | 'decline'
): boolean {
  return (
    item.isActive &&
    !item.isDismissed &&
    item.actions.some((action) => action.id === choice && !action.disabled)
  );
}

export function useFriendRequestDecision() {
  const [pending, setPending] = createSignal(false);
  let inFlight = false;
  const run = async (operation: () => Promise<void>): Promise<void> => {
    if (inFlight)
      throw new Error('A friend request answer is already pending.');
    inFlight = true;
    setPending(true);
    try {
      await operation();
    } finally {
      inFlight = false;
      setPending(false);
    }
  };
  return { pending, run };
}
