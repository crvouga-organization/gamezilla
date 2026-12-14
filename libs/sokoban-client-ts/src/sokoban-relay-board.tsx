import {
  type RelayAction,
  type RelayRun,
  relayRows,
} from '@libs/sokoban-shared-ts/relay-room';
import {
  type Depot,
  delivered,
  type Frame,
  powered,
  readDepot,
  relayWalk,
  stepRelay,
} from '@libs/sokoban-shared-ts/relay-rules';
import type { SokobanDirection } from '@libs/sokoban-shared-ts/sokoban-types';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { RelayFloor } from '@pkgs/sokoban-board-client-ts/warehouse';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';

import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { createEffect, createMemo, createSignal } from 'solid-js';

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
  if (target === at - width) return 'up';
  if (target === at + width) return 'down';
  if (Math.floor(at / width) !== Math.floor(target / width)) return;
  if (target === at + 1) return 'right';
  if (target === at - 1) return 'left';
  return;
}

function useRelayCues(props: RelayProps, board: () => Depot) {
  const cue = useGameCuePort();

  createEffect(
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

function useRelayInput(props: RelayProps) {
  const cue = useGameCuePort();
  const seat = () =>
    props.disabled ? -1 : props.run.players.indexOf(props.identity);
  const rows = createMemo(() => relayRows(props.run).join('\n'));
  const board = createMemo(() => readDepot(rows().split('\n')));
  const [refused, setRefused] = createSignal(-1);
  const frame = () => props.run.frame;
  const count = () => delivered(board(), frame());
  const solved = () => count() === frame().boxes.length;
  function step(direction: SokobanDirection, repeated = false) {
    const index = seat();
    if ((index !== 0 && index !== 1) || solved() || (repeated && !props.repeat))
      return;
    if (!stepRelay(board(), frame(), index, direction)) {
      if (!repeated) cue.play('refused');
      setRefused(props.run.revision);
      return;
    }
    props.send({ type: 'move', direction });
  }
  const controls = { board, seat, frame, step };
  const tap = (target: number) => {
    if (props.disabled) return;
    const robot = frame().bots.indexOf(target);
    if (robot === 0 || robot === 1) {
      if (!props.run.players[robot]) props.send({ type: 'join', seat: robot });
      return;
    }
    tapFloor(props, target, { ...controls, solved }, setRefused);
  };
  useRelayCues(props, board);
  return {
    ...controls,
    tap,
    count,
    solved,
    blocked: () => refused() === props.run.revision,
  };
}

export function RelayBoard(props: RelayProps) {
  const { t } = useLingui();
  const { board, frame, step, tap, count, solved, blocked } =
    useRelayInput(props);
  return (
    <Section purpose="setup">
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
      <Narrative purpose="label" update="event">
        {solved()
          ? t`All crates delivered!`
          : blocked()
            ? t`Blocked. Check the path or wait for your partner.`
            : t`${count()} / ${frame().boxes.length} delivered · ${frame().moves} moves · ${frame().keys} keys`}
      </Narrative>
    </Section>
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
