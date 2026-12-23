import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PaddleCourt } from './index';
import Example from './paddle-court.example';

const meta = {
  id: 'components-inputs-paddlecourt',
  title: 'Organisms/Games/Pong/Court',
  component: PaddleCourt,
  tags: ['autodocs', 'viewport-responsive'],
} satisfies Meta;
export default meta;

export const States: StoryObj = {
  tags: ['viewport-responsive'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div class="box h-dvh overflow-y-auto">
      <Example />
    </div>
  ),
};

export const PausedSpectator: StoryObj = {
  ...States,
  render: () => <Example spectatorOnly />,
};
