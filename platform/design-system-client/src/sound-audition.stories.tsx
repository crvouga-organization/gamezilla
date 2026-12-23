import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SoundAuditionHost } from './sound-audition';
import { AuditionDeck } from './sound-audition.example';

const meta = {
  id: 'foundations-sound-audition',
  title: 'Foundations/SoundAudition',
  component: SoundAuditionHost,
  tags: ['autodocs'],
  argTypes: {
    children: { table: { disable: true } },
  },
  parameters: {
    liveAudio: true,
  },
} satisfies Meta<typeof SoundAuditionHost>;

export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

export const Console: Story = {
  render: () => (
    <SoundAuditionHost>
      {(controls) => <AuditionDeck controls={controls} view="console" />}
    </SoundAuditionHost>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('sound-audition-deck')
    ).toBeInTheDocument();
    const themeSwitch = await canvas.findByRole('switch', {
      name: 'Light theme resin palette',
    });
    await expect(themeSwitch).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(themeSwitch);
    await expect(themeSwitch).toHaveAttribute('aria-checked', 'true');
  },
};

export const PairedComparisons: Story = {
  render: () => (
    <SoundAuditionHost>
      {(controls) => <AuditionDeck controls={controls} view="pairs" />}
    </SoundAuditionHost>
  ),
};

export const LiveComponents: Story = {
  render: () => (
    <SoundAuditionHost>
      {(controls) => <AuditionDeck controls={controls} view="components" />}
    </SoundAuditionHost>
  ),
};

export const CompleteCatalog: Story = {
  render: () => (
    <SoundAuditionHost>
      {(controls) => <AuditionDeck controls={controls} view="catalog" />}
    </SoundAuditionHost>
  ),
};

export const JourneysAndStress: Story = {
  render: () => (
    <SoundAuditionHost>
      {(controls) => <AuditionDeck controls={controls} view="journeys" />}
    </SoundAuditionHost>
  ),
};
