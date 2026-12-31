import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { STORY_LINE, StoryPuzzleBoard } from './puzzle-screen-story.example';
import { ResultLinkScreenView } from './result-link-screen';

const meta = {
  id: 'screens-game-result-link',
  title: 'Screens/Game/Shared result',
  component: ResultLinkScreenView,
  parameters: { appRouter: true, controls: { exclude: ['target'] } },
  args: { pending: false, target: null, onGoHome: fn(), onPlay: fn() },
} satisfies Meta<typeof ResultLinkScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Opening: Story = { args: { pending: true } };

export const Checkmate: Story = {
  args: {
    target: {
      gameId: 'chess',
      title: 'Chess',
      position: STORY_LINE.mate,
      Board: StoryPuzzleBoard,
    },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('shared-final-position')
    ).toBeVisible();
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Play Chess' })
    );
    await expect(args.onPlay).toHaveBeenCalledWith('/play/chess');
  },
};

export const Unavailable: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Go to home' })
    );
    await expect(args.onGoHome).toHaveBeenCalled();
  },
};
