import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PushSettingsSection } from './push-settings-section';
import { PushSwitchContext } from './push-switch-context';
import { PushSwitchRow } from './push-switch-row';
import Example, { storyPush } from './push-switch-row.example';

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
