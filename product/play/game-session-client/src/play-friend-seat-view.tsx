import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { BotDifficulty } from '@platform/turn-game-shared/game-rules';
import {
  Collection,
  Entry,
  EntryOperation,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { SetupChoice } from '@platform/ui-semantic-client/semantic-selection';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { botSeatOptions } from './bot-seat-choice';
import { FriendInvitees } from './friend-invitees';
import {
  createFrameChoices,
  FrameChoiceRow,
  type FrameChoices,
} from './game-frame-choice';
import { FrameHolderName } from './game-frame-people';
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

function moveCaption(from: string | undefined): string | undefined {
  return from === undefined ? undefined : t`You move from ${from}`;
}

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

function OwnSeatRows(
  props: SeatProps & { readonly from: string | undefined }
): JSX.Element {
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
      <Collection scope="topic">
        <Show when={props.seat.canSit}>
          <FrameChoiceRow
            choices={props.choices}
            id={`game-session-${side()}-claim`}
            leading={<EntryOperation operation="claimSeat" />}
            subject="account"
            title={<Trans>Sit here</Trans>}
            caption={moveCaption(props.from)}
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

function InviteeRows(props: { readonly session: HolderProps }): JSX.Element {
  const side = () => props.session.seat.side;
  return (
    <>
      <Show when={props.session.onShare}>
        {(share) => (
          <Entry
            behavior="open"
            title={<Trans>Share link</Trans>}
            whenAvailable={
              props.session.choices.pending() === null ? share() : undefined
            }
            dataSet={{ testid: `game-session-${side()}-share` }}
          />
        )}
      </Show>
      <Show
        when={
          !props.session.onShare ||
          props.session.offered.invitees?.some((person) => !person.disabled)
        }
      >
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
      </Show>
    </>
  );
}

type HolderProps = SeatProps & {
  readonly offered: FrameSeatChoices;
  readonly onShare?: (() => void) | undefined;
};
function holderValue(props: HolderProps) {
  const kind = props.seat.holder.kind;
  if (kind === 'person' && props.seat.own) return 'take';
  if (kind === 'bot' && props.offered.bots && props.offered.difficulty)
    return props.offered.difficulty;
  if (kind === 'closed') return 'close';
  if (kind === 'open' || (kind === 'local' && props.offered.localPlayers))
    return kind;
  return 'current';
}

function chooseHolder(
  props: HolderProps,
  operation: SeatOperation | BotDifficulty | 'current'
) {
  if (operation === 'current' || operation === holderValue(props)) return;
  if (operation === 'easy' || operation === 'medium' || operation === 'hard') {
    props.choices.choose(operation, () =>
      props.onChoose({
        operation: 'difficulty',
        side: props.seat.side,
        difficulty: operation,
      })
    );
    return;
  }
  props.choices.choose(operation, seatChoice(props, operation));
}

function HolderRows(props: HolderProps): JSX.Element {
  const id = () => `game-session-${props.seat.side}`;
  const current = () => holderValue(props);
  const title = () => t`Who plays ${props.seat.sideLabel}`;
  return (
    <>
      <Show when={!props.seat.reserved}>
        <SetupChoice
          purpose="assignment"
          label={title()}
          dataSet={{ testid: `${id()}-holder` }}
          value={current()}
          disabled={props.choices.pending() !== null}
          options={[
            ...(current() === 'current'
              ? [{ key: 'current' as const, label: props.seat.plainName }]
              : []),
            { key: 'take', label: t`Me`, testid: `${id()}-take` },
            ...(props.offered.localPlayers
              ? [
                  {
                    key: 'local' as const,
                    label: t`A player on this device`,
                    testid: `${id()}-local`,
                  },
                ]
              : []),
            { key: 'open', label: t`Open seat`, testid: `${id()}-open` },
            ...(props.offered.bots ? botSeatOptions(props.seat, true) : []),
            { key: 'close', label: t`Closed seat`, testid: `${id()}-close` },
          ]}
          change={(operation) => chooseHolder(props, operation)}
        />
      </Show>
      <Show when={props.onShare || props.offered.invitees?.length}>
        <Collection
          scope="topic"
          title={props.seat.reserved ? title() : <Trans>Invite a player</Trans>}
        >
          <InviteeRows session={props} />
        </Collection>
      </Show>
    </>
  );
}

/** Keep seat changes separate from the table and wait for confirmation before closing. */
export function FrameSeatSection(
  props: { readonly session: Props } & {
    readonly seat: FrameSetupSeat;
    readonly onClose: () => void;
    readonly onShare?: (() => void) | undefined;
  }
): JSX.Element {
  const choices = createFrameChoices(props.onClose);
  const own = () => props.session.setup?.seats.find((seat) => seat.own);
  return (
    <Surface
      purpose="groupedForm"
      visible
      title={
        <Show
          when={props.seat.holder.kind === 'person'}
          fallback={props.seat.sideLabel}
        >
          <FrameHolderName
            holder={props.seat.holder}
            plainName={props.seat.plainName}
            people={props.session.people}
          />
        </Show>
      }
      onClose={props.onClose}
      pending={choices.pending() !== null}
      closeDataSet={{ testid: 'game-session-seat-close' }}
    >
      <Section purpose="directory">
        <OwnSeatRows
          seat={props.seat}
          from={own()?.sideLabel}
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
              onShare={
                props.onShare
                  ? () => {
                      props.onClose();
                      props.onShare?.();
                    }
                  : undefined
              }
            />
          )}
        </Show>
      </Section>
    </Surface>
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
