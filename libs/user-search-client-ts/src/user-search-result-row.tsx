import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import { usernameText } from '@libs/moderation-shared-ts/display';
import { UserProfileAvatar } from '@libs/profile-client-ts/user-profile-avatar';
import { UserUsername } from '@libs/profile-client-ts/user-username';
import type { UserSearchResult } from '@libs/user-search-shared-ts/user-search-types';
import { Entry } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import type { JSX } from '@solidjs/web';

export type UserSearchResultRowProps = {
  readonly user: UserSearchResult;
};

/**
 * Avatar + username row for pickers (no friend-action chrome): the same
 * settings row as every other list of people.
 */
export function UserSearchResultRow(
  props: UserSearchResultRowProps
): JSX.Element {
  const moderation = useModeration();
  const shownName = (): string =>
    usernameText(moderation(), props.user.username, props.user.userId);
  return (
    <Entry
      behavior="read"
      identity={
        <UserProfileAvatar
          profileId={props.user.userId}
          name={shownName()}
          purpose="directory"
        />
      }
      title={<UserUsername profileId={props.user.userId} purpose="match" />}
    />
  );
}
