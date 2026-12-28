import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { Page } from './semantic-page';
import { Activity } from './semantic-session';
import { Restriction } from './semantic-state';

const friends = {
  route: 'friends',
  parent: 'Friends',
  title: 'Find friends',
  description: 'Search by name or player ID to send a friend request.',
};
const puzzles = {
  route: 'puzzles',
  parent: 'Puzzles',
  title: 'Daily Puzzles',
  description: 'Practice tactics with a fresh set of positions every day.',
};
const catalogue = {
  route: 'puzzles-import',
  parent: 'Puzzle catalogue',
  title: 'Load puzzles',
  description: 'Import positions from a file into the shared puzzle catalogue.',
};

const meta = {
  id: 'screens-permissions-denial',
  title: 'Organisms/Restriction',
  component: Restriction,
  tags: ['autodocs'],
  render: (args) => {
    const task =
      args.denial.subject === 'friends'
        ? friends
        : args.denial.subject === 'quota'
          ? puzzles
          : catalogue;
    return (
      <Page purpose="editor" route={task.route} trail={[{ name: task.parent }]}>
        <Activity
          purpose="task"
          inDocument
          route={task.route + '-task'}
          title={task.title}
          description={task.description}
          decision={null}
        >
          <Restriction {...args} />
        </Activity>
      </Page>
    );
  },
  parameters: { appRouter: true, controls: { exclude: ['denial'] } },
} satisfies Meta<typeof Restriction>;
export default meta;
type Story = StoryObj<typeof meta>;

const signIn = fn().mockName('denial.action');

/** An anonymous person reaches an account-only feature; the way forward is signing in. */
export const RequiresAccount: Story = {
  args: {
    denial: {
      subject: 'friends',
      title: 'Sign in to add friends',
      body: 'Friends let you find each other and jump into shared spaces.',
      action: { label: 'Sign in', onPress: signIn },
      dataSet: { testid: 'permission-denial', reason: 'requires_account' },
    },
  },
};

/** A usage quota ran out; the copy says when it resets and offers the upgrade. */
export const QuotaExhausted: Story = {
  args: {
    denial: {
      subject: 'quota',
      title: "You've hit today's puzzle limit",
      body: 'Sign in free for unlimited puzzles, or come back tomorrow.',
      action: { label: 'Sign in', onPress: signIn },
      dataSet: { testid: 'permission-denial', reason: 'quota_exhausted' },
    },
  },
};

/** A denial with nothing to unlock: no action, only an explanation. */
export const NotGranted: Story = {
  args: {
    denial: {
      subject: 'permission',
      title: 'Only the puzzle team can load puzzles',
      dataSet: { testid: 'permission-denial', reason: 'not_granted' },
    },
  },
};

/** The inline form, for a denial inside a card or form instead of a whole screen. */
export const Compact: Story = {
  args: { ...RequiresAccount.args, scope: 'task' },
};

/** Pressing the way forward runs the configured unlock exactly once. */
export const TakeTheWayForward: Story = {
  args: RequiresAccount.args,
  play: async ({ canvasElement }) => {
    signIn.mockClear();
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Sign in' })
    );
    await expect(signIn).toHaveBeenCalledTimes(1);
  },
};
