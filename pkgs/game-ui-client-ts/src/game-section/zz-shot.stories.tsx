import { Button } from '@pkgs/ui-root-client-ts/button';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { GameActions } from './index';

const meta = {
  id: 'zz-shot',
  title: 'ZZ/Shot',
  component: GameActions,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof GameActions>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Commands: Story = {
  args: { children: null },
  render: () => (
    <GameActions sizing="fill">
      <Button title="Random setup" size="lg" />
      <Button title="Done" variant="outline" intent="neutral" size="lg" />
    </GameActions>
  ),
};
