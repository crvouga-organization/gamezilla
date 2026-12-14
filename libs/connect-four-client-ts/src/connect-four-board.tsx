import {
  COLUMNS,
  type ConnectFour,
  decodeConnectFour,
  landingCell,
  ROWS,
} from '@libs/connect-four-shared-ts/connect-four';
import { FourInLine } from '@pkgs/game-board-ui-client-ts/four-in-line';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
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
  drawToAnswer?: boolean;
  suggested?: string | null | undefined;
  testId: string;
  onDrop: (column: number) => void;
};

export function ConnectFourBoard(props: BoardProps): JSX.Element {
  const cues = useGameCuePort();
  const confirming = confirmDrop.use();
  const recent = markLastDisc.use();
  const follow = animateDrops.use();
  const game = createMemo(() => decodeConnectFour(props.position));
  const latest = createMemo(() => lastCellOf(game()));
  const control = createMemo(() =>
    props.interactive && game().result === 0
      ? {
          kind: confirming() ? ('confirm' as const) : ('play' as const),
          commit: (column: number) => {
            cues.feel?.('drop');
            props.onDrop(column);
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
