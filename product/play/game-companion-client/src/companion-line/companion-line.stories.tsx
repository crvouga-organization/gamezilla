import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import Example from './companion-line.example';
import { CompanionLine } from './index';

const meta = {
  id: 'product-companion',
  title: 'Organisms/Games/Shared/GameCompanion',
  component: CompanionLine,
  tags: ['autodocs'],
} satisfies Meta;
export default meta;

/** Every face the companion makes, every move grade in the companion's words, the evaluation graph and the review report. */
export const States: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <Example />,
};
