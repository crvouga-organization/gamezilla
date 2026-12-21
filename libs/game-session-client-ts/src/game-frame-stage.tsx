import { Playfield } from '@pkgs/game-ui-client-ts/game-activity';
import { TurnActions } from '@pkgs/game-ui-client-ts/game-command';
import { TableParticipants } from '@pkgs/game-ui-client-ts/participants';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';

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

function carriesGameInfo(seat: FramePlaySeat, setup: boolean): boolean {
  return (
    seat.stat !== null ||
    seat.clock !== null ||
    seat.state !== null ||
    seat.facts.length > 0 ||
    seat.standIn ||
    seat.reclaim ||
    (!setup && seat.committed)
  );
}

export function showPlayers(session: FramePlaceProps): boolean {
  const { near, others } = session.table;
  const opponent = others[0];
  if (session.mode !== 'vs-bot' || others.length !== 1 || !near || !opponent)
    return true;
  const setup = session.playSetup !== null && session.playSetup !== undefined;
  return (
    near.side !== session.viewerSide ||
    near.holder.kind !== 'person' ||
    opponent.holder.kind !== 'bot' ||
    carriesGameInfo(near, setup) ||
    carriesGameInfo(opponent, setup)
  );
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

export function FrameStage(props: Props): JSX.Element {
  const session = useSpaceSessionStatus();
  return (
    <Playfield
      source="session"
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
        <Show when={showPlayers(props.session)}>
          <FramePlayersView
            table={stageTable(props)}
            people={props.session.people}
            onChoose={props.session.onChoose}
            viewerSide={props.session.viewerSide}
          />
        </Show>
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
