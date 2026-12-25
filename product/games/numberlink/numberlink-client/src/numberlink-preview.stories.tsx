import { Heading } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { NumberlinkPreview } from './numberlink-player';
import { FIVE_BY_FIVE } from './numberlink-player.example';

const meta = {
  id: 'screens-games-numberlink-preview',
  title: 'Screens/Space/Boards/Numberlink/Preview',
  component: NumberlinkPreview,
  tags: ['autodocs'],
  parameters: { appRouter: true },
  args: { definition: JSON.stringify(FIVE_BY_FIVE) },
  render: (args) => (
    <Section purpose="preview">
      <Heading purpose="topic">Five pairs</Heading>
      <NumberlinkPreview definition={args.definition} />
    </Section>
  ),
} satisfies Meta<typeof NumberlinkPreview>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The puzzle as published: endpoints only, no paths. */
export const Default: Story = {};

/** A puzzle this app cannot read says so instead of showing an empty space. */
export const Unreadable: Story = { args: { definition: 'not a drawing' } };
