import { expect } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { MetricStrip } from './index';
import Example, { MetricStripOddCountExample } from './metric-strip.example';

const meta = {
  id: 'components-data-display-metricstrip',
  title: 'Molecules/MetricStrip',
  component: MetricStrip,
  tags: ['autodocs'],
} satisfies Meta;
export default meta;

export const States: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <Example />,
};

/** An odd number of figures: the last row stretches, so no cell is left empty. */
export const OddCount: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <MetricStripOddCountExample />,
  play: async ({ canvasElement }) => {
    const strip = canvasElement.querySelector('dl[aria-label="Puzzle record"]');
    if (!(strip instanceof HTMLElement)) throw new Error('strip not drawn');
    const tiles = Array.from(strip.children);
    const right = strip.getBoundingClientRect().right;
    const last = tiles.at(-1)?.getBoundingClientRect().right ?? 0;
    await expect(tiles).toHaveLength(5);
    await expect(Math.abs(right - last)).toBeLessThan(2);
  },
};
