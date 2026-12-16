import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SoundAuditionHost } from './sound-audition';
import { AuditionDeck } from './sound-audition.example';

const meta = {
  id: 'foundations-sound-audition',
  title: 'Foundations/SoundAudition',
  component: SoundAuditionHost,
  tags: ['autodocs'],
} satisfies Meta<typeof SoundAuditionHost>;

export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

export const Console: Story = {
  render: () => (
    <SoundAuditionHost>
      {(theme, change) => <AuditionDeck theme={theme} onThemeChange={change} />}
    </SoundAuditionHost>
  ),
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
