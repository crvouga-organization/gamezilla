import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { Tabs } from './index';
import Example, { RightToLeftTabs } from './tabs.example';

const meta = {
  id: 'components-disclosure-tabs',
  title: 'Organisms/Tabs',
  component: Tabs,
  tags: ['autodocs'],
} satisfies Meta;
export default meta;

export const States: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <Example />,
};

export const RightToLeftOverflow: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <RightToLeftTabs />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = canvasElement.ownerDocument;
    const row = await canvas.findByRole('tablist', { name: 'Sections' });
    await page.fonts.ready;
    await expect(row.scrollWidth).toBeGreaterThan(row.clientWidth);
    const visible = async (name: string) => {
      const tab = await canvas.findByRole('tab', { name, selected: true });
      const box = tab.getBoundingClientRect();
      const bounds = row.getBoundingClientRect();
      await expect(box.left).toBeGreaterThanOrEqual(bounds.left - 0.5);
      await expect(box.right).toBeLessThanOrEqual(bounds.right + 0.5);
      for (const x of [box.left + 1, box.right - 1]) {
        const hit = page.elementFromPoint(x, box.top + box.height / 2);
        await expect(hit?.closest('[role="tab"]')).toBe(tab);
      }
      return tab;
    };
    (await visible('Stats')).focus({ preventScroll: true });
    await userEvent.keyboard('{ArrowLeft}');
    await expect(await visible('Activity')).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(await visible('Stats')).toHaveFocus();
  },
};
