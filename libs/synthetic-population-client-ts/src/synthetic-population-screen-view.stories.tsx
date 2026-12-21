import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { EMPTY_OVERVIEW, OVERVIEW } from './synthetic-population.example';
import { SyntheticPopulationScreenView } from './synthetic-population-screen-view';

const meta = {
  id: 'screens-admin-synthetic-population',
  title: 'Screens/Admin/Synthetic population',
  component: SyntheticPopulationScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['denial', 'overview'] },
  },
  args: {
    overview: OVERVIEW,
    loading: false,
    failed: false,
    canConfigure: true,
    onRefresh: fn(),
    onOpen: fn(),
  },
} satisfies Meta<typeof SyntheticPopulationScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * An operator's Synthetic Population panel: the population's state in one
 * line, then the Synthetic Users, the workers counted by health, the latest
 * recorded event, and the population settings.
 */
export const Operator: Story = {};

/** A person who may observe but not configure: no way to the settings form. */
export const ViewOnly: Story = { args: { canConfigure: false } };

/** The first read is under way: the links are already there to open. */
export const Loading: Story = { args: { overview: undefined, loading: true } };

/** A live update is rereading: the state stays and the header's Refresh shows it. */
export const Refreshing: Story = { args: { loading: true } };

/**
 * The first read failed: the panel says so with a retry and its links keep
 * their plain descriptions.
 */
export const Failed: Story = {
  args: { overview: undefined, failed: true },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Try again' })
    );
    await expect(args.onRefresh).toHaveBeenCalled();
  },
};

/**
 * A later read failed: the last state read stays, without claiming to be
 * current, under a notice that it may be out of date.
 */
export const FailedKeepsState: Story = { args: { failed: true } };

/** Nothing is running: no Synthetic User is wanted and no worker reports. */
export const NothingRunning: Story = { args: { overview: EMPTY_OVERVIEW } };

/** A person without permission: the denial replaces the panel. */
export const Denied: Story = {
  args: {
    overview: undefined,
    canConfigure: false,
    denial: {
      subject: 'permission',
      title: 'This page is for our team',
      body: 'Everything else in the app is still open to you.',
      dataSet: { testid: 'synthetic-population-denied', reason: 'not_granted' },
    },
  },
};
