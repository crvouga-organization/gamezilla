import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SESSION_EVENTS, userDetail } from './synthetic-population.example';
import { SyntheticUserEventsScreenView } from './synthetic-user-events-screen-view';

const meta = {
  id: 'screens-admin-synthetic-user-events',
  title: 'Screens/Admin/Synthetic user events',
  component: SyntheticUserEventsScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['user', 'events', 'denial'] },
  },
  args: {
    user: userDetail(),
    events: SESSION_EVENTS,
    loading: false,
    failed: false,
    onRefresh: fn(),
  },
} satisfies Meta<typeof SyntheticUserEventsScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Tobi_plays's recorded events, newest first. */
export const Populated: Story = {};

/** The first read is under way. */
export const Loading: Story = {
  args: { user: undefined, events: undefined, loading: true },
};

/** A live update is rereading: the rows stay and the header says so. */
export const Refreshing: Story = { args: { loading: true } };

/** The first read failed: the retry reads again. */
export const Failed: Story = { args: { events: undefined, failed: true } };

/**
 * A later read failed: the last events read stay, under a notice that the
 * timeline may be out of date.
 */
export const FailedKeepsRows: Story = { args: { failed: true } };

/** A Synthetic User that has recorded nothing yet. */
export const Empty: Story = { args: { events: [] } };

/** The read returned as many events as it may: the count says older ones exist. */
export const OlderEventsNotShown: Story = { args: { capped: true } };

/**
 * An event opened: when it was recorded, the worker, version and
 * correlation it belongs to, and what it recorded, read-only.
 */
export const EventOpened: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByLabelText('Open GameStarted'));
    await expect(
      await canvas.findByTestId('synthetic-population-event-context')
    ).toBeVisible();
  },
};

/** A person without inspect: the denial replaces the screen. */
export const Denied: Story = {
  args: {
    user: undefined,
    events: undefined,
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
