import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { EmbeddedFrame } from './embedded-frame';
import Example from './embedded-frame.example';

const meta = {
  id: 'primitives-embeddedframe',
  title: 'Atoms/EmbeddedFrame',
  component: EmbeddedFrame,
  tags: ['autodocs'],
} satisfies Meta;
export default meta;

export const States: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <Example />,
};
