import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { Preferences } from './preferences';
import { SoundAuditionExample } from './sound-audition.example';

const meta = {
  id: 'foundations-sound-audition',
  title: 'Foundations/SoundAudition',
  component: Preferences,
  tags: ['autodocs'],
} satisfies Meta<typeof Preferences>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Console: Story = {
  render: () => <SoundAuditionExample />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('sound-audition-deck')
    ).toBeInTheDocument();
    const silentBtn = await canvas.findByRole('button', {
      name: 'ui.connection-lost',
    });
    await userEvent.click(silentBtn);
    const themeSwitch = await canvas.findByRole('switch', {
      name: 'Light theme resin palette',
    });
    await expect(themeSwitch).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(themeSwitch);
    await expect(themeSwitch).toHaveAttribute('aria-checked', 'true');
  },
};
