import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SESSION_EVENTS } from './synthetic-population.example';
import { SyntheticPopulationEventsScreenView } from './synthetic-population-events-screen-view';

const meta = {
  id: 'screens-admin-synthetic-population-events',
  title: 'Screens/Admin/Synthetic population events',
  component: SyntheticPopulationEventsScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['events', 'denial'] },
  },
  args: {
    events: SESSION_EVENTS,
    loading: false,
    failed: false,
    onRefresh: fn(),
    onOpenUser: fn(),
  },
} satisfies Meta<typeof SyntheticPopulationEventsScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * What the population recorded, newest first and timed to the second, each
 * with the Synthetic User and worker it belongs to.
 */
export const Populated: Story = {};

/** The first read is under way. */
export const Loading: Story = { args: { events: undefined, loading: true } };

/** A live update is rereading: the rows stay and the header says so. */
export const Refreshing: Story = { args: { loading: true } };

/** The first read failed: the retry reads again. */
export const Failed: Story = { args: { events: undefined, failed: true } };

/**
 * A later read failed: the last events read stay, under a notice that the
 * timeline may be out of date.
 */
export const FailedKeepsRows: Story = { args: { failed: true } };

/** Nothing recorded yet. */
export const Empty: Story = { args: { events: [] } };

/**
 * An event opened: when it was recorded, the Synthetic User, worker,
 * version and correlation it belongs to, and what it recorded, read-only.
 */
export const EventOpened: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByLabelText('Open MoveSubmitted'));
    await expect(
      await canvas.findByTestId('synthetic-population-event-context')
    ).toBeVisible();
  },
};

/** An opened event leads to the control panel of its Synthetic User. */
export const EventLeadsToItsSyntheticUser: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByLabelText('Open MoveSubmitted'));
    await userEvent.click(
      await canvas.findByTestId('synthetic-population-event-user')
    );
    await expect(args.onOpenUser).toHaveBeenCalledWith(
      SESSION_EVENTS[0]?.user_id
    );
  },
};

/** The read returned as many events as it may: the count says older ones exist. */
export const OlderEventsNotShown: Story = { args: { capped: true } };

/** A search narrows the timeline and the count says how many match. */
export const SearchNarrows: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText('Find events'), 'matchmaking');
    await expect(
      await canvas.findByText('2 of 13 events match “matchmaking”')
    ).toBeVisible();
  },
};

/** A search that matches no event name or id: the empty state names it. */
export const SearchMatchesNothing: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText('Find events'), 'Resigned');
    await expect(
      await canvas.findByText('No events match “Resigned”')
    ).toBeVisible();
  },
};

/** A person without permission: the denial replaces the screen. */
export const Denied: Story = {
  args: {
    events: undefined,
    denial: {
      subject: 'permission',
      title: 'This page is for our team',
      body: 'Everything else in the app is still open to you.',
      dataSet: { testid: 'synthetic-population-denied', reason: 'not_granted' },
    },
  },
};
