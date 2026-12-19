import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { TrailArena } from './index';
import Example from './trail-arena.example';

const meta = {
  id: 'components-inputs-trailarena',
  title: 'Organisms/Games/Light Cycles/Arena',
  component: TrailArena,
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

export const SharedKeyboard: StoryObj = {
  ...States,
  render: () => <Example scene="shared" />,
};

export const Spectator: StoryObj = {
  ...States,
  render: () => <Example scene="spectator" />,
};

export const Countdown: StoryObj = {
  ...States,
  render: () => <Example scene="countdown" />,
};

export const RoundOver: StoryObj = {
  ...States,
  render: () => <Example scene="result" />,
};
