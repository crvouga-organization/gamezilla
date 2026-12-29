import {
  GAME_SIDES,
  TWO_PLAYER_SIDES,
} from '@platform/turn-game-shared/game-rules';
import {
  BOARD_CONTROLS_EXCLUDE,
  boardArgs,
  type GameTableStory,
  renderGameTable,
} from '@product/game-session-client/game-frame-table.example';
import {
  encodeQuoridor,
  newQuoridor,
  replayQuoridor,
} from '@product/quoridor-shared/quoridor';
import { fn } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { QuoridorBoard } from './quoridor-board';
import {
  quoridorFourGameClient,
  quoridorGameClient,
  quoridorHillGameClient,
} from './quoridor-game-client';
import { quoridorJourney } from './quoridor-journey.example';
import { playQuoridorWallChoice } from './quoridor-wall-preview.example';

function four(actions: string, size: 5 | 7 | 9 = 9, walls = 5): string {
  return encodeQuoridor(
    replayQuoridor(
      'four',
      actions === '' ? [] : actions.split(' '),
      undefined,
      { size, walls }
    )
  );
}

const FOUR_MID = 'e2 b5 e8 h5 e3 c5 e7 g5 d4h c6 e6 g4';

const meta = {
  id: 'screens-games-quoridor-four',
  title: 'Screens/Space/Boards/Quoridor/Four-Player',
  component: QuoridorBoard,
  tags: ['autodocs', 'viewport-native-height'],
  render: (args, context) =>
    renderGameTable(
      {
        gameId: 'quoridor-four',
        presentation: quoridorFourGameClient.presentation,
      },
      GAME_SIDES,
      args,
      context
    ),
  parameters: {
    appRouter: true,
    controls: { exclude: [...BOARD_CONTROLS_EXCLUDE] },
    table: { turn: 'white' } satisfies GameTableStory,
  },
  args: boardArgs(four(''), { interactive: true }),
} satisfies Meta<typeof QuoridorBoard>;
export default meta;
type Story = StoryObj<typeof meta>;

const renderFourJourney: NonNullable<Story['render']> = quoridorJourney({
  presentation: quoridorFourGameClient.presentation,
  sides: GAME_SIDES,
  reason: 'opposite edge reached',
  seat: 'fixed',
});

/** Standard 4-Player Quoridor opening: four pawns on edge midpoints, five walls each. */
export const Opening: Story = {
  render: renderFourJourney,
};

const renderFourWallJourney: NonNullable<Story['render']> = quoridorJourney({
  presentation: quoridorFourGameClient.presentation,
  sides: GAME_SIDES,
  reason: 'opposite edge reached',
  seat: 'turn',
});

/** Place wall is chosen under the board, a press snaps to the nearest gap, and the wall is turned before it is placed. */
export const ChooseWallThenPlace: Story = {
  render: renderFourWallJourney,
  play: ({ canvasElement }) => playQuoridorWallChoice(canvasElement),
};

/** West's turn: goal chevrons point east across the board toward column i. */
export const WestTurnEastGoal: Story = {
  args: { position: four('e2'), orientation: 'black' },
  parameters: {
    table: {
      viewer: 'black',
      turn: 'black',
      moves: ['e2'],
    } satisfies GameTableStory,
  },
};

/** Mid-game 4-Player Standard with walls shaping all four races. */
export const MidGame: Story = {
  args: { position: four(FOUR_MID) },
  parameters: {
    table: { moves: FOUR_MID.split(' ') } satisfies GameTableStory,
  },
};

/** 5×5 Mini Classic Quoridor with 4 walls each for rapid blitz play. */
export const MiniClassic5x5: Story = {
  render: (args, context) =>
    renderGameTable(
      { gameId: 'quoridor', presentation: quoridorGameClient.presentation },
      TWO_PLAYER_SIDES,
      args,
      context
    ),
  args: {
    position: encodeQuoridor(
      replayQuoridor('classic', ['c2', 'c4', 'b2h'], undefined, {
        size: 5,
        walls: 4,
      })
    ),
  },
  parameters: {
    table: {
      turn: 'black',
      moves: ['c2', 'c4', 'b2h'],
    } satisfies GameTableStory,
  },
};

/** 7×7 Quick Classic Quoridor with 6 walls each. */
export const QuickClassic7x7: Story = {
  render: (args, context) =>
    renderGameTable(
      { gameId: 'quoridor', presentation: quoridorGameClient.presentation },
      TWO_PLAYER_SIDES,
      args,
      context
    ),
  args: {
    position: encodeQuoridor(
      replayQuoridor('classic', ['d2', 'd6', 'd3', 'c5h'], undefined, {
        size: 7,
        walls: 6,
      })
    ),
  },
  parameters: {
    table: {
      turn: 'white',
      moves: ['d2', 'd6', 'd3', 'c5h'],
    } satisfies GameTableStory,
  },
};

/**
 * A classic game against a bot, with the companion above the board. On a
 * short phone the players stand beside the board, and each card still says
 * how many walls are left.
 */
export const ClassicAgainstABot: Story = {
  ...QuickClassic7x7,
  args: { position: encodeQuoridor(newQuoridor('classic')) },
  parameters: {
    table: {
      turn: 'white',
      mode: 'vs-bot',
      companion: {
        line: {
          message:
            'Compare the shortest routes before placing a wall. A jump can change the race.',
          mood: 'calm',
        },
        canHint: true,
        onHint: fn(),
      },
    } satisfies GameTableStory,
  },
};

/** The same game resigned: how it ended stands whole above both players on a phone. */
export const ClassicLostToABot: Story = {
  ...QuickClassic7x7,
  args: {
    position: encodeQuoridor(newQuoridor('classic')),
    interactive: false,
  },
  parameters: {
    table: {
      mode: 'vs-bot',
      ending: { winner: 'black', reason: 'resignation' },
    } satisfies GameTableStory,
  },
};

/** 5×5 Mini King of the Hill with center star landmark on c3. */
export const MiniHill5x5: Story = {
  render: (args, context) =>
    renderGameTable(
      {
        gameId: 'quoridor-hill',
        presentation: quoridorHillGameClient.presentation,
      },
      GAME_SIDES,
      args,
      context
    ),
  args: {
    position: encodeQuoridor(newQuoridor('hill', { size: 5, walls: 2 })),
  },
  parameters: {
    table: { turn: 'white' } satisfies GameTableStory,
  },
};
