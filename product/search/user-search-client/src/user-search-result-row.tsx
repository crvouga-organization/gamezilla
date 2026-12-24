import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameText } from '@product/moderation-shared/display';
import { DeviceAvatar } from '@product/profile-client/device-avatar';
import { UserUsernameView } from '@product/profile-client/user-username-view';
import { parseAvatarConfig } from '@product/profile-shared/avatar-config';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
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
