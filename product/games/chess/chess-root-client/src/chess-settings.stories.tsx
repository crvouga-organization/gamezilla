import { GameSettingsExample } from '@product/game-menu-client/game-preferences-device';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ChessSettingsPreview, chessSettings } from './chess-settings';

const meta: Meta = {
  id: 'screens-chess-settings',
  title: 'Screens/Space/Chess/Settings',
  component: ChessSettingsPreview,
  parameters: { appRouter: true },
  render: () => <GameSettingsExample gameId="chess" settings={chessSettings} />,
};
export default meta;

export const BoardAppearance: StoryObj = {
  tags: ['viewport-responsive'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const preview = await canvas.findByTestId('chess-look');
    const sample = () => preview.firstElementChild?.getAttribute('style');
    const original = sample();
    await userEvent.click(canvas.getByRole('radio', { name: 'Orchard' }));
    const orchard = sample();
    await expect(orchard).not.toEqual(original);
    await userEvent.click(canvas.getByRole('radio', { name: 'High contrast' }));
    await expect(sample()).not.toEqual(orchard);
    await expect(preview).toHaveAttribute('data-look', 'emerald high-contrast');
    await userEvent.click(canvas.getByTestId('game-settings-reset'));
    await expect(sample()).toEqual(original);
  },
};
