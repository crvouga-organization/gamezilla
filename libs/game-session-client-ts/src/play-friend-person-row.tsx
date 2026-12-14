import { EntryOperation } from '@pkgs/ui-semantic-client-ts/semantic-collection';

import type { JSX } from '@solidjs/web';
import { FrameChoiceRow, type FrameChoices } from './game-frame-choice';
import { FramePersonAvatar, FramePersonName } from './game-frame-people';
import type { FrameInvitee, FramePeople } from './game-frame-view-types';

/**
 * One person of the space to play, as Play a Friend lists them: their
 * picture and name, what a press does in words, and the invitation it
 * sends marked at the row's end. Someone already seated only reads.
 */
export function PlayFriendPersonRow(props: {
  readonly choices: FrameChoices;
  /** The row's handle; the person tells it from the other rows. */
  readonly id: string;
  readonly invitee: FrameInvitee;
  readonly caption: JSX.Element;
  readonly people?: FramePeople | undefined;
  readonly operation: () => Promise<void>;
}): JSX.Element {
  return (
    <FrameChoiceRow
      choices={props.choices}
      id={props.id}
      choice={props.invitee.person}
      leading={
        <FramePersonAvatar
          person={props.invitee.person}
          plainName={props.invitee.plainName}
          purpose="opponent"
          people={props.people}
        />
      }
      title={
        <FramePersonName
          person={props.invitee.person}
          plainName={props.invitee.plainName}
          people={props.people}
        />
      }
      caption={props.caption}
      mark={
        props.invitee.disabled ? undefined : (
          <EntryOperation operation="invite" />
        )
      }
      disabled={props.invitee.disabled}
      operation={props.operation}
    />
  );
}
