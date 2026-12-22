import { withChessPreferences } from '@libs/chess-puzzle-client-ts/chess-puzzle-story.example';
import { ACCOMPANIED_GAME_ARGS } from '@libs/game-session-client-ts/companion-review-story.example';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { withChessBoardContext } from './chess-board-story.example';
import {
  type AccompaniedArgs,
  ChessAccompaniedGameStory,
  ChessLiveCompanionStory,
} from './chess-companion-demo.example';
import { ChessGameBoard } from './chess-game-presentation';

type Args = AccompaniedArgs;

const meta: Meta<Args> = {
  id: 'screens-games-chess-companion',
  title: 'Screens/Space/Companion/Playing a bot',
  component: ChessGameBoard,
  render: (args) => (
    <ChessAccompaniedGameStory
      message={args.message}
      contextKey={args.contextKey}
      mood={args.mood}
      hushed={args.hushed}
      move={args.move}
      thinking={args.thinking}
      canHint={args.canHint}
      onHint={args.onHint}
      suggested={args.suggested}
      marks={args.marks}
    />
  ),
  tags: ['autodocs', 'viewport-native-height'],
  decorators: [withChessBoardContext, withChessPreferences({})],
  parameters: { appRouter: true },
  args: {
    ...ACCOMPANIED_GAME_ARGS,
    suggested: null,
    message: 'Which piece still needs a way into the game?',
    move: null,
  },
};
export default meta;
type Story = StoryObj<Args>;

/** A game starts with a hello. */
export const GameStart: Story = {
  args: {
    message: 'Which piece could help control the center?',
    move: null,
    mood: 'pleased',
  },
};

/** Most moves need no comment: what to aim for stays up, and nothing is announced. */
export const Quiet: Story = {
  args: {
    message: 'Which piece still needs a way into the game?',
    move: null,
    mood: 'calm',
    hushed: true,
  },
};

/** The bot slipped: the companion points out that there is a chance, not what it is. */
export const Chance: Story = {
  args: {
    message: "They've left something loose. Can you find it?",
    move: { label: 'g6', grade: 'inaccuracy', score: 'White better' },
    mood: 'surprised',
  },
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('play-bots-hint'));
    await expect(args.onHint).toHaveBeenCalled();
  },
};

/** A move worth praising, with its grade and where the game stands. */
export const Praise: Story = {
  args: {
    message: 'Nice find. That was the strongest move here.',
    move: { label: 'Nc3', grade: 'great', score: 'White ahead' },
    mood: 'pleased',
  },
};

/** A slip: what went wrong, said once. */
export const Slip: Story = {
  args: {
    message: 'What can they take after that move?',
    move: { label: 'Nc3', grade: 'mistake', score: 'Even' },
    mood: 'concerned',
  },
};

/** Something urgent, said before the player moves. */
export const Warning: Story = {
  args: {
    message: 'They’re threatening mate. What stops it?',
    move: null,
    mood: 'alarmed',
  },
};

/** The first hint is an idea and the part of the board it is about. */
export const HintIdea: Story = {
  args: {
    message:
      'Something bold works here. What would you give up for more? Look in the marked area: columns e to h, rows 1 to 4.',
    move: null,
    mood: 'thinking',
    marks: ['e', 'f', 'g', 'h'].flatMap((file) =>
      [1, 2, 3, 4].map((rank) => `${file}${rank}`)
    ),
  },
};

/** The second is where to look. */
export const HintPiece: Story = {
  args: {
    message: 'Look at your knight on f3.',
    move: null,
    mood: 'curious',
    marks: ['f3'],
  },
};

/** The third is the move itself, drawn on the board, and what it does. */
export const HintMove: Story = {
  args: {
    message: 'Try Nxe5. It wins the pawn on e5.',
    move: null,
    mood: 'pleased',
    suggested: 'f3e5',
    marks: ['f3', 'e5'],
    canHint: false,
  },
};

/** The companion looked and found nothing clear: it says so instead of staying silent. */
export const HintWithoutAMove: Story = {
  args: {
    message:
      "I can't find a clear best move. Check what they threaten, then play the move you trust.",
    move: null,
    mood: 'thinking',
    canHint: false,
  },
};

/**
 * The real companion following a whole game: most moves pass without a word.
 * `everyMs` plays it out.
 */
export const WholeGame: StoryObj<typeof ChessLiveCompanionStory> = {
  render: (args) => (
    <ChessLiveCompanionStory from={args.from} everyMs={args.everyMs} />
  ),
  args: { from: 0, everyMs: 4000 },
};
