import { GameCommand } from '@pkgs/game-ui-client-ts/game-command';
import {
  PlayConditions,
  SetupDecision,
} from '@pkgs/game-ui-client-ts/game-subject';
import { Side } from '@pkgs/game-ui-client-ts/participants';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
import {
  SessionStatus,
  Status,
  Supplement,
} from '@pkgs/ui-semantic-client-ts/semantic-status';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Match, Show, Switch } from 'solid-js';
import {
  FrameAgreedSections,
  FramePrivateSetupSheet,
} from './game-frame-agreed-view';
import {
  FrameHolderAvatar,
  FrameHolderName,
  FramePersonName,
} from './game-frame-people';
import { FrameLobbyPage } from './game-frame-shell';
import { FrameStartView } from './game-frame-start-line-view';
import { setupTimeControl } from './game-frame-status-view';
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
      <Show when={props.seat.visiting}>
        <Status
          subject="participant"
          meaning="info"
          label={<Trans>You · guest</Trans>}
          dataSet={{ testid: `game-session-${props.seat.side}-you` }}
        />
      </Show>
    </>
  );
}

function SeatFacts(props: {
  readonly seat: FrameSetupSeat;
  readonly versus: boolean;
}): JSX.Element {
  return (
    <Section purpose="identity">
      <Section purpose="heading">
        <Show when={props.versus}>
          <Phrase purpose="metadata">
            <Trans>vs</Trans>
          </Phrase>
        </Show>
        <Side player={props.seat.participant} />
        <Phrase purpose="byline">{props.seat.sideLabel}</Phrase>
      </Section>
      <Show when={props.seat.clock}>
        {(clock) => (
          <Phrase
            purpose="annotation"
            testId={`game-session-${props.seat.side}-clock`}
          >
            · {clock().value}
          </Phrase>
        )}
      </Show>
    </Section>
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
    seat.invitation?.canAnswer === true ||
    seat.invitation?.canRevoke === true
  );
}

function SeatIdentity(props: {
  seat: FrameSetupSeat;
  session: Props;
}): JSX.Element {
  const side = () => props.seat.side;
  return (
    <Section purpose="seat">
      <Phrase purpose="participant" testId={`game-session-${side()}-person`}>
        <FrameHolderName
          holder={props.seat.holder}
          plainName={props.seat.plainName}
          people={props.session.people}
        />
      </Phrase>
      <Section purpose="heading">
        <SeatTags seat={props.seat} />
      </Section>
    </Section>
  );
}
function SeatRow(
  props: { readonly session: Props } & {
    readonly seat: FrameSetupSeat;
    readonly versus: boolean;
  }
): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const side = () => props.seat.side;
  return (
    <>
      <Entry
        behavior="open"
        whenAvailable={seatOpens(props.seat) ? () => setOpen(true) : undefined}
        identity={
          <FrameHolderAvatar
            holder={props.seat.holder}
            plainName={props.seat.plainName}
            purpose="opponent"
            setup
            people={props.session.people}
          />
        }
        title={<SeatIdentity seat={props.seat} session={props.session} />}
        description={<SeatFacts seat={props.seat} versus={props.versus} />}
        value={<SeatState seat={props.seat} />}
        valueKind="pending"
        dataSet={{
          testid: seatOpens(props.seat)
            ? `game-session-${side()}-choices`
            : `game-session-${side()}`,
        }}
      />
      <Surface
        purpose="setup"
        visible={open() && seatOpens(props.seat)}
        closeDataSet={{ testid: 'game-session-seat-close' }}
        title={props.seat.sideLabel}
        onClose={() => setOpen(false)}
      >
        <FrameSeatSection
          session={props.session}
          seat={props.seat}
          onClose={() => setOpen(false)}
        />
      </Surface>
    </>
  );
}

function OwnInvitation(
  props: { readonly session: Pick<Props, 'people'> } & {
    readonly seat: FrameSetupSeat;
  }
): JSX.Element {
  const side = () => props.seat.side;
  return (
    <Show when={props.seat.invitation?.mine ? props.seat.invitation : null}>
      {(invitation) => (
        <Alert severity="info">
          <Section purpose="workflow">
            <Narrative
              purpose="body"
              update="event"
              testId={`game-session-${side()}-invitation`}
            >
              <FramePersonName
                person={invitation().inviter}
                plainName={invitation().inviterName}
                people={props.session.people}
                player
              />{' '}
              <Trans>invites you to play {props.seat.sideLabel}.</Trans>
            </Narrative>
          </Section>
        </Alert>
      )}
    </Show>
  );
}

function InvitationAnswer(
  props: { readonly session: Pick<Props, 'onChoose'> } & {
    readonly setup: FrameSetup;
  }
): JSX.Element {
  const seat = () =>
    props.setup.seats.find(
      (each) =>
        each.invitation?.mine === true && each.invitation.canAnswer === true
    );
  return (
    <Show when={seat()}>
      {(own) => (
        <SetupDecision
          task="invitation"
          side={own().side}
          answer={(operation) =>
            props.session.onChoose({ operation, side: own().side })
          }
        />
      )}
    </Show>
  );
}

type FriendSetupProps = Props & { readonly setup: FrameSetup };

function PrivateSetupStatus(props: {
  readonly complete: boolean;
}): JSX.Element {
  return (
    <Phrase
      purpose="citation"
      update="event"
      dataSet={{ testid: 'game-session-setup-status' }}
    >
      <Show
        when={props.complete}
        fallback={
          <Trans>
            <Supplement purpose="description">
              Your private setup is{' '}
            </Supplement>
            incomplete<Supplement purpose="description">.</Supplement>
          </Trans>
        }
      >
        <Trans>
          <Supplement purpose="description">Your private setup is </Supplement>
          complete<Supplement purpose="description">.</Supplement>
        </Trans>
      </Show>
    </Phrase>
  );
}

function PrivateSetupRow(props: {
  readonly session: Pick<FriendSetupProps, 'setup'>;
  readonly onArrange: () => void;
}): JSX.Element {
  return (
    <Show when={props.session.setup.privateSetup}>
      {(own) => (
        <Collection scope="topic">
          <Entry
            behavior="open"
            topic="privateSetup"
            title={<Trans>Your private setup</Trans>}
            description={<Trans>Only you see it</Trans>}
            value={<PrivateSetupStatus complete={own().complete} />}
            run={() => props.onArrange()}
            dataSet={{ testid: 'game-session-setup-open' }}
          />
        </Collection>
      )}
    </Show>
  );
}

function seated(seats: readonly FrameSetupSeat[]): boolean {
  return seats.some((seat) => seat.own);
}

function seatedCount(seats: readonly FrameSetupSeat[]): number {
  return seats.filter((seat) => {
    const kind = seat.holder.kind;
    return kind === 'person' || kind === 'bot' || kind === 'local';
  }).length;
}

function LobbyMode(props: {
  readonly session: Pick<
    Props & { readonly setup: FrameSetup },
    'setup' | 'status' | 'title' | 'goal'
  >;
}): JSX.Element {
  return (
    <PlayConditions
      play="friends"
      phase="setup"
      name={props.session.title}
      goal={props.session.goal}
      clock={setupTimeControl(props.session.setup, props.session.status)}
    />
  );
}

function FriendTakeSeat(props: {
  readonly session: FriendSetupProps;
}): JSX.Element {
  return (
    <>
      <InvitationAnswer session={props.session} setup={props.session.setup} />
      <Show when={props.session.setup.takeSeat}>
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
    </>
  );
}

function FriendStartDock(
  props: { readonly session: FriendSetupProps } & {
    readonly onArrange: () => void;
  }
): JSX.Element {
  return (
    <FrameStartView
      start={props.session.setup.start}
      watching={
        props.session.setup.start.readiness === null &&
        props.session.setup.takeSeat === null &&
        !props.session.setup.seats.some(
          (seat) => seat.invitation?.mine === true
        )
      }
      invitedTo={
        props.session.setup.seats.find((seat) => seat.invitation?.mine === true)
          ?.sideLabel
      }
      onChoose={props.session.onChoose}
      onReady={props.session.onReady}
      offline={props.session.connection === 'needed'}
      onArrange={
        props.session.setup.privateSetup === null ? undefined : props.onArrange
      }
      seat={<FriendTakeSeat session={props.session} />}
    />
  );
}

function FriendSeatsSection(props: {
  readonly session: FriendSetupProps;
}): JSX.Element {
  return (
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
            versus={seated(props.session.setup.seats) && !seat().own}
          />
        )}
      </For>
    </Collection>
  );
}

function FriendAgreed(
  props: { readonly session: FriendSetupProps } & {
    readonly onArrange: () => void;
  }
): JSX.Element {
  return (
    <>
      <FrameAgreedSections
        options={props.session.setup.options}
        onChoose={props.session.onChoose}
      />
      <PrivateSetupRow session={props.session} onArrange={props.onArrange} />
    </>
  );
}

export function PlayFriendSetupPlace(props: {
  readonly session: FriendSetupProps;
}): JSX.Element {
  const [arranging, setArranging] = createSignal(false);
  const arrange = () => setArranging(true);
  return (
    <FrameLobbyPage
      status={props.session.status}
      error={props.session.error}
      phase={props.session.phase}
      connection={props.session.connection}
      screenId="vs-human-setup"
      dock={
        <Show when={!arranging()}>
          <FriendStartDock session={props.session} onArrange={arrange} />
        </Show>
      }
    >
      {props.session.otherGame}
      <LobbyMode session={props.session} />
      <FriendSeatsSection session={props.session} />
      <FriendAgreed session={props.session} onArrange={arrange} />
      <Show when={props.session.play.canCancel}>
        <SetupDecision
          task="cancel"
          against="friends"
          request={() => props.session.onConfirm('cancel')}
        />
      </Show>
      <For each={props.session.setup.seats}>
        {(seat) => <OwnInvitation session={props.session} seat={seat} />}
      </For>
      <ViewerNotice setup={props.session.setup} />
      <Show when={props.session.setup.privateSetup}>
        {(own) => (
          <FramePrivateSetupSheet
            session={props.session}
            own={own()}
            open={arranging()}
            onClose={() => setArranging(false)}
          />
        )}
      </Show>
    </FrameLobbyPage>
  );
}
