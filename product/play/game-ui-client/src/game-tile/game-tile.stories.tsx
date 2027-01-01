import { StackHorizontal } from '@platform/ui-client/stack';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import Example from './game-tile.example';
import { GameEmblem } from './index';

const meta = {
  id: 'games-shared-game-tile',
  title: 'Organisms/Games/Shared/GameTile',
  component: GameEmblem,
  tags: ['autodocs'],
} satisfies Meta;
export default meta;

/** Every motif at row, name and card-face size, and the title lockup. */
export const Motifs: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <Example />,
};

/** Battleship's full icon composition at row and menu sizes. */
export const FleetIcon: StoryObj = {
  parameters: { layout: 'padded' },
  tags: ['viewport-responsive'],
  args: { motif: 'fleet', size: 'hero' },
};

/** The paper fan stays readable beside a title and above the game menu. */
export const HeartsIcon: StoryObj<typeof meta> = {
  parameters: { layout: 'padded' },
  args: { motif: 'cards', size: 'hero' },
  tags: ['viewport-responsive'],
};

export const HeartsRowIcon: StoryObj<typeof meta> = {
  parameters: { layout: 'padded' },
  args: { motif: 'cards', size: 'md' },
};

/** The same knight identifies Chess in a row and at hero size. */
export const ChessIcon: StoryObj = {
  parameters: { layout: 'padded' },
  tags: ['viewport-responsive'],
  render: () => <GameEmblem motif="checkered" size="hero" />,
};
export const ChessRow: StoryObj = {
  parameters: { layout: 'padded' },
  render: () => <GameEmblem motif="checkered" size="md" />,
};

/** Connect Four at hero size. */
export const DiscsAppIcon: StoryObj = {
  parameters: { layout: 'padded' },
  args: { motif: 'discs', size: 'hero' },
  tags: ['viewport-responsive'],
};

/** Sokoban's crate at its smallest and menu sizes. */
export const Sokoban: StoryObj = {
  parameters: { layout: 'padded' },
  tags: ['viewport-responsive'],
  args: { motif: 'crates', size: 'hero' },
  render: (args) => <GameEmblem {...args} motif="crates" />,
};

/** Sand and timber artwork at navigation and menu sizes. */
export const QuoridorIcon: StoryObj = {
  parameters: { layout: 'padded' },
  tags: ['viewport-responsive'],
  render: () => (
    <StackHorizontal gap="lg" align="center">
      <GameEmblem motif="walls" size="md" />
      <GameEmblem motif="walls" size="hero" />
    </StackHorizontal>
  ),
};

/** The Light Cycles icon at picker, feature and responsive menu sizes. */
export const LightCyclesArtwork: StoryObj<typeof meta> = {
  parameters: { layout: 'padded' },
  args: { motif: 'trails' },
  tags: ['viewport-responsive'],
  render: () => (
    <StackHorizontal gap="xl" align="center" wrap>
      <GameEmblem motif="trails" />
      <GameEmblem motif="trails" size="lg" />
      <GameEmblem motif="trails" size="xl" />
      <GameEmblem motif="trails" size="hero" />
    </StackHorizontal>
  ),
};

/** Matching Numberlink artwork at navigation and menu sizes. */
export const LinkedPaths: StoryObj = {
  parameters: { layout: 'padded' },
  render: () => (
    <>
      <GameEmblem motif="paths" size="md" />
      <GameEmblem motif="paths" size="hero" />
    </>
  ),
};

export const PongAppIcon: StoryObj = {
  parameters: { layout: 'padded' },
  tags: ['viewport-responsive'],
  render: () => <GameEmblem motif="court" size="hero" />,
};
export const PongRowIcon: StoryObj = {
  parameters: { layout: 'padded' },
  render: () => <GameEmblem motif="court" size="md" />,
};
