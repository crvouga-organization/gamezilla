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
  timezone: '',
  latMicros: null,
  lngMicros: null,
  playStyle: '',
};

const FILLED: ProfileDetailsDraft = {
  city: 'Portland',
  region: 'Oregon',
  country: 'United States',
  timezone: 'America/Los_Angeles',
  latMicros: null,
  lngMicros: null,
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
    geolocationSupported: true,
    privacy: {
      accountPrivate: false,
      profileVisibility: 'everyone',
      locationVisibility: 'city',
    },
    onOpenPrivacy: fn(),
    onPatch: fn(),
    onCaptureLocation: fn(() => Promise.resolve()),
    onSave: fn(() => Promise.resolve()),
    onCancel: fn(),
  },
} satisfies Meta<typeof ProfileDetailsScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The person's saved details: city, region and country with who sees them
 * on the profile and the way to change that; whether this device's location
 * is used to match nearby players (off here); play style; and Save details
 * at the end.
 */
export const Filled: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('profile-location-audience')
    ).toHaveTextContent(
      'Everyone sees your city, region and country on your profile.'
    );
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

/** The device has not read the person's location or sharing settings yet. */
export const Loading: Story = {
  args: { draft: EMPTY, loading: true, privacy: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('profile-details-save')
    ).toBeDisabled();
    await expect(canvas.queryByTestId('profile-location-audience')).toBeNull();
    await expect(canvas.queryByTestId('profile-nearby-status')).toBeNull();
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

/**
 * This device's location is in use for nearby players: the group says On,
 * offers Update location, and Stop using my location turns it off.
 */
export const WithCoordinates: Story = {
  args: {
    draft: { ...FILLED, latMicros: 45_517_000, lngMicros: -122_650_000 },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('profile-nearby-status')
    ).toHaveTextContent(/^On\./);
    await expect(
      canvas.getByRole('button', { name: 'Update location' })
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Stop using my location' })
    );
    await expect(args.onPatch).toHaveBeenCalledWith({
      latMicros: null,
      lngMicros: null,
    });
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
      timezone: 'America/Toronto',
    },
  },
};

/** Use current location is asking the device where it is. */
export const DetectingLocation: Story = {
  args: { onCaptureLocation: never() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Use current location' })
    );
    outlastLoadingDelay(canvasElement);
    await expect(
      await canvas.findByRole('button', { name: 'Detecting location…' })
    ).toBeVisible();
  },
};

/** A captured location stays in the draft until the person saves it. */
export const LocationCaptured: Story = {
  render: (args) => {
    const [draft, setDraft] = createSignal(args.draft);
    const capture = async () => {
      await args.onCaptureLocation();
      setDraft((before) => ({
        ...before,
        latMicros: 45_517_000,
        lngMicros: -122_650_000,
      }));
    };
    return (
      <ProfileDetailsScreenView
        draft={draft()}
        geolocationSupported={args.geolocationSupported}
        privacy={args.privacy}
        onOpenPrivacy={args.onOpenPrivacy}
        onCaptureLocation={capture}
        onSave={args.onSave}
        onCancel={args.onCancel}
        onPatch={(patch) => setDraft((before) => ({ ...before, ...patch }))}
      />
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Use current location' })
    );
    await expect(args.onCaptureLocation).toHaveBeenCalledOnce();
    await expect(
      await canvas.findByTestId('profile-location-feedback')
    ).toHaveTextContent('Location added. Save details to keep it.');
    await expect(
      canvas.getByRole('button', { name: 'Update location' })
    ).toBeVisible();
  },
};

/** A location permission failure stays beside the control that can retry it. */
export const LocationDenied: Story = {
  args: {
    onCaptureLocation: fn(() => Promise.reject(new Error('denied'))),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Use current location' })
    );
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Could not access your location. Check location permissions.'
    );
  },
};

/** A device that cannot tell where it is says so instead of offering a capture that must fail. */
export const LocationUnsupported: Story = {
  args: { geolocationSupported: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('profile-nearby-unsupported')
    ).toHaveTextContent('This device cannot share its location.');
    await expect(
      canvas.queryByRole('button', { name: 'Use current location' })
    ).toBeNull();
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
      "Couldn't save your details"
    );
    await expect(canvas.getByRole('textbox', { name: 'City' })).toHaveValue(
      'Portland'
    );
    await expect(
      canvas.getByRole('button', { name: 'Save details' })
    ).toBeEnabled();
  },
};
