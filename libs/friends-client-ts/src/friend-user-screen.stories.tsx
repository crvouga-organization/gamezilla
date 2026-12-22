import { JORDAN } from '@libs/spaces-client-ts/example-people.example';
import { expect, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { FriendUserScreen } from './friend-user-screen';
import { friendsApp, HOSTS_UNANSWERED } from './friends-app-story.example';

const LOADED = { timeout: 15_000 };
const PATH = `/profile/user/${JORDAN.id}`;

const meta = {
  id: 'screens-app-friend',
  title: 'Screens/App/Friend',
  component: FriendUserScreen,
  parameters: { liveAudio: true },
  render: () => friendsApp({ path: PATH })(),
} satisfies Meta<typeof FriendUserScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A friend is hosting a space right now, so their page leads with Join. */
export const HostingASpace: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(
      () => expect(canvas.getByRole('button', { name: 'Join' })).toBeVisible(),
      LOADED
    );
  },
};

/** The page is ready while it is still asking if the friend's space is open. */
export const CheckingTheirSpace: Story = {
  render: () => friendsApp({ path: PATH, answers: HOSTS_UNANSWERED })(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(
      () =>
        expect(
          canvasElement.querySelector('[data-component="LoadingState"]')
        ).toBeVisible(),
      LOADED
    );
    await expect(canvas.getAllByText('@jordan_plays')[0]).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Join' })).toBeNull();
  },
};
