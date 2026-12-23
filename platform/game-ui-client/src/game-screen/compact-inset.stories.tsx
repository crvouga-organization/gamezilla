import { Workspace } from '@platform/game-ui-client/fixtures/compact-inset-workspace';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { GameScreen } from './index';

const meta = {
  id: 'templates-game-compact-inset',
  title: 'Templates/Games/GameScreen compact inset',
  component: GameScreen,
  parameters: { layout: 'fullscreen' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const name of ['Position 1', 'Position 9']) {
      const corner = await canvas.findByRole('button', { name });
      await userEvent.click(corner);
      await expect(corner).toHaveAttribute('aria-pressed', 'true');
    }
  },
} satisfies Meta;
export default meta;

export const Standard: StoryObj = {
  render: () => <Workspace inset="standard" />,
};
export const Narrow: StoryObj = { render: () => <Workspace inset="narrow" /> };
/** 4px only below 360px; the standard 16px on wider compact screens. */
export const Narrowest: StoryObj = {
  render: () => <Workspace inset="narrowest" />,
};
