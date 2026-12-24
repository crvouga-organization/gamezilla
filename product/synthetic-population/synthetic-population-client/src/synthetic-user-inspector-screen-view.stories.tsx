import { outlastLoadingDelay } from '@platform/ui-semantic-client/testing/examples';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  before,
  OBSERVED_AT_MS,
  SNAPSHOT,
  userDetail,
} from './synthetic-population.example';
import { SyntheticUserInspectorScreenView } from './synthetic-user-inspector-screen-view';

const meta = {
  id: 'screens-admin-synthetic-user-inspector',
  title: 'Screens/Admin/Synthetic user inspector',
  component: SyntheticUserInspectorScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['user', 'snapshot', 'denial'] },
  },
  args: {
    user: userDetail(),
    snapshot: SNAPSHOT,
    loading: false,
    failed: false,
    onRefresh: fn(),
    onInspect: fn(async () => undefined),
  },
} satisfies Meta<typeof SyntheticUserInspectorScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * A current capture: how old it is, where the Synthetic User is, what it
 * just did, what it can press, and the sanitized markup last.
 */
export const Captured: Story = {};

/** No capture for this session yet: only the request. */
export const NotCaptured: Story = { args: { snapshot: null } };

/**
 * A later read failed: the capture stays, under a notice that it may be
 * out of date.
 */
export const Failed: Story = { args: { failed: true } };

/** The first read is under way: the header's Refresh shows it. */
export const Loading: Story = {
  args: { user: undefined, snapshot: null, loading: true },
};

/** The first read failed: only the retry and the request for a capture. */
export const FailedFirstRead: Story = {
  args: { user: undefined, snapshot: null, failed: true },
};

/**
 * A capture was asked for and the app has not answered yet: the screen says
 * when it was requested and keeps the older capture meanwhile.
 */
export const WaitingForCapture: Story = {
  args: { requestedAt: before(2 * 1_000) },
};

/** The first capture of a session was asked for and has not arrived. */
export const WaitingForFirstCapture: Story = {
  args: { snapshot: null, requestedAt: before(90 * 1_000) },
};

/** A capture whose last action failed: the failure is marked. */
export const ActionFailed: Story = {
  args: {
    snapshot: {
      ...SNAPSHOT,
      actions: [
        ...SNAPSHOT.actions,
        {
          atMs: OBSERVED_AT_MS - 10_500,
          action: 'testId("game-session-board-column-4"): tap',
          outcome: 'failed',
        },
      ],
    },
  },
};

const CAPTURE = { name: 'Capture live DOM' };

/** A capture was asked for and is on its way: the button shows progress. */
export const CaptureRequesting: Story = {
  args: {
    snapshot: null,
    onInspect: fn(() => new Promise<void>(() => undefined)),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', CAPTURE));
    await expect(args.onInspect).toHaveBeenCalledTimes(1);
    outlastLoadingDelay(canvasElement);
    await waitFor(() =>
      expect(
        canvas.getByTestId('synthetic-population-inspect')
      ).toHaveAttribute('aria-busy', 'true')
    );
  },
};

/** The capture request went through: a toast says so. */
export const CaptureRequested: Story = {
  args: { snapshot: null },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', CAPTURE));
    await expect(args.onInspect).toHaveBeenCalledTimes(1);
    const page = within(canvasElement.ownerDocument.body);
    await expect(await page.findByTestId('toast')).toHaveTextContent(
      'Capture requested'
    );
  },
};

/** The capture request was refused: a toast says so and offers Try again. */
export const CaptureFailed: Story = {
  args: {
    snapshot: null,
    onInspect: fn(async () => {
      throw new Error('fetch failed: 503');
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', CAPTURE));
    const page = within(canvasElement.ownerDocument.body);
    await expect(await page.findByTestId('toast')).toHaveTextContent(
      "Couldn't request a capture"
    );
    await expect(page.getByTestId('toast-retry')).toBeVisible();
  },
};

/** A person without inspect: the denial replaces the screen. */
export const Denied: Story = {
  args: {
    user: undefined,
    snapshot: null,
    denial: {
      subject: 'permission',
      title: 'This page is for our team',
      body: 'Everything else in the app is still open to you.',
      dataSet: {
        testid: 'synthetic-population-inspect-denied',
        reason: 'not_granted',
      },
    },
  },
};

/** The capture was taken before the Synthetic User did anything. */
export const NothingDoneYet: Story = {
  args: { snapshot: { ...SNAPSHOT, actions: [] } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('No actions in this capture')
    ).toBeVisible();
  },
};
