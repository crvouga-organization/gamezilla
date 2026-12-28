import { DEFAULT_SOCIAL_PRIVACY } from '@product/profile-shared/social-types';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SocialPrivacyScreenView } from './social-privacy-screen';

const meta = {
  id: 'screens-profile-social-privacy',
  title: 'Screens/Profile/Social privacy',
  component: SocialPrivacyScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
  },
  args: {
    settings: DEFAULT_SOCIAL_PRIVACY,
    onPatch: fn(() => Promise.resolve()),
    onOpenAccountPrivacy: fn(),
  },
} satisfies Meta<typeof SocialPrivacyScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Default privacy settings for discoverability, visibility, and invites. */
export const Default: Story = {};

/** A partial change must wait until the rest of the saved preferences are known. */
export const Loading: Story = {
  args: { loading: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('Loading your privacy settings…')
    ).toBeInTheDocument();
    await expect(canvas.queryAllByRole('switch')).toHaveLength(0);
  },
};

/**
 * Everything locked down: a private account hidden from search and
 * suggestions, every section visible only to its owner, location hidden,
 * and nobody may send requests or invites. The private account says how it
 * narrows "Everyone".
 */
export const LockedDown: Story = {
  args: {
    settings: {
      accountPrivate: true,
      profileVisibility: 'nobody',
      locationVisibility: 'nobody',
      activityVisibility: 'nobody',
      friendsVisibility: 'nobody',
      matchesVisibility: 'nobody',
      statsVisibility: 'nobody',
      presenceVisibility: 'nobody',
      friendRequestsPolicy: 'nobody',
      spaceInvitesPolicy: 'nobody',
      discoverableInSearch: false,
      discoverableInRecommendations: false,
    },
  },
};

/** Friends-only middle ground: details and activity for friends, location by country. */
export const FriendsOnly: Story = {
  args: {
    settings: {
      ...DEFAULT_SOCIAL_PRIVACY,
      profileVisibility: 'friends',
      locationVisibility: 'country',
      activityVisibility: 'friends',
      friendsVisibility: 'friends',
      presenceVisibility: 'friends',
      friendRequestsPolicy: 'friends_of_friends',
      spaceInvitesPolicy: 'friends',
    },
  },
};

/**
 * A private account with every part left at Everyone: the group says those
 * parts are shown to friends only.
 */
export const PrivateAccount: Story = {
  args: { settings: { ...DEFAULT_SOCIAL_PRIVACY, accountPrivate: true } },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText(
        /anything set to Everyone is shown to your friends only/
      )
    ).toBeVisible();
  },
};

/** A change saves at once and a toast confirms it. */
export const Saved: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('switch', { name: 'Private account' })
    );
    await expect(args.onPatch).toHaveBeenCalledWith({ accountPrivate: true });
    await expect(
      await within(canvasElement.ownerDocument.body).findByText(
        'Privacy settings updated'
      )
    ).toBeVisible();
  },
};

/** A change the server did not take is told in an error toast that offers Try again. */
export const SaveFailed: Story = {
  args: { onPatch: fn(() => Promise.reject(new Error('offline'))) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('switch', { name: 'Discoverable in search' })
    );
    await expect(
      await within(canvasElement.ownerDocument.body).findByText(
        "Couldn't update your privacy settings"
      )
    ).toBeVisible();
  },
};
