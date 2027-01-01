import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PushSettingsSection } from './push-settings-section';
import { PushSwitchContext } from './push-switch-context';
import { PushSwitchRow } from './push-switch-row';
import Example, {
  storyOtherDevices,
  storyPush,
} from './push-switch-row.example';

const meta = {
  id: 'push-switch-row',
  title: 'Screens/Notifications/Device switch',
  component: PushSwitchRow,
  tags: ['autodocs'],
} satisfies Meta;
export default meta;

/**
 * Off, on, not known yet, and could not be turned on. Then the two things
 * that stand in the way, each with what to do about it and no switch.
 */
export const States: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <Example />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const [off, on, checking] = canvas.getAllByRole('switch', {
      name: 'Notify me on this device',
    });
    await expect(on).toHaveAttribute('aria-checked', 'true');
    await expect(checking).toBeDisabled();
    await expect(off).toHaveAttribute('aria-checked', 'false');
    if (off) await userEvent.click(off);
    await expect(off).toHaveAttribute('aria-checked', 'true');
    await expect(
      within(canvas.getByTestId('notify-failed')).getByText(
        'Couldn’t turn on. Try again.'
      )
    ).toBeVisible();
  },
};

export const QuietHours: StoryObj = {
  render: () => {
    const push = storyPush('on');
    return (
      <PushSwitchContext value={() => ({ ...push, otherDevices: () => true })}>
        <PushSettingsSection />
      </PushSwitchContext>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const quiet = await canvas.findByRole('switch', { name: 'Quiet hours' });
    await userEvent.click(quiet);
    await expect(quiet).toHaveAttribute('aria-checked', 'true');
    await expect(
      canvas.getByText('Turn off notifications on all devices')
    ).toBeVisible();
  },
};

export const TurningOffEverywhere: StoryObj = {
  render: () => {
    const push = {
      ...storyPush('on'),
      otherDevices: () => true,
      pending: () => 'everywhere' as const,
    };
    return (
      <PushSwitchContext value={() => push}>
        <PushSettingsSection />
      </PushSwitchContext>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const local = canvas.getByRole('switch', {
      name: 'Notify me on this device',
    });
    await expect(local).toHaveAttribute('aria-checked', 'true');
    await expect(local).toBeDisabled();
    await expect(
      canvas.getByRole('switch', { name: 'Quiet hours' })
    ).toBeDisabled();
    await expect(
      canvas.getByRole('button', {
        name: /Turning off notifications on all devices/,
      })
    ).toBeDisabled();
  },
};

export const RetryEverywhereWhileBlocked: StoryObj = {
  render: () => {
    let attempts = 0;
    const push = storyOtherDevices('denied', async () => {
      if (++attempts === 1) throw new Error('Change refused');
    });
    return (
      <PushSwitchContext value={() => push}>
        <PushSettingsSection />
      </PushSwitchContext>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', {
        name: /Turn off notifications on all devices/,
      })
    );
    const retry = await canvas.findByRole('button', { name: /Try again/ });
    await expect(retry).toHaveTextContent(
      'Couldn’t turn off notifications on all devices.'
    );
    await userEvent.click(retry);
    await expect(retry).not.toBeInTheDocument();
    await expect(
      canvas.getByText('Blocked. Allow notifications in your browser settings.')
    ).toBeVisible();
  },
};
