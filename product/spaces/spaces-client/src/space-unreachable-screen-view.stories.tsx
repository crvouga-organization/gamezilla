import { Handles } from '@product/test-ids-shared/handles';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SpaceUnreachableScreenView } from './space-unreachable-screen-view';

const meta = {
  id: 'screens-space-unreachable',
  title: 'Screens/Space/Enter and leave/Space unreachable',
  component: SpaceUnreachableScreenView,
  tags: ['autodocs'],
  parameters: { appRouter: true },
  args: {
    title: 'Friday game night',
    onRetry: fn(),
    onBackToSpaces: fn(),
  },
} satisfies Meta<typeof SpaceUnreachableScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The space did not answer with a connection: what to check, then Try
 * again or the way back, each label on one line.
 */
export const Unreachable: Story = {};

/** Long titles truncate in the breadcrumb. */
export const LongTitle: Story = {
  args: {
    title:
      'The extremely long and very descriptive name of a space about board games',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const retry = await canvas.findByTestId(Handles.spaceUnreachableRetry);
    const back = canvas.getByTestId(Handles.spaceUnreachableBack);
    await expect(retry.getBoundingClientRect().right).toBeLessThanOrEqual(
      back.getBoundingClientRect().left
    );
  },
};

/** Try again waits for the space afresh. */
export const TryAgain: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(Handles.spaceUnreachableRetry)
    );
    await expect(args.onRetry).toHaveBeenCalled();
  },
};
