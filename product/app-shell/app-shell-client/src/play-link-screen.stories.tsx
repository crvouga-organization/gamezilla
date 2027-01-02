import { expectWaitShown } from '@platform/ui-semantic-client/testing/examples';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PlayLinkScreenView } from './play-link-screen';

const meta = {
  id: 'screens-app-play-link',
  title: 'Screens/App/Play link',
  component: PlayLinkScreenView,
  parameters: { appRouter: true },
  args: { game: 'Chess', onGoHome: fn() },
} satisfies Meta<typeof PlayLinkScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The moment between following the link and the board, naming the game. */
export const Opening: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const caption = await canvas.findByText('Opening Chess…');
    await expectWaitShown(caption);
  },
};

/** Play now is still reading the player's most recent game. */
export const ReadingHistory: Story = {
  args: { game: undefined, pending: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('status')).toBeInTheDocument();
    await expect(canvas.queryByTestId('play-link-unavailable')).toBeNull();
    await expect(canvas.queryByText('Opening Chess…')).toBeNull();
  },
};

/** The link names no game that can be played alone: the way out is home. */
export const Unavailable: Story = {
  args: { game: undefined },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Go to home' })
    );
    await expect(args.onGoHome).toHaveBeenCalled();
  },
};
