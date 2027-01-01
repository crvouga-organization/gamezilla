import { withShippedModeration } from '@product/moderation-client/moderation-story.example';
import { FIRST_PET } from '@product/permissions-shared/dinosaur';
import { DEFAULT_PROFILE_APPEARANCE } from '@product/profile-shared/profile-appearance';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ProfileEditScreenView } from './profile-edit-screen-view';
import { STORY_IDENTITY } from './profile-story.example';

const meta = {
  id: 'screens-profile-edit',
  title: 'Screens/Profile/Edit profile',
  component: ProfileEditScreenView,
  tags: ['autodocs'],
  decorators: [withShippedModeration],
  parameters: { appRouter: true },
  args: {
    identity: STORY_IDENTITY,
    status: 'ready',
    preferences: {
      saved: DEFAULT_PROFILE_APPEARANCE,
      canShowBadge: false,
      canCustomizePet: false,
      save: fn(async () => {}),
    },
    onRetry: fn(),
    onNavigate: fn(),
  },
} satisfies Meta<typeof ProfileEditScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The editor menu: how the person appears (username and avatar with their
 * current values, location and play style), then who may see them (social
 * privacy) and what happens to their data (account privacy).
 */
export const Menu: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('heading', { name: 'How you appear' })
    ).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: /Username.*@avery/ })
    ).toBeVisible();
    await expect(
      canvas.getByRole('heading', { name: 'Privacy and data' })
    ).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: /Account privacy/ })
    ).toBeEnabled();
  },
};

/** The destinations stay available as the current name and avatar load. */
export const Loading: Story = { args: { status: 'loading', identity: null } };

/** An unavailable preview can be retried without leaving the menu. */
export const Failed: Story = {
  args: { status: 'failed', identity: null },
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(
      await page.findByRole('button', { name: 'Try again' })
    );
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

/** Each row opens its own editor. */
export const OpenUsername: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Username'));
    await expect(args.onNavigate).toHaveBeenCalledOnce();
    await expect(args.onNavigate).toHaveBeenCalledWith('/profile/handle');
  },
};

/** The social profile rows open the Location & play style and Social privacy editors. */
export const OpenSocialProfile: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByText('Location & play style'));
    await expect(args.onNavigate).toHaveBeenCalledWith('/profile/details');
    await userEvent.click(await canvas.findByText('Social privacy'));
    await expect(args.onNavigate).toHaveBeenCalledWith(
      '/profile/social-privacy'
    );
  },
};

export const OpenStudio: Story = {
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(await page.findByText('Dinosaur studio'));
    await expect(args.onNavigate).toHaveBeenCalledWith('/profile/avatar');
  },
};

export const SavedAppearanceHidden: Story = {
  args: {
    preferences: {
      saved: { showBadge: true, pet: FIRST_PET },
      canShowBadge: false,
      canCustomizePet: false,
      save: fn(async () => {}),
    },
  },
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement);
    const clear = await page.findByRole('button', {
      name: 'Clear saved choice',
    });
    await expect(clear).toHaveAccessibleDescription(/hidden.*access/);
    await expect(page.queryByRole('switch')).toBeNull();
    const reset = page.getByRole('button', {
      name: 'Reset to the default dinosaur',
    });
    reset.focus();
    await userEvent.tab();
    await expect(clear).toHaveFocus();
    await userEvent.click(reset);
    await expect(args.preferences?.save).not.toHaveBeenCalled();
    const dialog = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await dialog.findByRole('button', { name: 'Reset dinosaur' })
    );
    await expect(args.preferences?.save).toHaveBeenCalledWith({ pet: null });
  },
};
