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

/** Alone in a space they host: the way to people reads as an invitation. */
export const InvitePeople: Story = {
  args: { inviting: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('button', { name: 'Invite people' })
    ).toBeVisible();
  },
};

/** Somebody came in: the same button, as wide as before, shows how many. */
export const PeopleHere: Story = {
  args: { inviting: false, presentCount: 3 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('button', { name: 'People, 3 in this space' })
    ).toBeVisible();
  },
};
