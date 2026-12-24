import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { onBoard } from './game-frame-board.example';
import {
  AVERY,
  BOT,
  FRAME_CONTROLS_EXCLUDE,
  frameArgs,
  MID_GAME_RECORD,
  OPPONENT_TURN_MOVES,
  FRAME_PLAYING as PLAYING,
  playSeat,
  record,
  status,
  YOUR_TURN_MOVES,
  YOUR_TURN_RECORD,
} from './game-frame-story.example';
import { PlayBotsScreenView } from './play-bots-screen-view';

const meta = {
  id: 'screens-game-sessions-play-bots',
  title: 'Screens/Space/Game sessions/Play bots',
  component: PlayBotsScreenView,
  tags: ['autodocs', 'viewport-native-height'],
  parameters: {
    appRouter: true,
    storyRoute: {
      pathname: '/space/story-room',
      tab: false,
      spaceBody: 'shell',
      spaceTitle: 'Play bots',
    },
    controls: { exclude: FRAME_CONTROLS_EXCLUDE },
  },
  args: {
    ...frameArgs(),
    ...PLAYING,
    table: {
      shape: 'strip',
      near: playSeat(AVERY, { deciding: true }),
      others: [playSeat(BOT)],
    },
  },
  render: (args) => onBoard(YOUR_TURN_MOVES)(args),
} satisfies Meta<typeof PlayBotsScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Facing a bot opponent when it is the viewer's turn to move. */
export const YourTurn: Story = {
  args: { record: record(YOUR_TURN_RECORD) },
};

/** Waiting while the bot selects its next move. */
export const BotThinking: Story = {
  args: {
    table: {
      shape: 'strip',
      near: playSeat(AVERY),
      others: [playSeat(BOT, { deciding: true })],
    },
    record: record(MID_GAME_RECORD),
    status: status({
      lineup: 'Red circle: avery. Yellow diamond: Bot (medium).',
      description: 'Yellow diamond to move.',
      actor: 'opponent',
    }),
  },
  render: (args) => onBoard(OPPONENT_TURN_MOVES)(args),
};

/**
 * Someone's first game of this kind: the bar also opens the lesson. It holds
 * its place for the whole game, so nothing moves when they have read it.
 */
export const FirstGame: Story = {
  args: { record: record(YOUR_TURN_RECORD), onLearn: fn() },
  render: (args) => onBoard(YOUR_TURN_MOVES, 'vs-bot')(args),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'How to play' })
    );
    await expect(args.onLearn).toHaveBeenCalledOnce();
  },
};

/** Between a press on home and the board it asked for. */
export const Opening: Story = {
  args: { phase: 'opening' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('game-session-opening')
    ).toBeVisible();
  },
};
