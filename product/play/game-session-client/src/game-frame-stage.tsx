import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { Playfield } from '@product/game-ui-client/game-activity';
import { TurnActions } from '@product/game-ui-client/game-command';
import { TableParticipants } from '@product/game-ui-client/participants';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { FrameErrorView } from './game-frame-status-view';
import { FrameBoardSeatView, FramePlayersView } from './game-frame-table-view';
import type { FramePlaySeat, FrameTable } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';

type Props = {
  readonly session: FramePlaceProps;
  readonly view: 'stage' | 'moves' | 'result';
};

function stageTable(props: Props): FrameTable {
  const table = props.session.table;
  const still = (seat: FramePlaySeat): FramePlaySeat =>
    seat.deciding ? { ...seat, deciding: false } : seat;
  if (!props.session.stopped && props.view !== 'moves') return table;
  return {
    ...table,
    near: table.near === null ? null : still(table.near),
    others: table.others.map(still),
  };
}

function FrameBoard(props: Props): JSX.Element {
  return (
    <Show
      when={props.session.table.shape === 'board'}
      fallback={props.session.board}
    >
      <TableParticipants
        seat={(side) => ({
          get name() {
            const table = stageTable(props);
            const seat = [table.near, ...table.others].find(
              (player) => player?.side === side
            );
            return seat?.plainName ?? null;
          },
          content: (
            <FrameBoardSeatView
              table={stageTable(props)}
              people={props.session.people}
              viewerSide={props.session.viewerSide}
              side={side}
            />
          ),
        })}
      >
        {props.session.board}
      </TableParticipants>
    </Show>
  );
}

function openingRound(props: Props) {
  return props.view === 'stage' &&
    !props.session.stopped &&
    props.session.boardState?.roundId &&
    props.session.boardState.ply === 0 &&
    props.session.table.others.length > 0
    ? {
        id: props.session.boardState.roundId,
        names: [
          props.session.table.near,
          ...props.session.table.others,
        ].flatMap((seat) => (seat ? [seat.plainName] : [])),
      }
    : undefined;
}

export function FrameStage(props: Props): JSX.Element {
  const session = useSpaceSessionStatus();
  return (
    <Playfield
      source="session"
      versus={openingRound(props)}
      preparation={
        props.view === 'stage' && props.session.playSetup?.showBoard
          ? props.session.setupBoard
          : undefined
      }
      participants={
        props.session.table.others.length +
        Number(props.session.table.near !== null)
      }
      field={props.session.playfield}
      state={props.session.boardState}
      players={
        <FramePlayersView
          table={stageTable(props)}
          people={props.session.people}
          onChoose={props.session.onChoose}
          viewerSide={props.session.viewerSide}
        />
      }
      feedback={
        <Show when={props.view === 'stage' ? props.session.error : ''}>
          {(reason) => <FrameErrorView text={reason()} line />}
        </Show>
      }
      operations={
        <Show when={!session?.readOnly && props.view === 'stage'}>
          <Show
            when={
              !(props.session.stopped && props.session.onReopen !== undefined)
            }
          >
            <TurnActions
              scope="board"
              operations={props.session.play.boardActions}
            />
          </Show>
        </Show>
      }
    >
      <FrameBoard session={props.session} view={props.view} />
    </Playfield>
  );
}
