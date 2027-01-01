import { useLingui } from '@platform/lingui-solid-client/macro';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useLiveSocket } from '@product/app-env-client/server-need';
import type { FriendshipStatus } from '@product/friends-shared/friends-types';
import { useModeration } from '@product/moderation-client/moderation-context';
import { placeText } from '@product/moderation-shared/display';
import { storedText } from '@product/moderation-shared/user-written';
import type { PlayStyle } from '@product/profile-shared/social-types';
import { Handles } from '@product/test-ids-shared/handles';
import { userSearchHighlightQuery } from '@product/user-search-shared/user-search-match';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';

import { FriendActionPills } from './friend-action-pills';
import { FriendRequestReceivedTag } from './friend-action-status-renderers';
import { FriendRequestListStatus } from './friend-request-list-status';
import { FriendUserRow } from './friend-user-row';
import { useFriendshipRelation } from './use-friendship-status';

function requestTag(
  status: FriendshipStatus | null,
  outgoingRequestId: string | null
): JSX.Element | undefined {
  if (status === 'pending_outgoing')
    return <FriendRequestListStatus requestId={outgoingRequestId} />;
  if (status === 'pending_incoming') return <FriendRequestReceivedTag />;
  return undefined;
}

function usePlayStyleLabel(): (style: PlayStyle) => string {
  const { t } = useLingui();
  return (style) => {
    if (style === 'competitive') return t`Competitive`;
    if (style === 'social') return t`Social`;
    if (style === 'learner') return t`Learner`;
    return t`Casual`;
  };
}

/**
 * Fills search's result-row slot: the person, a request either way or
 * public profile summary under their name, and the row's controls at its end.
 */
export function SearchFriendResultRow(props: {
  readonly user: UserSearchResult;
  /** What was typed: the matched part of the name is emphasised. */
  readonly query: string;
}): JSX.Element {
  useLiveSocket('friend-search-result');
  const router = useRouter();
  const moderation = useModeration();
  const playStyleLabel = usePlayStyleLabel();
  const relation = useFriendshipRelation(() => props.user.userId);
  const publicSummary = createMemo((): string | undefined => {
    const parts: string[] = [];
    const place = placeText(
      moderation(),
      props.user.locationLabel,
      props.user.userId
    );
    if (place !== null && place.length > 0) parts.push(place);
    if (props.user.playStyle !== null && props.user.playStyle !== undefined) {
      parts.push(playStyleLabel(props.user.playStyle));
    }
    return parts.length > 0 ? parts.join(' · ') : undefined;
  });
  const subtitle = (): JSX.Element | undefined =>
    requestTag(relation.status(), relation.outgoingRequestId()) ??
    publicSummary();

  return (
    <FriendUserRow
      profile={props.user}
      highlight={userSearchHighlightQuery(props.query)}
      subtitle={subtitle()}
      pressTestID={Handles.searchUserResultOpen(
        storedText(props.user.username)
      )}
      onPress={() =>
        router.push({
          pathname: '/profile/user/[userId]',
          params: {
            userId: props.user.userId,
            username: storedText(props.user.username),
            avatarConfig: props.user.avatarConfig ?? '',
          },
        })
      }
      trailing={
        <Show when={relation.status()} keyed>
          {(known) => (
            <FriendActionPills
              userId={props.user.userId}
              username={storedText(props.user.username)}
              status={known}
              incomingRequestId={relation.incomingRequestId()}
              outgoingRequestId={relation.outgoingRequestId()}
            />
          )}
        </Show>
      }
    />
  );
}
