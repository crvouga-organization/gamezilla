import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { createSteadySignal } from '@platform/clock-client/steady';
import {
  type ConnectFour,
  decodeConnectFour,
  landingCell,
  playStep,
} from '@product/connect-four-shared/connect-four';
import { poppableColumns } from '@product/connect-four-shared/connect-four-variants';
import type { DiscFocusRequest } from '@product/game-board-ui-client/disc-drop-board';
import { FourInLine } from '@product/game-board-ui-client/four-in-line';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import type { JSX } from '@solidjs/web';
import { createMemo, onCleanup, untrack } from 'solid-js';
import {
  animateDrops,
  confirmDrop,
  markLastDisc,
} from './connect-four-preferences';

function lastCellOf(position: ConnectFour): number | undefined {
  if (position.roundMoves === 0) return undefined;
  const latest = position.steps.at(-1);
  if (latest === undefined) return undefined;
  if (latest.kind === 'pop')
    return (position.board[latest.column] ?? 0) !== 0
      ? latest.column
      : undefined;
  const next =
    landingCell(position, latest.column) ??
    position.rows * position.columns + latest.column;
  return next - position.columns;
}

type BoardProps = {
  position: string;
  interactive: boolean;
  focusRequest?: DiscFocusRequest | undefined;
  syncKey?: number | undefined;
  drawToAnswer?: boolean;
  popMode?: boolean | undefined;
  suggested?: string | null | undefined;
  testId: string;
  onDrop: (column: number, pop: boolean) => void;
};

function createOptimisticDrop(props: BoardProps, baseGame: () => ConnectFour) {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const [optimistic, setPending] = createSteadySignal(
    () => [props.position, props.syncKey, props.interactive],
    (): ConnectFour | null => null
  );
  let stop = (): void => undefined;
  onCleanup(() => stop());
  const game = createMemo(() => optimistic() ?? baseGame());
  const drop = (column: number, pop: boolean): void => {
    if (!frame?.synchronizedWithPaint || timers === undefined) {
      props.onDrop(column, pop);
      return;
    }
    const next = playStep(game(), {
      kind: pop ? 'pop' : 'drop',
      column,
    });
    if (next === null) {
      props.onDrop(column, pop);
      return;
    }
    setPending(next);
    stop();
    stop = afterPaint(frame, timers, () => {
      stop = () => undefined;
      if (untrack(optimistic) === next) props.onDrop(column, pop);
    });
  };
  return { optimistic, game, drop };
}

export function ConnectFourBoard(props: BoardProps): JSX.Element {
  const cues = useGameCuePort();
  const confirming = confirmDrop.use();
  const recent = markLastDisc.use();
  const follow = animateDrops.use();
  const position = createMemo(() => props.position);
  const baseGame = createMemo(() => decodeConnectFour(position()));
  const { optimistic, game, drop } = createOptimisticDrop(props, baseGame);
  const latest = createMemo(() => lastCellOf(game()));
  const poppable = createMemo(() => poppableColumns(game()));
  const popActive = () => props.popMode === true && poppable().length > 0;
  const control = createMemo(() =>
    props.interactive && optimistic() === null && game().result === 0
      ? {
          kind: confirming() ? ('confirm' as const) : ('play' as const),
          commit: (column: number) => {
            const pop = popActive();
            cues.feel?.(pop ? 'push' : 'drop');
            drop(column, pop);
          },
          drawOffered: props.drawToAnswer === true,
        }
      : { kind: 'observe' as const }
  );
  return (
    <FourInLine
      testId={props.testId}
      focusRequest={props.focusRequest}
      game={game()}
      revision={`${props.position}:${props.syncKey ?? ''}:${popActive()}`}
      latest={latest()}
      popMode={popActive()}
      poppableColumns={poppable()}
      control={control()}
      preferences={{ lastDisc: recent(), followDrops: follow() }}
      dropMarkers
      suggested={props.suggested}
      onAim={() => cues.feel?.('select')}
      onRefuseDrop={() => cues.play('refused')}
    />
  );
}
