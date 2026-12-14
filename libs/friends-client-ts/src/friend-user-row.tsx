import type { FriendProfile } from '@libs/friends-shared-ts/friends-types';
import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import {
  usernameLabel,
  usernameText,
} from '@libs/moderation-shared-ts/display';
import type { AppModeration } from '@libs/moderation-shared-ts/policy';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Activate } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { MatchedParticipant } from '@pkgs/ui-semantic-client-ts/semantic-profile';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';

import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { FriendProfileAvatar } from './friend-profile-avatar';

export type FriendUserRowProps = {
  readonly profile: FriendProfile;
  readonly onPress?: (() => void) | undefined;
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

function FriendUserRowIdentity(props: {
  readonly profile: FriendProfile;
  readonly highlight?: string | undefined;
  readonly subtitle?: JSX.Element;
}): JSX.Element {
  const moderation = useModeration();
  const label = createMemo(() => profileLabel(moderation(), props.profile));
  return (
    <>
      <FriendProfileAvatar
        profile={props.profile}
        name={label()}
        purpose="directory"
      />
      <Section purpose="details">
        <MatchedParticipant label={label()} query={props.highlight} />
        <Show when={props.subtitle !== undefined}>{props.subtitle}</Show>
      </Section>
    </>
  );
}

export function FriendUserRow(props: FriendUserRowProps): JSX.Element {
  const moderation = useModeration();
  const shownName = createMemo(() =>
    usernameText(moderation(), props.profile.username, props.profile.userId)
  );
  const rowTestID = createMemo(() =>
    props.friendsListHandle === true && shownName().length > 0
      ? Handles.friendsListRow(shownName())
      : props.pressTestID
  );

  const trailing = () => (
    <Show when={props.trailing !== undefined}>
      <Section purpose="unit">{props.trailing}</Section>
    </Show>
  );

  return (
    <Show
      when={props.onPress}
      fallback={
        <Section purpose="member" testId={rowTestID()}>
          <FriendUserRowIdentity
            profile={props.profile}
            highlight={props.highlight}
            subtitle={props.subtitle}
          />
          {trailing()}
        </Section>
      }
    >
      {(onPress) => (
        <Section purpose="member">
          <Activate
            intent="visit-person"
            run={() => onPress()()}
            testId={rowTestID()}
          >
            <FriendUserRowIdentity
              profile={props.profile}
              highlight={props.highlight}
              subtitle={props.subtitle}
            />
          </Activate>
          {trailing()}
        </Section>
      )}
    </Show>
  );
}
