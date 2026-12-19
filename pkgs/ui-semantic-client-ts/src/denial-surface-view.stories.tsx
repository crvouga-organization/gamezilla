import { StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { createJSXDecorator } from 'storybook-solidjs-vite';

const withScreen = createJSXDecorator((Story) => (
  <StackVertical padding="lg" minHeight="screen">
    <Story />
  </StackVertical>
));

import { Restriction } from './semantic-state';

const meta = {
  id: 'screens-permissions-denial',
  title: 'Organisms/Restriction',
  component: Restriction,
  tags: ['autodocs'],
  decorators: [withScreen],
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
