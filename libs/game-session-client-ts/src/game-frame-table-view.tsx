import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import { GameCommand } from '@pkgs/game-ui-client-ts/game-command';
import {
  Player,
  Players,
  TableParticipant,
  TimeLeft,
} from '@pkgs/game-ui-client-ts/participants';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { FrameHolderAvatar, FrameHolderName } from './game-frame-people';
import {
  ChipSeatTags,
  OwnSeatMark,
  PlaySeatTags,
} from './game-frame-seat-tags';
import type {
  FramePeople,
  FramePlaySeat,
  FrameTable,
} from './game-frame-view-types';

type Choose = (input: GameSessionInput) => Promise<void>;

function SeatTime(props: { seat: FramePlaySeat }) {
  return (
    <Show when={props.seat.clock}>
      {(clock) => (
        <TimeLeft
          scope="session"
          side={props.seat.side}
          name={props.seat.sideLabel}
          remaining={clock().value}
          running={clock().active}
        />
      )}
    </Show>
  );
}

function SeatReclaim(props: {
  readonly seat: FramePlaySeat;
  readonly onChoose: Choose;
}): JSX.Element {
  return (
    <Show when={props.seat.reclaim}>
      <GameCommand
        intent="reclaim"
        label={<Trans>Take back my side</Trans>}
        dataSet={{ testid: 'game-session-reclaim' }}
        run={() => props.onChoose({ operation: 'reclaim' })}
      />
    </Show>
  );
}

/**
 * One seat in the list of players. The viewer's own (`own`) says "You" after
 * its name and marks its place as the seat nearest them.
 */
export function FrameSeatChipView(props: {
  readonly seat: FramePlaySeat;
  readonly people?: FramePeople | undefined;
  /** The person's own seat, in a list of every player: tagged `You`. */
  readonly own?: boolean | undefined;
  readonly near?: boolean | undefined;
}): JSX.Element {
  return (
    <Player
      scope="session"
      side={props.seat.side}
      nearest={props.own === true || props.near === true}
      name={props.seat.plainName}
      identification={
        <Phrase
          purpose="citation"
          testId={`game-session-${props.seat.side}-person`}
        >
          <FrameHolderName
            holder={props.seat.holder}
            plainName={props.seat.plainName}
            people={props.people}
          />
        </Phrase>
      }
      portrait={
        <FrameHolderAvatar
          holder={props.seat.holder}
          plainName={props.seat.plainName}
          purpose="seat"
          people={props.people}
        />
      }
      relationship={
        <Show when={props.own === true}>
          <OwnSeatMark />
        </Show>
      }
      identity={props.seat.participant}
      sideName={props.seat.sideLabel}
      facts={<ChipSeatTags seat={props.seat} own={props.own === true} />}
      time={<SeatTime seat={props.seat} />}
      score={props.seat.stat}
      scoreGlance
      participation={props.seat.state}
      deciding={props.seat.deciding}
      inspect={props.seat.onPress}
    />
  );
}

type TableProps = {
  readonly table: FrameTable;
  readonly people?: FramePeople | undefined;
  readonly onChoose: Choose;
  /** The viewer's own seat; `null` while watching. */
  readonly viewerSide?: string | null | undefined;
};

/**
 * Everyone at the table as one list, the seat nearest the person first;
 * nothing at a solo table. A person whose seat a bot is holding takes it
 * back from here.
 */
export function FramePlayersView(props: TableProps): JSX.Element {
  return (
    <Show when={props.table.near}>
      {(near) => (
        <>
          <Show
            when={
              near().clock &&
              (near().choosing ||
                props.table.others.some((seat) => seat.choosing))
            }
          >
            <Status
              meaning="neutral"
              label={<Trans>Clocks paused</Trans>}
              dataSet={{ testid: 'game-session-clocks-paused' }}
            />
          </Show>
          <Show when={props.table.shape !== 'board'}>
            <Players scope="session">
              <FrameSeatChipView
                seat={near()}
                people={props.people}
                near
                own={props.viewerSide === near().side}
              />
              <For keyed={false} each={props.table.others}>
                {(seat) => (
                  <FrameSeatChipView seat={seat()} people={props.people} />
                )}
              </For>
            </Players>
          </Show>
          <SeatReclaim seat={near()} onChoose={props.onChoose} />
        </>
      )}
    </Show>
  );
}

function BoardSeatFacts(props: { seat: FramePlaySeat }): JSX.Element {
  return (
    <>
      <SeatTime seat={props.seat} />
      <Show when={!props.seat.standIn && props.seat.state}>
        {(state) => (
          <Status
            meaning={state().kind === 'out' ? 'neutral' : 'warning'}
            label={state().label}
            dataSet={{
              testid: `game-session-${props.seat.side}-${state().kind === 'out' ? 'out' : 'away'}`,
            }}
          />
        )}
      </Show>
      <PlaySeatTags seat={{ ...props.seat, choosing: false }} />
    </>
  );
}

/**
 * One player at their place at a table the board draws itself: their
 * avatar and name, `You` for the person's own, a stand-in or a secret
 * choice made, and the game's own facts (the seat's name). Whether the seat
 * still chooses, and whose turn it is, the table itself says.
 */
export function FrameBoardSeatView(
  props: Omit<TableProps, 'onChoose'> & { readonly side: string }
): JSX.Element {
  const seat = (): FramePlaySeat | null =>
    [props.table.near, ...props.table.others].find(
      (each) => each?.side === props.side
    ) ?? null;
  const own = (): boolean =>
    props.viewerSide !== null &&
    props.viewerSide !== undefined &&
    props.side === props.viewerSide;
  return (
    <Show when={seat()}>
      {(shown) => (
        <TableParticipant
          side={shown().side}
          nearest={shown().side === props.table.near?.side}
          identification={
            <Phrase
              purpose="citation"
              testId={`game-session-${shown().side}-person`}
            >
              <FrameHolderName
                holder={shown().holder}
                plainName={shown().plainName}
                people={props.people}
              />
            </Phrase>
          }
          portrait={
            <FrameHolderAvatar
              holder={shown().holder}
              plainName={shown().plainName}
              purpose="seat"
              people={props.people}
            />
          }
          relationship={
            <Show when={own()}>
              <OwnSeatMark />
            </Show>
          }
          facts={<BoardSeatFacts seat={shown()} />}
          inspect={shown().onPress}
        />
      )}
    </Show>
  );
}
