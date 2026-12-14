import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import { usernameText } from '@libs/moderation-shared-ts/display';
import { UserProfileAvatar } from '@libs/profile-client-ts/user-profile-avatar';
import { UserUsername } from '@libs/profile-client-ts/user-username';
import type { UserSearchResult } from '@libs/user-search-shared-ts/user-search-types';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';

export type UserSearchResultRowProps = {
  readonly user: UserSearchResult;
};

/** Avatar + username row for pickers (no friend-action chrome). */
export function UserSearchResultRow(
  props: UserSearchResultRowProps
): JSX.Element {
  const moderation = useModeration();
  const shownName = (): string =>
    usernameText(moderation(), props.user.username, props.user.userId);
  return (
    <Section purpose="member">
      <UserProfileAvatar
        profileId={props.user.userId}
        name={shownName()}
        purpose="directory"
      />
      <Section purpose="workspace">
        <UserUsername profileId={props.user.userId} purpose="match" />
      </Section>
    </Section>
  );
}
