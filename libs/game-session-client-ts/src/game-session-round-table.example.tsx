import {
  CardTable,
  type CardTableHandCard,
  type CardTablePosition,
} from '@pkgs/game-board-ui-client-ts/card-table';
import { useParticipant } from '@pkgs/game-ui-client-ts/participants';
import type { JSX } from '@solidjs/web';

const PLACES: readonly {
  readonly side: string;
  readonly position: CardTablePosition;
}[] = [
  { side: 'white', position: 'bottom' },
  { side: 'black', position: 'left' },
  { side: 'red', position: 'top' },
  { side: 'blue', position: 'right' },
];

const HAND: readonly CardTableHandCard[] = [
  {
    id: '2C',
    rank: '2',
    suit: 'clubs',
    suitName: 'clubs',
    label: 'Two of clubs',
    enabled: false,
    selected: null,
  },
  {
    id: 'QS',
    rank: 'Q',
    suit: 'spades',
    suitName: 'spades',
    label: 'Queen of spades',
    enabled: false,
    selected: null,
  },
  {
    id: 'KH',
    rank: 'K',
    suit: 'hearts',
    suitName: 'hearts',
    label: 'King of hearts',
    enabled: false,
    selected: null,
  },
];

/** A card table that seats every player of the session around it. */
export function StoryRoundTable(): JSX.Element {
  const player = useParticipant();
  return (
    <CardTable
      label="Card table"
      testId="game-session-board"
      center="jordan_plays leads the next trick."
      trick
      hand={HAND}
      handLabel="Your hand"
      cardTestId={(id) => `game-session-board-card-${id}`}
      onCard={() => undefined}
      seats={PLACES.map(({ side, position }) => {
        const seated = player?.(side);
        return {
          position,
          name: seated?.name ?? side,
          facts: ['3 cards'],
          active: side === 'black',
          played: null,
          testId: `game-session-board-${side}`,
          player: seated?.content,
        };
      })}
    />
  );
}
