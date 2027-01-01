import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import {
  CardTable,
  type CardTableSeat,
} from '@product/game-board-ui-client/card-table';
import { useParticipant } from '@product/game-ui-client/participants';
import type { JSX } from '@solidjs/web';

const LAST_TRICK = [
  ['red', 'top', 'North', '9', 'Nine'],
  ['black', 'left', 'West', 'A', 'Ace'],
  ['blue', 'right', 'East', '5', 'Five'],
  ['white', 'bottom', 'South', 'J', 'Jack'],
] as const;

export function StoryRoundTable(
  props: Pick<GameBoardProps, 'seats' | 'testId'>
): JSX.Element {
  const player = useParticipant();
  const seats = LAST_TRICK.map(
    ([side, position, place, rank, spoken]): CardTableSeat => {
      const participant = player?.(side);
      return {
        position,
        get name() {
          return (
            participant?.name ??
            props.seats?.find((seat) => seat.side === side)?.name ??
            place
          );
        },
        player: participant?.content,
        testId: `${props.testId}-seat-${side}`,
        facts: [],
        active: false,
        won: rank === 'A' ? 'Won' : undefined,
        played: {
          id: `${rank}C`,
          rank,
          suit: 'clubs',
          suitName: 'clubs',
          label: `${spoken} of clubs`,
        },
      };
    }
  );
  return (
    <CardTable
      label="Last trick"
      testId={props.testId}
      dataSet={{ 'public-trick': 'true' }}
      center="Last trick · Ace of clubs wins"
      centerSpokenOnly
      seats={seats}
      trick
      hand={[]}
      handLabel="Your hand"
      cardTestId={(id) => `${props.testId}-card-${id}`}
      onCard={() => {
        throw new Error('A public trick has no private hand.');
      }}
    />
  );
}
