import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import { usernameText } from '@libs/moderation-shared-ts/display';
import { DeviceAvatar } from '@libs/profile-client-ts/device-avatar';
import { UserUsernameView } from '@libs/profile-client-ts/user-username-view';
import { parseAvatarConfig } from '@libs/profile-shared-ts/avatar-config';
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
        <DeviceAvatar
          avatarConfig={parseAvatarConfig(props.user.avatarConfig)}
          seedFallback={props.user.userId}
          name={shownName()}
          purpose="directory"
        />
      }
      title={
        <UserUsernameView
          profileId={props.user.userId}
          username={props.user.username}
          isBot={false}
          purpose="match"
        />
      }
    />
  );
}
