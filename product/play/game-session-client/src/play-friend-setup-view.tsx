import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import {
  SessionStatus,
  Status,
} from '@platform/ui-semantic-client/semantic-status';
import { GameCommand } from '@product/game-ui-client/game-command';
import {
  PreparationStep,
  SetupSeatDetails,
  SetupSeatIdentity,
} from '@product/game-ui-client/game-menu-screen';
import { SetupDecision } from '@product/game-ui-client/game-subject';
import { Side } from '@product/game-ui-client/participants';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createUniqueId,
  For,
  Match,
  Show,
  Switch,
} from 'solid-js';
import {
  FrameHolderAvatar,
  FrameHolderName,
  FramePersonName,
} from './game-frame-people';
import { FrameStartView } from './game-frame-start-line-view';
import type { FrameSetup, FrameSetupSeat } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';
import { FrameSeatSection, ViewerNotice } from './play-friend-seat-view';

type Props = FramePlaceProps;

function showsReadiness(seat: FrameSetupSeat): boolean {
  const kind = seat.holder.kind;
  return kind === 'person' || kind === 'local';
}

function SeatTags(props: { readonly seat: FrameSetupSeat }): JSX.Element {
  return (
    <>
      <Show when={props.seat.host}>
        <SessionStatus
          state="host"
          dataSet={{ testid: `game-session-${props.seat.side}-host` }}
        />
      </Show>
      <Show when={props.seat.own}>
        <Status
          subject="participant"
          meaning="info"
          label={<Trans>You</Trans>}
          dataSet={{ testid: `game-session-${props.seat.side}-you` }}
        />
      </Show>
    </>
  );
}

function seatsHaveOwnTimes(seats: readonly FrameSetupSeat[]): boolean {
  return new Set(seats.map((seat) => seat.clock?.value)).size > 1;
}

function SeatFacts(props: {
  readonly seat: FrameSetupSeat;
  readonly ownTime: boolean;
}): JSX.Element {
  return (
    <SetupSeatDetails
      side={<Side player={props.seat.participant} />}
      label={props.seat.sideLabel}
    >
      <Show when={props.ownTime ? props.seat.clock : null}>
        {(clock) => (
          <Phrase
            purpose="measurement"
            testId={`game-session-${props.seat.side}-clock`}
          >
            {clock().value}
          </Phrase>
        )}
      </Show>
      <SeatState seat={props.seat} />
    </SetupSeatDetails>
  );
}

function SeatState(props: { readonly seat: FrameSetupSeat }): JSX.Element {
  const kind = () => props.seat.holder.kind;
  return (
    <Switch>
      <Match when={showsReadiness(props.seat) && props.seat.ready}>
        <Status
          subject="progress"
          meaning="success"
          label={<Trans>Ready</Trans>}
        />
      </Match>
      <Match when={showsReadiness(props.seat)}>
        <Status meaning="neutral" label={<Trans>Not ready</Trans>} />
      </Match>
      <Match when={kind() === 'invitation'}>
        <Status
          meaning="warning"
          label={<Trans>Invited</Trans>}
          dataSet={{ testid: `game-session-${props.seat.side}-invited` }}
        />
      </Match>
      <Match when={kind() === 'open' && props.seat.reserved}>
        <Status meaning="neutral" label={<Trans>Reserved</Trans>} />
      </Match>
      <Match when={kind() === 'open'}>
        <Status meaning="available" label={<Trans>Open</Trans>} />
      </Match>
      <Match when={kind() === 'bot'}>
        <Status meaning="neutral" label={<Trans>Bot</Trans>} />
      </Match>
    </Switch>
  );
}

function seatOpens(seat: FrameSetupSeat): boolean {
  return (
    seat.choices !== null ||
    seat.canSit ||
    seat.canLeave ||
    seat.invitation?.canRevoke === true
  );
}

function seatSharing(session: Props, seat: FrameSetupSeat) {
  if (seat.reserved || seat.holder.kind !== 'open' || !seat.choices?.invitees)
    return undefined;
  return session.phase === 'none' || session.play.canCancel
    ? session.onShare
    : undefined;
}

function SeatIdentity(props: {
  seat: FrameSetupSeat;
  session: Props;
}): JSX.Element {
  const side = () => props.seat.side;
  return (
    <SetupSeatIdentity
      name={
        <Phrase purpose="name" testId={`game-session-${side()}-person`}>
          <Switch
            fallback={
              <FrameHolderName
                holder={props.seat.holder}
                plainName={props.seat.plainName}
                people={props.session.people}
              />
            }
          >
            <Match
              when={props.seat.reserved && props.seat.holder.kind === 'open'}
            >
              <Show
                when={props.seat.canSit}
                fallback={<Trans>Tournament seat</Trans>}
              >
                <Trans>Your tournament seat</Trans>
              </Show>
            </Match>
            <Match when={seatSharing(props.session, props.seat)}>
              <Trans>Invite a friend</Trans>
            </Match>
          </Switch>
        </Phrase>
      }
    >
      <SeatTags seat={props.seat} />
    </SetupSeatIdentity>
  );
}
function SeatRow(
  props: { readonly session: Props } & {
    readonly seat: FrameSetupSeat;
    readonly onOpen: () => void;
  }
): JSX.Element {
  const editable = () => seatOpens(props.seat);
  return (
    <Entry
      subject="seat"
      behavior="open"
      whenAvailable={editable() ? props.onOpen : undefined}
      identity={
        <FrameHolderAvatar
          holder={props.seat.holder}
          plainName={props.seat.plainName}
          purpose="player"
          setup
          people={props.session.people}
        />
      }
      title={<SeatIdentity seat={props.seat} session={props.session} />}
      description={
        <SeatFacts
          seat={props.seat}
          ownTime={seatsHaveOwnTimes(props.session.setup?.seats ?? [])}
        />
      }
      dataSet={{
        testid: `game-session-${props.seat.side}${editable() ? '-choices' : ''}`,
      }}
    />
  );
}

function OwnInvitation(props: {
  readonly session: Pick<Props, 'people'>;
  readonly seat: FrameSetupSeat;
  readonly id?: string;
}): JSX.Element {
  return (
    <Show when={props.seat.invitation?.mine ? props.seat.invitation : null}>
      {(invitation) => (
        <Narrative
          purpose="body"
          update="event"
          id={props.id}
          testId={`game-session-${props.seat.side}-invitation`}
        >
          <FramePersonName
            person={invitation().inviter}
            plainName={invitation().inviterName}
            people={props.session.people}
            player
          />{' '}
          <Trans>invites you to play {props.seat.sideLabel}.</Trans>
        </Narrative>
      )}
    </Show>
  );
}

function InvitationAnswer(props: {
  readonly session: FriendSetupProps;
  readonly seat: FrameSetupSeat;
}): JSX.Element {
  const id = createUniqueId();
  return (
    <PreparationStep
      task="start"
      progress={
        <OwnInvitation session={props.session} seat={props.seat} id={id} />
      }
    >
      <SetupDecision
        task="invitation"
        side={props.seat.side}
        describedBy={id}
        answer={(operation) =>
          props.session.onChoose({ operation, side: props.seat.side })
        }
      />
    </PreparationStep>
  );
}

function DeclinedInvitations(props: {
  readonly session: Props & { readonly setup: FrameSetup };
}): JSX.Element {
  return (
    <For
      each={props.session.setup.declined ?? []}
      keyed={(each) => each.person}
    >
      {(declined) => (
        <Alert severity="info">
          <Narrative
            purpose="body"
            update="event"
            testId="game-session-declined"
          >
            <FramePersonName
              person={declined().person}
              plainName={declined().plainName}
              people={props.session.people}
              player
            />{' '}
            <Trans>declined your invitation. The seat is open again.</Trans>
          </Narrative>
        </Alert>
      )}
    </For>
  );
}

type FriendSetupProps = Props & { readonly setup: FrameSetup };

export type SeatSheet = {
  readonly side: Accessor<GameSide | null>;
  readonly open: (side: GameSide | null) => void;
};

function seatedCount(seats: readonly FrameSetupSeat[]): number {
  return seats.filter((seat) => {
    const kind = seat.holder.kind;
    return kind === 'person' || kind === 'bot' || kind === 'local';
  }).length;
}

function FriendTakeSeat(props: {
  readonly session: FriendSetupProps;
  readonly invited: boolean;
}): JSX.Element {
  return (
    <Show when={!props.invited && props.session.setup.takeSeat}>
      {(side) => (
        <GameCommand
          intent="join-seat"
          label={<Trans>Take a seat</Trans>}
          dataSet={{ testid: 'game-session-take-seat' }}
          run={() =>
            props.session.onChoose({ operation: 'claim', side: side() })
          }
        />
      )}
    </Show>
  );
}

export function FriendStartDock(props: {
  readonly session: FriendSetupProps;
}): JSX.Element {
  const invited = () =>
    props.session.setup.seats.find((seat) => seat.invitation?.mine);
  return (
    <Show
      when={invited()?.invitation?.canAnswer ? invited() : null}
      fallback={
        <FriendStartControls session={props.session} invited={!!invited()} />
      }
    >
      {(seat) => <InvitationAnswer session={props.session} seat={seat()} />}
    </Show>
  );
}

function FriendStartControls(props: {
  readonly session: FriendSetupProps;
  readonly invited: boolean;
}): JSX.Element {
  const setup = () => props.session.setup;
  const invite = () =>
    props.session.play.canCancel &&
    setup().start.reason?.kind === 'open-seats' &&
    setup().seats.some(
      (seat) => !seat.reserved && seat.holder.kind === 'open'
    ) &&
    !props.invited
      ? props.session.onShare
      : undefined;
  return (
    <FrameStartView
      start={invite() ? { ...setup().start, canStart: false } : setup().start}
      watching={
        setup().start.reason?.kind !== 'arena-expired' &&
        !setup().start.canStart &&
        setup().start.readiness === null &&
        setup().takeSeat === null &&
        !props.invited
      }
      onChoose={props.session.onChoose}
      onReady={props.session.onReady}
      onStart={props.session.onStartTable}
      offline={props.session.connection === 'needed'}
      inviting={invite() !== undefined}
      seat={
        <Show
          when={invite()}
          fallback={
            <FriendTakeSeat session={props.session} invited={props.invited} />
          }
        >
          {(share) => (
            <Action
              purpose="primary"
              scope="lobby"
              label={<Trans>Invite a friend</Trans>}
              run={() => share()()}
              dataSet={{ testid: 'game-session-share-table' }}
            />
          )}
        </Show>
      }
    />
  );
}

function FriendSeatsSection(props: {
  readonly session: FriendSetupProps;
  readonly sheet: SeatSheet;
}): JSX.Element {
  const openSide = () => props.sheet.side();
  const setOpenSide = (side: GameSide | null) => props.sheet.open(side);
  const openSeat = () => {
    const side = openSide();
    if (side === null) return null;
    const seat = props.session.setup.seats.find((each) => each.side === side);
    return seat && seatOpens(seat) ? seat : null;
  };
  createSteadyEffect(
    () => openSide() !== null && openSeat() === null,
    (stale) => {
      if (stale) setOpenSide(null);
    }
  );
  return (
    <>
      <Collection
        scope="topic"
        title={
          <Trans>
            Players · {seatedCount(props.session.setup.seats)} of{' '}
            {props.session.setup.seats.length}
          </Trans>
        }
        dataSet={{ testid: 'game-session-setup-seats' }}
      >
        <For keyed={false} each={props.session.setup.seats}>
          {(seat) => (
            <SeatRow
              session={props.session}
              seat={seat()}
              onOpen={() => setOpenSide(seat().side)}
            />
          )}
        </For>
      </Collection>
      <Show when={openSeat()}>
        {(seat) => (
          <FrameSeatSection
            session={props.session}
            seat={seat()}
            onShare={seatSharing(props.session, seat())}
            onClose={() => setOpenSide(null)}
          />
        )}
      </Show>
    </>
  );
}

export function PlayFriendSetupPlace(props: {
  readonly session: FriendSetupProps;
  readonly sheet: SeatSheet;
}): JSX.Element {
  return (
    <>
      <Show when={props.session.setup.seats.length > 0}>
        <FriendSeatsSection session={props.session} sheet={props.sheet} />
      </Show>
      <DeclinedInvitations session={props.session} />
      <For each={props.session.setup.seats}>
        {(seat) => (
          <Show when={seat.invitation?.mine && !seat.invitation.canAnswer}>
            <Alert severity="info">
              <Section purpose="workflow">
                <OwnInvitation session={props.session} seat={seat} />
              </Section>
            </Alert>
          </Show>
        )}
      </For>
      <ViewerNotice setup={props.session.setup} />
    </>
  );
}
