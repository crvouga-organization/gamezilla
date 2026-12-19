import { EmptyState } from '@pkgs/ui-root-client-ts/empty-state';
import { GamesArt } from '@pkgs/ui-root-client-ts/illustration';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { createJSXDecorator } from 'storybook-solidjs-vite';
import { Page } from './semantic-page';

const withScreenBehind = createJSXDecorator((Story) => (
  <Page purpose="editor" route="spaces" trail={[{ name: 'Spaces' }]}>
    <EmptyState
      icon={GamesArt}
      title="No spaces yet"
      body="Start one and invite your friends to play."
      action={{ label: 'Start a space', onClick: fn() }}
    />
    <Story />
  </Page>
));

import { Refusal } from './semantic-surface';

const signIn = fn().mockName('denial.action');

const meta = {
  id: 'screens-permissions-denial-modal',
  title: 'Organisms/Refusal',
  component: Refusal,
  tags: ['autodocs'],
  decorators: [withScreenBehind],
  parameters: { appRouter: true, controls: { exclude: ['denial'] } },
  args: {
    visible: true,
    onDismiss: fn(),
    denial: {
      subject: 'permission',
      title: 'Get Plus to host more spaces',
      body: 'You can host one space at a time. Stop it to start another, or get Plus to host as many as you like.',
      action: { label: 'See plans', onPress: signIn },
      dataSet: { testid: 'hosting-denied', reason: 'limit_reached' },
    },
  },
} satisfies Meta<typeof Refusal>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A refused attempt with a configured way forward beside "Not now". */
export const WithWayForward: Story = {};

/** A refusal that unlocks nothing: only an explanation and "OK". */
export const WithoutWayForward: Story = {
  args: {
    denial: {
      subject: 'permission',
      title: 'Finish your current multiplayer game first',
      dataSet: { testid: 'permission-denial', reason: 'limit_reached' },
    },
  },
};

/** A used-up quota: the body says when it resets, with the upgrade offered. */
export const QuotaReset: Story = {
  args: {
    denial: {
      subject: 'quota',
      title: "You've used this for now",
      body: 'Resets in 4 h',
      action: { label: 'Sign in', onPress: signIn },
      dataSet: { testid: 'permission-denial', reason: 'quota_exhausted' },
    },
  },
};

/** Taking the way forward closes the modal first, then runs the unlock once. */
export const TakeTheWayForward: Story = {
  play: async ({ args, canvasElement }) => {
    signIn.mockClear();
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'See plans' })
    );
    await expect(args.onDismiss).toHaveBeenCalledTimes(1);
    await expect(signIn).toHaveBeenCalledTimes(1);
  },
};
