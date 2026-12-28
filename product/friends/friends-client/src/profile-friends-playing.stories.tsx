import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { friendsApp } from './friends-app-story.example';
import { ProfileFriendsPlaying } from './profile-friends-playing';

const LOADED = { timeout: 15_000 };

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
    const friends = await canvas.findByRole('tab', { name: 'Friends' }, LOADED);
    await userEvent.click(friends);
    await waitFor(
      () => expect(canvas.getByText('Friday game night')).toBeVisible(),
      LOADED
    );
    await canvasElement.ownerDocument.fonts.ready;
    const joins = canvas.getAllByRole('button', { name: /^Join\b/ });
    await expect(joins).toHaveLength(2);
    for (const name of ['Join Friday game night', 'Join robin_42’s space']) {
      const join = canvas.getByRole('button', { name });
      await expect(join).toHaveTextContent(/^Join$/);
      await expect(join.offsetHeight).toBeGreaterThanOrEqual(44);
      await expect(join.offsetWidth).toBeLessThanOrEqual(2 * join.offsetHeight);
    }
    if (canvasElement.ownerDocument.documentElement.clientWidth >= 390) {
      for (const label of [
        'Friday game night',
        'jordan_plays hosts',
        'robin_42’s space',
        'robin_42 hosts',
      ]) {
        const text = canvas.getByText(label);
        const line = Number.parseFloat(getComputedStyle(text).lineHeight);
        await expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
        await expect(text.scrollHeight).toBeLessThanOrEqual(Math.ceil(line));
      }
    }
  },
};
