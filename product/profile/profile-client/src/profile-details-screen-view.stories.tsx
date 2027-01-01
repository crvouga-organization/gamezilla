import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { outlastLoadingDelay } from '@platform/ui-semantic-client/testing/examples';
import { createSignal } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  type ProfileDetailsDraft,
  ProfileDetailsScreenView,
} from './profile-details-screen-view';

const EMPTY: ProfileDetailsDraft = {
  city: '',
  region: '',
  country: '',
  deviceLocation: null,
  playStyle: '',
};

const FILLED: ProfileDetailsDraft = {
  city: 'Portland',
  region: 'Oregon',
  country: 'United States',
  deviceLocation: null,
  playStyle: 'social',
};

const never = () => fn(() => new Promise<void>(() => undefined));

const meta = {
  id: 'screens-profile-details',
  title: 'Screens/Profile/About & location',
  component: ProfileDetailsScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['draft'] },
  },
  args: {
    draft: FILLED,
    privacy: {
      accountPrivate: false,
      profileVisibility: 'everyone',
      locationVisibility: 'city',
    },
    onOpenPrivacy: fn(),
    onPatch: fn(),
    onSave: fn(() => Promise.resolve()),
    onCancel: fn(),
  },
} satisfies Meta<typeof ProfileDetailsScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Typed places retain their audience controls without asking for the device’s position. */
export const Filled: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('profile-location-audience')
    ).toHaveTextContent(
      'Everyone sees your city, region and country on your profile.'
    );
    await expect(canvas.queryByTestId('profile-use-geolocation')).toBeNull();
    await expect(canvas.queryByTestId('profile-stop-geolocation')).toBeNull();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Change who sees it' })
    );
    await expect(args.onOpenPrivacy).toHaveBeenCalledOnce();
  },
};

/** A person can leave the empty editor without saving. */
export const Empty: Story = {
  args: { draft: EMPTY },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Cancel' })
    );
    await expect(args.onCancel).toHaveBeenCalledOnce();
    await expect(args.onSave).not.toHaveBeenCalled();
  },
};

/** The saved details and sharing settings are still loading. */
export const Loading: Story = {
  args: { draft: EMPTY, loading: true, privacy: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('profile-details-save')
    ).toBeDisabled();
    await expect(canvas.queryByTestId('profile-location-audience')).toBeNull();
    await expect(canvas.queryByTestId('profile-stop-geolocation')).toBeNull();
  },
};

/** The default privacy hides the location: the screen says only the person sees it. */
export const LocationHidden: Story = {
  args: {
    privacy: {
      accountPrivate: false,
      profileVisibility: 'everyone',
      locationVisibility: 'nobody',
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('profile-location-audience')
    ).toHaveTextContent('Only you see this.');
  },
};

/** A private account shows its country to friends only, and the screen says so. */
export const LocationForFriends: Story = {
  args: {
    privacy: {
      accountPrivate: true,
      profileVisibility: 'everyone',
      locationVisibility: 'country',
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('profile-location-audience')
    ).toHaveTextContent('Your friends see only your country on your profile.');
  },
};

const WITH_LOCATION: ProfileDetailsDraft = {
  ...FILLED,
  deviceLocation: 'saved',
};

/** A previously saved device location can be removed without requesting a new one. */
export const WithCoordinates: Story = {
  args: { draft: WITH_LOCATION },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('button', {
        name: 'Remove saved device location',
      })
    ).toBeEnabled();
    await expect(canvas.queryByTestId('profile-use-geolocation')).toBeNull();
  },
};

/** Long place names stay inside their fields. */
export const LongContent: Story = {
  args: {
    draft: {
      ...FILLED,
      city: 'Saint-Jean-sur-Richelieu',
      region: 'Quebec',
      country: 'Canada',
    },
  },
};

/** Removal stays in the draft until the player saves. */
export const LocationCaptured: Story = {
  name: 'Device location removal pending',
  args: { draft: WITH_LOCATION },
  render: (args) => {
    const [draft, setDraft] = createSignal(args.draft);
    return (
      <ProfileDetailsScreenView
        draft={draft()}
        privacy={args.privacy}
        onOpenPrivacy={args.onOpenPrivacy}
        onSave={args.onSave}
        onCancel={args.onCancel}
        onPatch={(patch) => setDraft((before) => ({ ...before, ...patch }))}
      />
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', {
        name: 'Remove saved device location',
      })
    );
    await expect(args.onSave).not.toHaveBeenCalled();
    await expect(
      await canvas.findByTestId('profile-location-feedback')
    ).toHaveTextContent('Save details to remove your saved device location.');
    await expect(
      canvas.getByRole('button', { name: 'Undo removal' })
    ).toBeEnabled();
  },
};

/** A failed removal leaves the choice and the typed place intact for retry. */
export const LocationDenied: Story = {
  name: 'Device location removal failed',
  args: {
    draft: { ...FILLED, deviceLocation: 'remove' },
    onSave: fn(() => Promise.reject(new Error('offline'))),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Save details' })
    );
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      /Reconnect/
    );
    await expect(
      canvas.getByTestId('profile-location-feedback')
    ).toHaveTextContent('Your device location is still saved.');
    await expect(
      canvas.getByRole('button', { name: 'Retry save' })
    ).toBeEnabled();
    await expect(canvas.queryByText(/Save details to remove/)).toBeNull();
    await expect(canvas.getByRole('textbox', { name: 'City' })).toHaveValue(
      'Portland'
    );
  },
};

/** Save details is in flight. */
export const Saving: Story = {
  args: { onSave: never() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Save details' })
    );
    outlastLoadingDelay(canvasElement);
    await expect(
      await canvas.findByRole('button', { name: 'Saving…' })
    ).toBeVisible();
  },
};

/** The details saved: a toast confirms it. */
export const Saved: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Save details' })
    );
    await expect(args.onSave).toHaveBeenCalledOnce();
    await expect(
      await within(canvasElement.ownerDocument.body).findByText(
        'Profile details saved'
      )
    ).toBeVisible();
  },
};

/** A failed save leaves the draft and the error in the form for retry. */
export const SaveFailed: Story = {
  args: { onSave: fn(() => Promise.reject(new Error('offline'))) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Save details' })
    );
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Your profile is unchanged. Reconnect and try again.'
    );
    await expect(canvas.getByRole('textbox', { name: 'City' })).toHaveValue(
      'Portland'
    );
    await expect(
      canvas.getByRole('button', { name: 'Retry save' })
    ).toBeEnabled();
  },
};

/** A permission refusal cannot be fixed by reconnecting. */
export const EditDenied: Story = {
  args: {
    onSave: fn(async () => {
      throw new MutationError('not_granted', 'Permission denied');
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Save details' })
    );
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'You need permission to edit this profile. Check your account.'
    );
    await expect(
      canvas.getByRole('button', { name: 'Retry save' })
    ).toBeEnabled();
  },
};
