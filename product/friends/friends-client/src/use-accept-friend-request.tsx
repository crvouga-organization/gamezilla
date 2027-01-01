import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { acceptFriendRequestMutation } from '@product/friends-shared/accept-friend-request-mutation';
import {
  FRIENDS_FORBIDDEN,
  FRIENDS_NOT_FOUND,
} from '@product/friends-shared/friends-mutation-codes';
import {
  InboxChoiceRefused,
  inboxChoiceFailure,
} from '@product/notifications-client/inbox-choice-failure';
import { useInboxChoiceFailureText } from '@product/notifications-client/inbox-choice-failure-notice';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';

const ACCOUNT_DELETED = 'account_deleted';
const REQUEST_GONE = Symbol('request unavailable');

export function requestIsGone(error: unknown): boolean {
  return error instanceof Error && error.cause === REQUEST_GONE;
}

function gone(reason: string): Error {
  const error = explained(reason);
  error.cause = REQUEST_GONE;
  return error;
}

function useAcceptRefusal(): (refusal: {
  readonly code?: string | undefined;
  readonly message?: string | undefined;
}) => Error {
  const { t } = useLingui();
  return (refusal) =>
    refusal.code === ACCOUNT_DELETED
      ? gone(
          t`This request is no longer available because the account was deleted.`
        )
      : new Error(refusal.message);
}

export function useAcceptFriendRequest() {
  const refused = useAcceptRefusal();
  const mutationClient = useMutationClient();
  return async (requestId: string) => {
    const result = await mutationClient.mutate(acceptFriendRequestMutation, {
      requestId,
    });
    if (!result.ok) throw refused(result.failures[0] ?? {});
  };
}

export function useAnswerFromInbox() {
  const { t } = useLingui();
  const refused = useAcceptRefusal();
  const failureText = useInboxChoiceFailureText();
  return async (
    actions: NotificationCardActions,
    notificationId: string,
    answer: 'accept' | 'decline'
  ) => {
    try {
      await actions.performAction(notificationId, answer);
    } catch (error) {
      if (inboxChoiceFailure(error) === 'connection-missing')
        throw explained(failureText('connection-missing'));
      if (!(error instanceof InboxChoiceRefused)) throw error;
      switch (error.code) {
        case FRIENDS_NOT_FOUND:
        case FRIENDS_FORBIDDEN:
        case 'NOTIFICATIONS_NOT_FOUND':
        case 'NOTIFICATIONS_UNKNOWN_ACTION':
          throw gone(t`This friend request is no longer available.`);
        default:
          throw refused(error);
      }
    }
  };
}
