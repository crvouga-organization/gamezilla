import { expect, fn, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SpaceShell } from './index';

const meta = {
  id: 'organisms-space-shell',
  title: 'Organisms/Space/SpaceShell',
  component: SpaceShell,
  tags: ['autodocs', 'viewport-responsive'],
  parameters: { layout: 'fullscreen' },
  args: {
    spaceName: 'Friday game night',
    title: 'Chess',
    presentCount: 1,
    onBack: fn(),
    onMembers: fn(),
    onSettings: fn(),
    onMinimize: fn(),
    onStop: fn(),
    children: 'The game is played here.',
  },
} satisfies Meta<typeof SpaceShell>;
export default meta;
type Story = StoryObj<typeof meta>;

/** People in the space: the button shows how many. */
export const PeopleHere: Story = {
  args: { presentCount: 3 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('button', { name: 'People, 3 in this space' })
    ).toBeVisible();
  },
};
