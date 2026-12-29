import { themeBannerPalette } from '@platform/ui-semantic-client/testing/examples';
import { withShippedModeration } from '@product/moderation-client/moderation-story.example';
import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ProfileBioMetaView } from './profile-bio-meta-view';
import { STORY_PROFILE_VIEW } from './profile-social-story.example';

const meta = {
  id: 'screens-profile-appearance',
  title: 'Screens/Profile/Shared appearance',
  component: ProfileBioMetaView,
  decorators: [withShippedModeration],
  parameters: { appRouter: true },
  args: {
    view: {
      ...STORY_PROFILE_VIEW,
      showMembershipBadge: true,
      profileTheme: 'aurora',
    },
  },
} satisfies Meta<typeof ProfileBioMetaView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The public summary uses the choices shared by the owner. */
export const SharedAppearance: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(
      await page.findByTestId('profile-membership-badge')
    ).toBeVisible();
    await expect(
      themeBannerPalette(page.getByTestId('profile-appearance'))
    ).toBe('aurora');
  },
};
