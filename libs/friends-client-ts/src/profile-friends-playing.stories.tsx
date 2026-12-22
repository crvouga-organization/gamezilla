import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { friendsApp } from './friends-app-story.example';
import { ProfileFriendsPlaying } from './profile-friends-playing';

const meta = {
  id: 'screens-app-profile-friends-playing',
  title: 'Screens/App/Profile friends playing',
  component: ProfileFriendsPlaying,
  parameters: { liveAudio: true },
  render: () => friendsApp({ path: '/profile' })(),
} satisfies Meta<typeof ProfileFriendsPlaying>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The profile names the rooms friends are in right now, each with Join. */
export const TwoRooms: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const shown = await canvas.findByText('Friday game night', undefined, {
      timeout: 15_000,
    });
    await expect(shown).toBeVisible();
  },
};
