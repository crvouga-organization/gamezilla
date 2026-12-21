import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  SETTINGS_FRAME_HTML as FRAME_HTML,
  SPACES_FRAME_HTML,
} from '@pkgs/ui-devtools-client-ts/testing/examples';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { LiveWatchScreenView } from './live-watch-screen-view';
import {
  face,
  OBSERVED_AT,
  ONLINE_NOW,
  onlineEntry,
} from './online-now.example';

const NIGHTOWL = present(ONLINE_NOW[1], 'ONLINE_NOW[1]');
const LENA = present(ONLINE_NOW[2], 'ONLINE_NOW[2]');
const SAM = present(ONLINE_NOW[5], 'ONLINE_NOW[5]');
const FRAME = { html: FRAME_HTML, capturedAtMs: Date.parse(OBSERVED_AT) };
const SPACES_FRAME = {
  html: SPACES_FRAME_HTML,
  capturedAtMs: Date.parse(OBSERVED_AT),
};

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
    state: { kind: 'watching', entry: NIGHTOWL, frame: FRAME },
    canControl: true,
    onControlPanel: fn(),
    onRetry: fn(),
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
    const stop = await canvas.findByRole('button', { name: 'Stop watching' });
    await userEvent.click(stop);
    await expect(args.onBack).toHaveBeenCalled();
  },
};

/** Watching a Synthetic User: its screen as it browses Spaces, and its control panel. */
export const WatchingSyntheticUser: Story = {
  args: { state: { kind: 'watching', entry: LENA, frame: SPACES_FRAME } },
};

/** A viewer who may watch but not control: no control panel is offered. */
export const ViewOnly: Story = {
  args: {
    canControl: false,
    state: { kind: 'watching', entry: LENA, frame: SPACES_FRAME },
  },
};

/**
 * Their pictures stopped arriving (their app is in the background or lost
 * its connection): the last one stays, marked "Not updating" with its age
 * instead of "Live".
 */
export const ScreenStoppedUpdating: Story = {
  args: {
    state: {
      kind: 'watching',
      entry: LENA,
      frame: {
        html: SPACES_FRAME_HTML,
        capturedAtMs: SPACES_FRAME.capturedAtMs - 180_000,
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const stalled = await canvas.findByText('Not updating');
    await expect(stalled).toBeVisible();
  },
};

/** The watch has started; the first picture of their screen is on its way. */
export const WaitingForScreen: Story = {
  args: { state: { kind: 'watching', entry: LENA, frame: null } },
};

/** Opening the watch: nothing is known yet. */
export const Loading: Story = { args: { state: { kind: 'loading' } } };

/** The watch could not be read; try again is offered. */
export const Failed: Story = { args: { state: { kind: 'failed' } } };

/** The one watched closed the app: watching stopped, and the way back. */
export const UserWentOffline: Story = {
  args: { state: { kind: 'offline', username: 'nightowl_88' } },
};

/**
 * Watching a paused Synthetic User: its panel says it is paused and what
 * that means for what the screen will show.
 */
export const WatchingPausedSyntheticUser: Story = {
  args: {
    state: {
      kind: 'watching',
      entry: { ...SAM, place: 'spaces' },
      frame: SPACES_FRAME,
    },
  },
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
        kind: 'synthetic',
        syntheticUserId: LENA.syntheticUserId,
        avatarConfig: face('thumbs', 'a7c31e90d2b4'),
        place: 'space',
        activity: 'playing',
        game: 'Battleship: Salvo with extended fleets and fog of war',
      }),
      frame: FRAME,
    },
  },
};

/** A person without permission to watch: the denial replaces the screen. */
export const Denied: Story = {
  args: {
    state: { kind: 'loading' },
    canControl: false,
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
