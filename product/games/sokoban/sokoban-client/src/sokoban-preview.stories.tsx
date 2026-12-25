import { Heading } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SokobanPreview } from './sokoban-player';
import { TWO_CRATES } from './sokoban-player.example';

const meta = {
  id: 'screens-games-sokoban-preview',
  title: 'Screens/Space/Boards/Sokoban/Preview',
  component: SokobanPreview,
  tags: ['autodocs'],
  parameters: { appRouter: true },
  args: { definition: TWO_CRATES },
  render: (args) => (
    <Section purpose="preview">
      <Heading purpose="topic">Two crates</Heading>
      <SokobanPreview definition={args.definition} />
    </Section>
  ),
} satisfies Meta<typeof SokobanPreview>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The board as built, the worker and crates where they start. */
export const Default: Story = {};

/** A board this app cannot read says so instead of showing an empty space. */
export const Unreadable: Story = { args: { definition: 'not a board' } };
