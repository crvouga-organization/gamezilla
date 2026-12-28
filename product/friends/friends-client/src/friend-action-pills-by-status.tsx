import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { FriendActionMutations } from '@product/friends-shared/friend-action-types';
import type { FriendshipStatus } from '@product/friends-shared/friends-types';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo } from 'solid-js';
import { renderFriendActionPillsForStatus } from './friend-action-status-renderers';
import type { FriendRequestDelivery } from './friend-request-feedback-view';

export function FriendActionPillsForStatus(props: {
  status: FriendshipStatus;
  delivery?: FriendRequestDelivery;
  mutations: FriendActionMutations;
  addFailureCode: Accessor<string | null>;
  onChanged?: (() => void) | undefined;
  username?: string | undefined;
  /** The moderated name visible beside these controls in a list. */
  displayName?: string | undefined;
  /** A list row's trailing control rather than the profile's actions. */
  compact?: boolean | undefined;
}): JSX.Element {
  const wrap = (fn: () => Promise<void>) => async () => {
    await fn();
    props.onChanged?.();
  };

  const view = createMemo(() => {
    const status = props.status;
    const pills = renderFriendActionPillsForStatus({
      status,
      delivery: () => props.delivery,
      mutations: props.mutations,
      addFailureCode: props.addFailureCode,
      wrap,
      username: props.username,
      displayName: props.compact ? props.displayName : undefined,
      compact: props.compact === true,
    });
    if (status === 'blocked_by_them') {
      return <Section purpose="operation">{pills}</Section>;
    }
    return pills;
  });

  return <>{view()}</>;
}
