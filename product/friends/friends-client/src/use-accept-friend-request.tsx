import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { acceptFriendRequestMutation } from '@product/friends-shared/accept-friend-request-mutation';
import {
  InboxChoiceRefused,
  inboxChoiceFailure,
} from '@product/notifications-client/inbox-choice-failure';
import { useInboxChoiceFailureText } from '@product/notifications-client/inbox-choice-failure-notice';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';

const ACCOUNT_DELETED = 'account_deleted';

export function requestIsGone(error: unknown): boolean {
  return error instanceof Error && error.cause === ACCOUNT_DELETED;
}

function gone(reason: string): Error {
  const error = explained(reason);
  error.cause = ACCOUNT_DELETED;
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
      if (inboxChoiceFailure(error, true) === 'connection-missing')
        throw explained(failureText('connection-missing'));
      throw error instanceof InboxChoiceRefused ? refused(error) : error;
    }
  };
}
