import { WordPosition } from '@platform/game-board-ui-client/letters';
import type { JSX } from '@solidjs/web';

const LINES = ['A', 'B', 'C', 'D', 'E', 'F'];
const PIECES = ['B2', 'B3', 'B4', 'D1', 'E1', 'F4', 'F5'];

export function StorySetupBoard(props: {
  readonly placed: number;
  readonly locked: boolean;
}): JSX.Element {
  const cells = () =>
    LINES.flatMap((row) =>
      LINES.map((_, at) => {
        const id = `${row}${at + 1}`;
        const piece = PIECES.slice(0, props.placed).includes(id);
        return {
          id,
          letter: piece ? '●' : '',
          points: null,
          square: null,
          state: piece ? ('committed' as const) : ('empty' as const),
          label: piece ? `${id}: your piece` : `${id}: empty`,
          enabled: !props.locked,
        };
      })
    );
  return (
    <WordPosition
      task="edit"
      testId="game-session-setup"
      cells={cells()}
      change={() => undefined}
    />
  );
}
