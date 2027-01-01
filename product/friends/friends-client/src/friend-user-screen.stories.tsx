import {
  JORDAN,
  seedPeople,
} from '@product/spaces-client/example-people.example';
import { GAME_NIGHT } from '@product/spaces-client/example-spaces.example';
import { Handles } from '@product/test-ids-shared/handles';
import { expect, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { FriendUserScreen } from './friend-user-screen';
import {
  FREE_TO_PLAY,
  friendsApp,
  HOSTS_UNANSWERED,
} from './friends-app-story.example';

const LOADED = { timeout: 15_000 };
const PATH = `/profile/user/${JORDAN.id}`;

const meta = {
  id: 'screens-app-friend',
  title: 'Screens/App/Friend',
  component: FriendUserScreen,
  parameters: { liveAudio: true },
  render: () =>
    friendsApp({
      path: PATH,
      answers: {
        ...FREE_TO_PLAY,
        onlineSpaceHosts: { spaceIds: [GAME_NIGHT.id] },
      },
    })(),
} satisfies Meta<typeof FriendUserScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

export const RequestsUnavailable: Story = {
  render: () =>
    friendsApp({
      path: PATH,
      synced: [seedPeople],
      answers: {
        ...FREE_TO_PLAY,
        userProfileView: {
          ...FREE_TO_PLAY.userProfileView,
          canSendFriendRequest: false,
        },
      },
    })(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(
      () =>
        expect(
          canvas.getByTestId(Handles.friendUserUsername)
        ).toHaveTextContent('@jordan_plays'),
      LOADED
    );
    await expect(
      canvas.queryByRole('button', { name: 'Add friend' })
    ).toBeNull();
  },
};

/** A friend is hosting a space right now, so their page leads with Join. */
export const HostingASpace: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(
      () => expect(canvas.getByRole('button', { name: 'Join' })).toBeVisible(),
      LOADED
    );
    await expect(canvas.queryByText('Checking availability…')).toBeNull();
    await expect(canvas.queryByTestId(Handles.friendPlay)).toBeNull();
  },
};

/** A friend who is in no space: Play asks them into the viewer's own. */
export const FreeToPlay: Story = {
  render: () => friendsApp({ path: PATH, answers: FREE_TO_PLAY })(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(
      () =>
        expect(
          canvas.getByRole('button', { name: 'Play with @jordan_plays' })
        ).toBeEnabled(),
      LOADED
    );
    await expect(canvas.queryByText('Checking availability…')).toBeNull();
    await expect(canvas.getByText('Play sends an invite.')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Join' })).toBeNull();
  },
};

/** The page is ready, and Play waits, while it is still asking if the friend's space is open. */
export const CheckingTheirSpace: Story = {
  render: () =>
    friendsApp({
      path: PATH,
      answers: {
        ...HOSTS_UNANSWERED,
        userProfileView: FREE_TO_PLAY.userProfileView,
      },
    })(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(
      () =>
        expect(
          canvas.getByRole('button', { name: 'Play with @jordan_plays' })
        ).toBeDisabled(),
      LOADED
    );
    await expect(
      canvas.getByRole('heading', { level: 2, name: '@jordan_plays' })
    ).toBeVisible();
    await expect(canvas.getByText('Checking availability…')).toHaveAttribute(
      'role',
      'status'
    );
    await expect(canvas.queryByRole('button', { name: 'Join' })).toBeNull();
  },
};
