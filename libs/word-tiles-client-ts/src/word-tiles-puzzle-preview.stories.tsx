import { encodePuzzle } from '@libs/word-tiles-shared-ts/word-tiles-puzzle';
import { RULESET } from '@libs/word-tiles-shared-ts/word-tiles-ruleset';
import { Heading, Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Region, Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  CAT_AND_TOE,
  STORY_LEXICON_KEY,
} from './word-tiles-board-view.example';
import { WordTilesPuzzlePreview } from './word-tiles-puzzle-player';

const meta = {
  id: 'screens-games-word-tiles-puzzle-preview',
  title: 'Screens/Space/Boards/Word Tiles/Puzzle preview',
  component: WordTilesPuzzlePreview,
  tags: ['autodocs'],
  parameters: { appRouter: true },
  args: {
    definition: encodePuzzle({
      ruleset: RULESET.id,
      lexicon: STORY_LEXICON_KEY,
      board: CAT_AND_TOE,
      rack: 'AEST?RN',
      target: 20,
    }),
  },
  render: (args) => (
    <Region purpose="inspection">
      <Section purpose="unit">
        <Heading purpose="topic">Through the middle</Heading>
        <Phrase purpose="description">
          Connect the two words on the board to score at least 20 points in one
          turn.
        </Phrase>
      </Section>
      <WordTilesPuzzlePreview definition={args.definition} />
    </Region>
  ),
} satisfies Meta<typeof WordTilesPuzzlePreview>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The board, the rack (a blank as a dot) and the target, before any move. */
export const Default: Story = {};

/** A definition this app cannot show says so. */
export const Unreadable: Story = { args: { definition: '{}' } };
