import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { MainMenuScreen } from './index';
import Example from './main-menu-screen.example';

const meta = {
  id: 'templates-main-menu',
  title: 'Templates/MainMenuScreen',
  component: MainMenuScreen,
  tags: ['autodocs'],
} satisfies Meta;
export default meta;

export const States: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <Example />,
};

/** Desktop tiles collapse to the same list on smaller screens. */
export const Tiles: StoryObj = {
  render: () => <Example wideLayout="tiles" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('listitem')).toHaveLength(4);
    await expect(
      canvas.getByRole('button', { name: /Coming soon/ })
    ).toBeDisabled();
  },
};

/** A selection updates the menu in place, preserving the keyboard position. */
export const SelectMode: StoryObj = {
  render: () => <Example wideLayout="grid" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const game = canvas.getByRole('button', { name: /Four in a row/ });
    await userEvent.click(game);
    const mode = await canvas.findByRole('button', { name: 'Puzzles' });
    mode.focus();
    await userEvent.keyboard('{Enter}');
    await expect(mode).toHaveAttribute('aria-pressed', 'true');
    await expect(mode).toHaveFocus();
  },
};
