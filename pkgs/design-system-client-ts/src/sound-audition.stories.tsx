import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SoundAuditionHost } from './sound-audition';
import { AuditionDeck } from './sound-audition.example';

const meta = {
  id: 'foundations-sound-audition',
  title: 'Foundations/SoundAudition',
  component: SoundAuditionHost,
  tags: ['autodocs'],
  parameters: { liveAudio: true },
} satisfies Meta<typeof SoundAuditionHost>;

export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

/** Full semantic sound design system workbench: perceptual volume curve, bus mixer, and 7-tier loudness ladder. */
export const Console: Story = {
  render: () => (
    <SoundAuditionHost>
      {(theme, change, controls) => (
        <AuditionDeck
          theme={theme}
          onThemeChange={change}
          controls={controls}
          initialTab="overview"
        />
      )}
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

/** Side-by-side paired comparisons verifying directional symmetry, contrast, and action-sound fit. */
export const PairedComparisons: Story = {
  render: () => (
    <SoundAuditionHost>
      {(theme, change, controls) => (
        <AuditionDeck
          theme={theme}
          onThemeChange={change}
          controls={controls}
          initialTab="pairs"
        />
      )}
    </SoundAuditionHost>
  ),
};

/** Real interactive Design System components wired live to the Semantic Sound Engine. */
export const LiveComponents: Story = {
  render: () => (
    <SoundAuditionHost>
      {(theme, change, controls) => (
        <AuditionDeck
          theme={theme}
          onThemeChange={change}
          controls={controls}
          initialTab="components"
        />
      )}
    </SoundAuditionHost>
  ),
};

/** Filterable catalog of all 127 semantic events across UI, Game, and Ambience with individual take audition. */
export const CompleteCatalog: Story = {
  render: () => (
    <SoundAuditionHost>
      {(theme, change, controls) => (
        <AuditionDeck
          theme={theme}
          onThemeChange={change}
          controls={controls}
          initialTab="catalog"
        />
      )}
    </SoundAuditionHost>
  ),
};

/** Timed multi-beat game arcs, 8-step puzzle streak, ocean ambience ducking, echo dedup, and silent baseline checks. */
export const JourneysAndStress: Story = {
  render: () => (
    <SoundAuditionHost>
      {(theme, change, controls) => (
        <AuditionDeck
          theme={theme}
          onThemeChange={change}
          controls={controls}
          initialTab="journeys"
        />
      )}
    </SoundAuditionHost>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('sound-audition-deck')
    ).toBeInTheDocument();
    const silentBtn = await canvas.findByRole('button', {
      name: 'ui.tab',
    });
    await userEvent.click(silentBtn);
    await expect(await canvas.findByTestId('audition-trace')).toHaveTextContent(
      'SKIP [silent-event]'
    );
  },
};
