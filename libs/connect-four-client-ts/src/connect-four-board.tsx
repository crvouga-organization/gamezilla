import {
  COLUMNS,
  type ConnectFour,
  decodeConnectFour,
  dropDisc,
  landingCell,
  ROWS,
} from '@libs/connect-four-shared-ts/connect-four';
import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@pkgs/clock-client-ts/solid';
import { FourInLine } from '@pkgs/game-board-ui-client-ts/four-in-line';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, onCleanup } from 'solid-js';
import {
  animateDrops,
  confirmDrop,
  markLastDisc,
} from './connect-four-preferences';

function lastCellOf(position: ConnectFour): number | undefined {
  const column = position.moves.at(-1);
  if (column === undefined) return undefined;
  const next = landingCell(position, column) ?? ROWS * COLUMNS + column;
  return next - COLUMNS;
}

type BoardProps = {
  position: string;
  interactive: boolean;
  syncKey?: number | undefined;
  drawToAnswer?: boolean;
  suggested?: string | null | undefined;
  testId: string;
  onDrop: (column: number) => void;
};

type PendingDrop = {
  readonly base: string;
  readonly syncKey: number | undefined;
  readonly game: ConnectFour;
};

function createOptimisticDrop(props: BoardProps, baseGame: () => ConnectFour) {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const [pending, setPending] = createSignal<PendingDrop | null>(null);
  let stop = (): void => undefined;
  onCleanup(() => stop());
  const optimistic = createMemo(() => {
    const held = pending();
    return held !== null &&
      held.base === props.position &&
      held.syncKey === props.syncKey
      ? held.game
      : null;
  });
  const game = createMemo(() => optimistic() ?? baseGame());
  const drop = (column: number): void => {
    if (!frame?.synchronizedWithPaint || timers === undefined) {
      props.onDrop(column);
      return;
    }
    const next = dropDisc(game(), column);
    if (next === null) {
      props.onDrop(column);
      return;
    }
    const base = props.position;
    const syncKey = props.syncKey;
    setPending({ base, syncKey, game: next });
    stop();
    stop = afterPaint(frame, timers, () => {
      stop = () => undefined;
      if (props.position !== base || props.syncKey !== syncKey) return;
      props.onDrop(column);
    });
  };
  return { optimistic, game, drop };
}

export function ConnectFourBoard(props: BoardProps): JSX.Element {
  const cues = useGameCuePort();
  const confirming = confirmDrop.use();
  const recent = markLastDisc.use();
  const follow = animateDrops.use();
  const baseGame = createMemo(() => decodeConnectFour(props.position));
  const { optimistic, game, drop } = createOptimisticDrop(props, baseGame);
  const latest = createMemo(() => lastCellOf(game()));
  const control = createMemo(() =>
    props.interactive && optimistic() === null && game().result === 0
      ? {
          kind: confirming() ? ('confirm' as const) : ('play' as const),
          commit: (column: number) => {
            cues.feel?.('drop');
            drop(column);
          },
          drawOffered: props.drawToAnswer === true,
        }
      : { kind: 'observe' as const }
  );
  return (
    <FourInLine
      testId={props.testId}
      game={game()}
      revision={props.position}
      latest={latest()}
      control={control()}
      preferences={{ lastDisc: recent(), followDrops: follow() }}
      suggested={props.suggested}
      onAim={() => cues.feel?.('select')}
      onRefuseDrop={() => cues.play('refused')}
    />
  );
}
