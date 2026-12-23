import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  EntryOperation,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { FriendInvitees } from './friend-invitees';
import {
  createFrameChoices,
  FrameChoiceRow,
  type FrameChoices,
} from './game-frame-choice';
import type {
  FrameSeatChoices,
  FrameSetup,
  FrameSetupSeat,
} from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';
import { PlayFriendPersonRow } from './play-friend-person-row';

type Props = FramePlaceProps;

type SeatProps = Pick<Props, 'onChoose' | 'people'> & {
  readonly seat: FrameSetupSeat;
  readonly choices: FrameChoices;
};

type SeatOperation = Exclude<
  Extract<GameSessionInput, { side: unknown }>['operation'],
  'invite' | 'difficulty'
>;

function seatChoice(
  props: SeatProps,
  operation: SeatOperation
): () => Promise<void> {
  return () => props.onChoose({ operation, side: props.seat.side });
}

function OwnSeatRows(props: SeatProps): JSX.Element {
  const side = () => props.seat.side;
  const invitation = () => props.seat.invitation;
  return (
    <Show
      when={
        props.seat.canSit ||
        props.seat.canLeave ||
        invitation()?.canRevoke === true
      }
    >
      <Collection scope="topic" title={props.seat.sideLabel}>
        <Show when={props.seat.canSit}>
          <FrameChoiceRow
            choices={props.choices}
            id={`game-session-${side()}-claim`}
            leading={<EntryOperation operation="claimSeat" />}
            subject="account"
            title={<Trans>Sit here</Trans>}
            operation={seatChoice(props, 'claim')}
          />
        </Show>
        <Show when={invitation()?.canRevoke}>
          <FrameChoiceRow
            choices={props.choices}
            id={`game-session-${side()}-revoke`}
            title={<Trans>Revoke the invitation</Trans>}
            consequence="destructive"
            operation={seatChoice(props, 'revoke')}
          />
        </Show>
        <Show when={props.seat.canLeave}>
          <FrameChoiceRow
            choices={props.choices}
            id={`game-session-${side()}-release`}
            leading={<EntryOperation operation="leaveSeat" />}
            title={<Trans>Leave seat</Trans>}
            operation={seatChoice(props, 'release')}
          />
        </Show>
      </Collection>
    </Show>
  );
}

function InviteeRows(props: {
  readonly session: Pick<
    SeatProps & { readonly offered: FrameSeatChoices },
    'seat' | 'offered' | 'choices' | 'people' | 'onChoose'
  >;
}): JSX.Element {
  const side = () => props.session.seat.side;
  return (
    <FriendInvitees
      listed={props.session.offered.invitees ?? []}
      testId={`game-session-${side()}-search`}
    >
      {(invitee) => (
        <PlayFriendPersonRow
          choices={props.session.choices}
          id={
            invitee().disabled
              ? `game-session-${side()}-seated`
              : `game-session-${side()}-invitable`
          }
          invitee={invitee()}
          people={props.session.people}
          caption={
            invitee().disabled ? (
              <Trans>Already seated</Trans>
            ) : (
              <Trans>Invite to play {props.session.seat.sideLabel}</Trans>
            )
          }
          operation={() =>
            props.session.onChoose({
              operation: 'invite',
              side: side(),
              person: invitee().person,
            })
          }
        />
      )}
    </FriendInvitees>
  );
}

function HolderRows(
  props: SeatProps & { readonly offered: FrameSeatChoices }
): JSX.Element {
  const side = () => props.seat.side;
  const kind = () => props.seat.holder.kind;
  return (
    <Collection
      scope="topic"
      title={<Trans>Who plays {props.seat.sideLabel}</Trans>}
    >
      <Show when={!props.seat.reserved}>
        <FrameChoiceRow
          choices={props.choices}
          id={`game-session-${side()}-take`}
          leading={<EntryOperation operation="claimSeat" />}
          subject="account"
          title={<Trans>Me</Trans>}
          selected={props.seat.own && kind() === 'person'}
          operation={seatChoice(props, 'take')}
        />
        <Show when={props.offered.localPlayers}>
          <FrameChoiceRow
            choices={props.choices}
            id={`game-session-${side()}-local`}
            leading={<EntryOperation operation="localPlayer" />}
            subject="help"
            title={<Trans>A player on this device</Trans>}
            selected={kind() === 'local'}
            operation={seatChoice(props, 'local')}
          />
        </Show>
        <FrameChoiceRow
          choices={props.choices}
          id={`game-session-${side()}-open`}
          leading={<EntryOperation operation="openSeat" />}
          subject="risk"
          title={<Trans>Open seat</Trans>}
          caption={<Trans>Anyone in this space may sit</Trans>}
          selected={kind() === 'open'}
          operation={seatChoice(props, 'open')}
        />
        <FrameChoiceRow
          choices={props.choices}
          id={`game-session-${side()}-close`}
          leading={<EntryOperation operation="closeSeat" />}
          title={<Trans>Closed seat</Trans>}
          caption={<Trans>Nobody may sit until you choose</Trans>}
          selected={kind() === 'closed'}
          operation={seatChoice(props, 'close')}
        />
      </Show>
      <InviteeRows session={props} />
    </Collection>
  );
}

/** One seat's choices at a friend's table, inline on Setup. */
export function FrameSeatSection(
  props: { readonly session: Props } & {
    readonly seat: FrameSetupSeat;
    readonly onClose: () => void;
  }
): JSX.Element {
  const choices = createFrameChoices(() => props.onClose());
  return (
    <>
      <OwnSeatRows
        seat={props.seat}
        people={props.session.people}
        onChoose={props.session.onChoose}
        choices={choices}
      />
      <Show when={props.seat.choices}>
        {(offered) => (
          <HolderRows
            seat={props.seat}
            people={props.session.people}
            onChoose={props.session.onChoose}
            choices={choices}
            offered={offered()}
          />
        )}
      </Show>
    </>
  );
}

export function ViewerNotice(props: { setup: FrameSetup }): JSX.Element {
  const text = () =>
    props.setup.seats.some((seat) => seat.invitation?.mine === true)
      ? null
      : props.setup.viewerNotice;
  return (
    <Show when={text()}>
      {(notice) => (
        <Narrative purpose="explanation" testId="game-session-viewer">
          {notice()}
        </Narrative>
      )}
    </Show>
  );
}
