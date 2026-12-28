import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import { MatchedParticipant } from '@platform/ui-semantic-client/semantic-profile';
import type { FriendProfile } from '@product/friends-shared/friends-types';
import { useModeration } from '@product/moderation-client/moderation-context';
import {
  usernameLabel,
  usernameText,
} from '@product/moderation-shared/display';
import type { AppModeration } from '@product/moderation-shared/policy';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { FriendProfileAvatar } from './friend-profile-avatar';

export type FriendUserRowProps = {
  readonly profile: FriendProfile;
  readonly onPress: () => void;
  readonly trailing?: JSX.Element;
  /**
   * A status under the name, such as a request that is out: it reads as a
   * fact about the person, and leaves the trailing edge to the one control.
   */
  readonly subtitle?: JSX.Element;
  /**
   * A typed search: the part of the name it matched is emphasised, so
   * the eye lands where the search did.
   */
  readonly highlight?: string | undefined;
  /**
   * When true, sets the friends-list DST handle from the name the row shows
   * (a stand-in name when the username is no longer allowed).
   */
  readonly friendsListHandle?: boolean;
  /** DST handle for the pressable identity, when not a friends-list row. */
  readonly pressTestID?: string | undefined;
};

function profileLabel(
  moderation: AppModeration,
  profile: FriendProfile
): string {
  const label = usernameLabel(moderation, profile.username, profile.userId);
  return label.length > 0 ? label : profile.userId.slice(0, 8);
}

/**
 * A person in a list: the one settings-row recipe every list row uses, with
 * the 40px directory avatar, the name as the row title (the typed part
 * emphasised in search), a status under it and the row's own control at its
 * end. Pressing the row opens the person.
 */
export function FriendUserRow(props: FriendUserRowProps): JSX.Element {
  const moderation = useModeration();
  const label = createMemo(() => profileLabel(moderation(), props.profile));
  const shownName = createMemo(() =>
    usernameText(moderation(), props.profile.username, props.profile.userId)
  );
  const rowTestID = createMemo(() =>
    props.friendsListHandle === true && shownName().length > 0
      ? Handles.friendsListRow(shownName())
      : props.pressTestID
  );
  const identity = () => (
    <FriendProfileAvatar
      profile={props.profile}
      name={label()}
      purpose="directory"
    />
  );
  const title = () => (
    <MatchedParticipant label={label()} query={props.highlight} />
  );
  const tracking = () => {
    const testid = rowTestID();
    return testid === undefined ? undefined : { testid };
  };
  return (
    <Entry
      behavior="visit"
      href={`/profile/user/${props.profile.userId}`}
      navigate={() => props.onPress()}
      title={title()}
      description={props.subtitle}
      identity={identity()}
      secondaryAction={props.trailing}
      pressDataSet={tracking()}
    />
  );
}
