import { assert } from '@platform/assert-shared/singleton';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { RelayFloor } from '@product/sokoban-board-client/warehouse';
import {
  type RelayAction,
  type RelayRun,
  relayRows,
} from '@product/sokoban-shared/relay-room';
import {
  type Depot,
  delivered,
  type Frame,
  powered,
  readDepot,
  relayWalk,
  stepRelay,
} from '@product/sokoban-shared/relay-rules';
import type { SokobanDirection } from '@product/sokoban-shared/sokoban-types';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';

import { createMemo } from 'solid-js';

export type Controls = { repeat: boolean; tap: boolean };
export type RelayProps = Controls & {
  run: RelayRun;
  identity: string;
  disabled: boolean;
  send: (action: RelayAction) => void;
};

function nearby(
  at: number,
  target: number,
  width: number
): SokobanDirection | undefined {
  assert.positiveInteger(
    width,
    'sokoban relay board width must be a positive integer'
  );
  if (target === at - width) return 'up';
  if (target === at + width) return 'down';
  if (Math.floor(at / width) !== Math.floor(target / width)) return;
  if (target === at + 1) return 'right';
  if (target === at - 1) return 'left';
  return;
}

function useRelayCues(props: RelayProps, board: () => Depot) {
  const cue = useGameCuePort();

  createSteadyEffect(
    () => ({ run: props.run, identity: props.identity, depot: board() }),
    ({ run, identity, depot }, prior) => {
      if (identity !== prior?.identity) return;
      const previous = prior.run;
      if (
        run.level === previous.level &&
        run.frame.moves > previous.frame.moves
      ) {
        const home =
          delivered(depot, previous.frame) < delivered(depot, run.frame);
        cue.play(
          delivered(depot, run.frame) === run.frame.boxes.length
            ? 'puzzle-solved'
            : home
              ? 'crate-home'
              : run.frame.pushes > previous.frame.pushes
                ? 'push'
                : 'move'
        );
      }
    }
  );
}

function activeSeat(run: RelayRun, identity: string) {
  const seat = run.players.indexOf(identity);
  const turn = run.frame.turn;
  return turn === undefined || seat === turn ? seat : -1;
}

function useRelayInput(
  props: RelayProps & { onBlocked: (revision: number) => void }
) {
  const cue = useGameCuePort();
  const seat = () =>
    props.disabled ? -1 : activeSeat(props.run, props.identity);
  const rows = createMemo(() => relayRows(props.run).join('\n'));
  const board = createMemo(() => readDepot(rows().split('\n')));
  const setRefused = (revision: number) => props.onBlocked(revision);
  const frame = () => props.run.frame;
  const count = () => delivered(board(), frame());
  const solved = () => count() === frame().boxes.length;
  const waiting = () =>
    !props.disabled &&
    !solved() &&
    props.run.players.includes(props.identity) &&
    seat() < 0;
  function step(direction: SokobanDirection, repeated = false) {
    const index = seat();
    if (waiting() && !repeated) cue.play('refused');
    if ((index !== 0 && index !== 1) || solved() || (repeated && !props.repeat))
      return;
    if (!stepRelay(board(), frame(), index, direction)) {
      if (!repeated) cue.play('refused');
      setRefused(props.run.revision);
      return;
    }
    props.send({ type: 'move', direction });
  }
  const refuseTap = (revision: number) => {
    cue.play('refused');
    setRefused(revision);
  };
  const controls = { board, seat, frame, step };
  const tap = (target: number) => {
    if (props.disabled) return;
    const robot = frame().bots.indexOf(target);
    if (robot === 0 || robot === 1) {
      if (!props.run.players[robot]) props.send({ type: 'join', seat: robot });
      return;
    }
    tapFloor(props, target, { ...controls, solved }, refuseTap);
  };
  useRelayCues(props, board);
  return {
    ...controls,
    tap,
    solved,
  };
}

/** Solve one Sokoban room as a pair, each person walking their own mover. */
export function RelayBoard(
  props: RelayProps & { onBlocked: (revision: number) => void }
) {
  const { board, frame, step, tap, solved } = useRelayInput(props);
  return (
    <RelayFloor
      board={board()}
      frame={frame()}
      players={props.run.players}
      identity={props.identity}
      revision={props.run.revision}
      powered={powered(board(), frame())}
      disabled={props.disabled}
      solved={solved()}
      walkEnabled={props.tap}
      onDirection={step}
      onSquare={tap}
    />
  );
}

function tapFloor(
  props: RelayProps,
  target: number,
  controls: {
    seat: () => number;
    frame: () => Frame;
    board: () => Depot;
    step: (dir: SokobanDirection) => void;
    solved: () => boolean;
  },
  refuse: (revision: number) => void
) {
  const { seat, frame, board, step, solved } = controls;
  if (!props.tap || solved()) return;
  const index = seat();
  if (index !== 0 && index !== 1) return;
  const direction = nearby(frame().bots[index], target, board().width);
  if (direction) {
    step(direction);
    return;
  }
  if (relayWalk(board(), frame(), index, target))
    props.send({ type: 'walk', target });
  else refuse(props.run.revision);
}
