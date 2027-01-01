import { present } from '@platform/assert-shared/present';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { LiveWatchScreenView } from './live-watch-screen-view';
import { face, ONLINE_NOW, onlineEntry } from './online-now.example';

const NIGHTOWL = present(ONLINE_NOW[1], 'ONLINE_NOW[1]');

const meta = {
  id: 'screens-admin-live-watch',
  title: 'Screens/Admin/Live watch',
  component: LiveWatchScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['state', 'denial'] },
  },
  args: {
    state: { kind: 'watching', entry: NIGHTOWL },
    onRetry: fn(async () => true),
    onBack: fn(),
  },
} satisfies Meta<typeof LiveWatchScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Watching a person live: whose session it is, what they are doing and
 * where, and Stop watching. A person's screen is never shown.
 */
export const Watching: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/Last report at/)).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Request update' })
    );
    await expect(args.onRetry).toHaveBeenCalledOnce();
    await expect(
      await canvas.findByText('Request sent. No newer report yet.')
    ).toBeVisible();
    const stop = await canvas.findByRole('button', { name: 'Stop watching' });
    await userEvent.click(stop);
    await expect(args.onBack).toHaveBeenCalled();
  },
};

/** Opening the watch: nothing is known yet. */
export const Loading: Story = { args: { state: { kind: 'loading' } } };

/** The watch could not be read; try again is offered. */
export const Failed: Story = { args: { state: { kind: 'failed' } } };

/** A failed update keeps the last known public activity with a retry. */
export const FailedKeepsActivity: Story = {
  args: { state: { kind: 'watching', entry: NIGHTOWL, stale: true } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('This may be out of date')
    ).toBeVisible();
    await expect(canvas.getByTestId('live-watch-place')).toHaveTextContent(
      'Settings'
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

/** The one watched closed the app: watching stopped, and the way back. */
export const UserWentOffline: Story = {
  args: { state: { kind: 'offline', username: 'nightowl_88' } },
};

/**
 * A link to a session that is not (or no longer) online: watching stopped,
 * without a name to show, and the way back.
 */
export const SessionNotFound: Story = {
  args: { state: { kind: 'offline', username: null } },
};

/** Long names and game names wrap instead of breaking the screen. */
export const LongContent: Story = {
  args: {
    state: {
      kind: 'watching',
      entry: onlineEntry(9, 'the_grand_strategist_of_rainy_tuesday_evenings', {
        avatarConfig: face('thumbs', 'a7c31e90d2b4'),
        place: 'space',
        activity: 'playing',
        game: 'Battleship: Salvo with extended fleets and fog of war',
      }),
    },
  },
};

/** A person without permission to watch: the denial replaces the screen. */
export const Denied: Story = {
  args: {
    state: { kind: 'loading' },
    denial: {
      subject: 'permission',
      title: 'This page is for our team',
      body: 'Everything else in the app is still open to you.',
      dataSet: {
        testid: 'observatory-watch-denied',
        reason: 'not_granted',
      },
    },
  },
};
