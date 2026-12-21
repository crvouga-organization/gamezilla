import { outlastLoadingDelay } from '@pkgs/ui-semantic-client-ts/testing/examples';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { REPLAY, userDetail } from './synthetic-population.example';
import { SyntheticUserReplayScreenView } from './synthetic-user-replay-screen-view';

const meta = {
  id: 'screens-admin-synthetic-user-replay',
  title: 'Screens/Admin/Synthetic user replay',
  component: SyntheticUserReplayScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['user', 'result', 'denial'] },
  },
  args: {
    user: userDetail(),
    result: null,
    onReplay: fn(() => Promise.resolve(undefined)),
  },
} satisfies Meta<typeof SyntheticUserReplayScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Before the first replay: the screen says what replaying shows, beside the button. */
export const NotReplayed: Story = {};

/**
 * After a replay: the answer in a sentence (one choice changed, one could
 * not be checked), then each decision with what the policy now chooses.
 */
export const Replayed: Story = { args: { result: REPLAY } };

const REPRODUCED = REPLAY.decisions.filter(
  (decision) => decision.result?.matches === true
);

/** Every recorded choice is made again: the sentence says so. */
export const AllReproduced: Story = {
  args: {
    result: {
      ...REPLAY,
      examined: REPRODUCED.length,
      reproduced: REPRODUCED.length,
      changed: 0,
      unavailable: 0,
      decisions: REPRODUCED,
    },
  },
};

/** More decisions were examined than are listed: the count says so. */
export const LatestDecisionsOnly: Story = {
  args: {
    result: {
      ...REPLAY,
      examined: 64,
      reproduced: 51,
      changed: 9,
      unavailable: 4,
    },
  },
};

/** A replay that found no recorded decisions. */
export const NoDecisions: Story = {
  args: {
    result: {
      ...REPLAY,
      examined: 0,
      reproduced: 0,
      changed: 0,
      unavailable: 0,
      decisions: [],
    },
  },
};

const REPLAY_BUTTON = { name: 'Replay decisions' };

/** A replay is running: the button shows progress. */
export const Replaying: Story = {
  args: { onReplay: fn(() => new Promise<void>(() => undefined)) },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', REPLAY_BUTTON));
    await expect(args.onReplay).toHaveBeenCalledTimes(1);
    outlastLoadingDelay(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('synthetic-population-replay')).toHaveAttribute(
        'aria-busy',
        'true'
      )
    );
  },
};

/** The replay failed: a toast says so and offers Try again. */
export const ReplayFailed: Story = {
  args: {
    onReplay: fn(() =>
      Promise.reject(
        new Error('The change could not be made. Refresh and try again.')
      )
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', REPLAY_BUTTON));
    const page = within(canvasElement.ownerDocument.body);
    await expect(await page.findByTestId('toast')).toHaveTextContent(
      "Couldn't replay decisions"
    );
    await expect(page.getByTestId('toast-retry')).toBeVisible();
  },
};

/** A person without replay: the denial replaces the screen. */
export const Denied: Story = {
  args: {
    user: undefined,
    denial: {
      subject: 'permission',
      title: 'This page is for our team',
      body: 'Everything else in the app is still open to you.',
      dataSet: {
        testid: 'synthetic-population-replay-denied',
        reason: 'not_granted',
      },
    },
  },
};
