import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { TrickDiagram } from '@product/game-board-ui-client/fixtures/diagrams';
import type { JSX } from '@solidjs/web';

const LAST_TRICK = [
  ['red', 'North', '9', 'Nine'],
  ['black', 'West', 'A', 'Ace'],
  ['blue', 'East', '5', 'Five'],
  ['white', 'South', 'J', 'Jack'],
] as const;

export function StoryRoundTable(
  props: Pick<GameBoardProps, 'seats' | 'testId'>
): JSX.Element {
  return (
    <TrickDiagram
      label="Last trick"
      testId={props.testId}
      summary="Last trick · Ace of clubs wins"
      plays={LAST_TRICK.map(([side, place, rank, spoken]) => ({
        side,
        name: props.seats?.find((seat) => seat.side === side)?.name ?? place,
        won: rank === 'A' ? 'Won' : undefined,
        card: {
          id: `${rank}C`,
          rank,
          suit: 'clubs',
          suitName: 'clubs',
          label: `${spoken} of clubs`,
        },
      }))}
    />
  );
}
