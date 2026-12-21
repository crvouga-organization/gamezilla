import { withShippedModeration } from '@libs/moderation-client-ts/moderation-story.example';
import { outlastLoadingDelay } from '@pkgs/ui-semantic-client-ts/testing/examples';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ProfileHandleScreenView } from './profile-handle-screen-view';

const meta = {
  id: 'screens-profile-handle',
  title: 'Screens/Profile/Username',
  component: ProfileHandleScreenView,
  tags: ['autodocs'],
  decorators: [withShippedModeration],
  parameters: {
    appRouter: true,
    controls: { exclude: ['saveError', 'usernameChange'] },
  },
  args: {
    value: 'avery',
    standInName: null,
    saveError: null,
    canSave: true,
    usernameChange: null,
    onValueChange: fn(),
    onSave: fn(() => Promise.resolve()),
    onCancel: fn(),
  },
} satisfies Meta<typeof ProfileHandleScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The saved username in the field with the rules beneath it and, before any
 * error, how often it can change and what a change keeps. Save ready.
 */
export const Ready: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = await canvas.findByRole('textbox', { name: 'Username' });
    await expect(field).toHaveValue('avery');
    await expect(field).toHaveAccessibleDescription(
      /3 to 32 letters, numbers, or underscores/
    );
    await expect(
      canvas.getByTestId('profile-username-change-limit')
    ).toHaveTextContent('once every 24 hours');
  },
};

/** No username yet: the field shows its placeholder. */
export const Empty: Story = { args: { value: '' } };

/** As-you-type moderation flags a name the rules refuse before saving. */
export const NotAllowed: Story = { args: { value: 'support_staff' } };

/** The saved name is no longer allowed: the field says what others see instead. */
export const StandInName: Story = {
  args: { value: 'support_staff', standInName: 'Advanced Landfowl 191' },
};

/** Before the session has a profile there is nothing to save to. */
export const SaveUnavailable: Story = { args: { canSave: false } };

/** A saved change is still being shared with the server. */
export const ChangeSharing: Story = {
  args: { usernameChange: { status: 'pending', online: true } },
};

/** Offline, the change waits for the connection to return. */
export const ChangeOffline: Story = {
  args: { usernameChange: { status: 'pending', online: false } },
};

/** The server refused a change made earlier, here or offline. */
export const ChangeRefused: Story = {
  args: { usernameChange: { status: 'rejected', code: 'USERNAME_COOLDOWN' } },
};

/** A draft past the limit stays inside the field and is told at once. */
export const LongDraft: Story = {
  args: { value: 'a_really_long_username_that_keeps_going_and_going' },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('alert')
    ).toHaveTextContent('Username can have at most 32 characters');
  },
};

/** A character the rules refuse is told while typing, before Save. */
export const InvalidCharacters: Story = {
  args: { value: 'avery woods!' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Username can only use letters, numbers, and _'
    );
    await expect(
      canvas.getByRole('textbox', { name: 'Username' })
    ).toHaveAttribute('aria-invalid', 'true');
  },
};

/** A draft that is still too short is not nagged while it is being typed. */
export const TooShortWhileTyping: Story = {
  args: { value: 'av' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('textbox', { name: 'Username' });
    await expect(canvas.queryByRole('alert')).toBeNull();
  },
};

/** Save refused a name that is too short: the field says how many it needs. */
export const TooShort: Story = {
  args: { value: 'av', saveError: { code: 'USERNAME_TOO_SHORT' } },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('alert')
    ).toHaveTextContent('Username needs at least 3 characters');
  },
};

/** Save is in flight: the button says so and cannot be pressed again. */
export const Saving: Story = {
  args: { onSave: fn(() => new Promise<void>(() => undefined)) },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Save' }));
    outlastLoadingDelay(canvasElement);
    await expect(
      await canvas.findByRole('button', { name: 'Saving…' })
    ).toBeVisible();
    await expect(args.onSave).toHaveBeenCalledOnce();
  },
};

/** A server rejection belongs to the draft, alongside the rules. */
export const Taken: Story = {
  args: {
    value: 'jordan_plays',
    usernameChange: { status: 'rejected', code: 'USERNAME_TAKEN' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = await canvas.findByRole('textbox', { name: 'Username' });
    await expect(field).toHaveValue('jordan_plays');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toHaveAccessibleDescription(
      /Username is taken.*3 to 32/
    );
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      'Username is taken'
    );
    await expect(
      within(canvasElement.ownerDocument.body).queryByTestId('toast')
    ).toBeNull();
  },
};

/** A queued save cannot claim success. */
export const Queued: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Save' }));
    await expect(args.onSave).toHaveBeenCalledOnce();
    await expect(
      within(canvasElement.ownerDocument.body).queryByTestId('toast')
    ).toBeNull();
  },
};

/** Only a confirmed change shows success. */
export const Saved: Story = {
  args: { value: 'avery_plays', usernameChange: { status: 'confirmed' } },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText('Saved')).toBeVisible();
  },
};
