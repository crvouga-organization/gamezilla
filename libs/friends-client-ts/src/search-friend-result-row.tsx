import type { FriendshipStatus } from '@libs/friends-shared-ts/friends-types';
import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import { placeText } from '@libs/moderation-shared-ts/display';
import { storedText } from '@libs/moderation-shared-ts/user-written';
import type { PlayStyle } from '@libs/profile-shared-ts/social-types';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { userSearchHighlightQuery } from '@libs/user-search-shared-ts/user-search-match';
import type { UserSearchResult } from '@libs/user-search-shared-ts/user-search-types';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';

import { FriendActionPills } from './friend-action-pills';
import {
  FriendRequestReceivedTag,
  FriendRequestSentTag,
} from './friend-action-status-renderers';
import { FriendUserRow } from './friend-user-row';
import { useFriendRequestIdsForUser } from './use-friend-request-ids';
import { useFriendshipStatus } from './use-friendship-status';

function requestTag(status: FriendshipStatus | null): JSX.Element | undefined {
  if (status === 'pending_outgoing') return <FriendRequestSentTag />;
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
  const router = useRouter();
  const moderation = useModeration();
  const playStyleLabel = usePlayStyleLabel();
  const userId = () => props.user.userId;
  const status = useFriendshipStatus(userId);
  const requestIds = useFriendRequestIdsForUser(userId);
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
    requestTag(status()) ?? publicSummary();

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
        <Show when={status()} keyed>
          {(known) => (
            <FriendActionPills
              userId={props.user.userId}
              username={storedText(props.user.username)}
              status={known}
              incomingRequestId={requestIds.incomingRequestId()}
              outgoingRequestId={requestIds.outgoingRequestId()}
            />
          )}
        </Show>
      }
    />
  );
}
